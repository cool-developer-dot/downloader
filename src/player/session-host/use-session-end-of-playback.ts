/**
 * The session runner's end of a video with no full Player showing it (the mini player, or the app in the background
 * after leaving the Player): Repeat one, Repeat all and Auto Play Next carry on there. See `session-end-of-playback.ts`.
 */

import { useEventListener } from 'expo';
import type { VideoPlayer } from 'expo-video';
import { useEffect, useLayoutEffect, useRef } from 'react';

import { useDownloadsStore } from '@/store/downloads';

import { getAutoPlayNext } from '../auto-next-preference';
import { isRealPlayToEnd, readPlayerDuration } from '../end-of-playback';
import { isSleepAtEndOfVideo } from '../engine/sleep-limits';
import { isAudioIn } from '../extras/audiobook';
import { getPlaybackExtras } from '../extras/playback-extras';
import { markQueueMove, movingBack, nextAfterBroken } from '../extras/skip-broken';
import { queueRunsOn } from '../gapless';
import { setPlayQueueCurrent, usePlayQueueStore } from '../play-queue';
import { loadQueueMediaIndex, nextInFolder } from '../queue-media';
import { getEndOfPlaybackAction } from '../repeat-preference';
import type { PlayerErrorCode } from '../types';
import { openPlayerSession, usePlayerSessionHostStore } from './player-session-store';
import { markSessionAutoAdvance, runSessionEndOfPlayback } from './session-end-of-playback';

function openNext(mediaId: string, back = false): void {
  markSessionAutoAdvance(mediaId);
  markQueueMove(mediaId, back);
  setPlayQueueCurrent(mediaId);
  openPlayerSession(mediaId);
}

function gaplessQueueRunsOn(mediaId: string | null): boolean {
  return queueRunsOn(getPlaybackExtras().gapless && isAudioIn(useDownloadsStore.getState(), mediaId), usePlayQueueStore.getState().ids, mediaId);
}

export function useSessionEndOfPlayback(input: {
  player: VideoPlayer;
  mediaId: string | null;
  isReady: boolean;
  error: PlayerErrorCode | null;
  replay: () => void;
}): void {
  const latest = useRef(input);
  useLayoutEffect(() => {
    latest.current = input;
  });

  useEventListener(input.player, 'playToEnd', () => {
    // Not the empty player's "end" before the video loads (see isRealPlayToEnd).
    const { isReady, error, player } = latest.current;
    if (!isRealPlayToEnd({ isReady, hasError: error != null, playerDurationSeconds: readPlayerDuration(player) })) {
      return;
    }
    // After the session's own handler (it marks the video finished), like the full Player's `use-repeat.ts`.
    void Promise.resolve().then(() =>
      runSessionEndOfPlayback(latest.current.mediaId, {
        fullPlayerCount: () => usePlayerSessionHostStore.getState().fullPlayerCount,
        endAction: getEndOfPlaybackAction,
        queue: () => usePlayQueueStore.getState().ids,
        autoPlayNext: () => getAutoPlayNext() || gaplessQueueRunsOn(latest.current.mediaId),
        folderNextId: async (mediaId) => nextInFolder(await loadQueueMediaIndex(), mediaId),
        sleepAtEnd: isSleepAtEndOfVideo,
        replay: () => latest.current.replay(),
        openNext,
      }),
    );
  });

  // #662: the queue came to a file that can't be played (the full Player skips by itself while it shows).
  const { error, mediaId } = input;
  useEffect(() => {
    if (!error || usePlayerSessionHostStore.getState().fullPlayerCount > 0) return;
    const next = nextAfterBroken({
      error,
      mediaId,
      ids: usePlayQueueStore.getState().ids,
      skipCorrupt: getPlaybackExtras().skipCorrupt,
    });
    if (next) openNext(next, movingBack());
  }, [error, mediaId]);
}
