import { useEffect, useLayoutEffect, useRef } from 'react';

import { useDownloadsStore } from '@/store/downloads';

import { applyGaplessNext, subscribeGaplessAdvance } from '../engine/native-player';
import { isSleepAtEndOfVideo } from '../engine/sleep-limits';
import { isAudioIn } from '../extras/audiobook';
import { usePlaybackExtras } from '../extras/playback-extras';
import { gaplessNextId, isGaplessHeld } from '../gapless';
import { setPlayQueueCurrent, usePlayQueueStore } from '../play-queue';
import { isStreamMediaId } from '../remote-stream';
import { useEndOfPlaybackAction } from '../repeat-preference';
import { resolvePlaybackSource } from '../resolve-playback-source';
import type { PlaybackSource } from '../types';
import type { UsePlayerSessionResult } from '../use-player-session';
import { advancePlayerSession } from './player-session-store';

/** #642 in the session runner, so it works in the full Player, the mini player and with the screen off (see gapless.ts). */
export function useGapless({ result, sessionKey, mediaId }: { result: UsePlayerSessionResult; sessionKey: number; mediaId: string | null }): void {
  const { player, session, handOver } = result;
  const { gapless } = usePlaybackExtras();
  const queue = usePlayQueueStore((state) => state.ids);
  const endAction = useEndOfPlaybackAction();
  const downloads = useDownloadsStore.getState;
  const nextId = gaplessNextId({
    enabled: gapless,
    isSong: (id) => !isStreamMediaId(id) && isAudioIn(downloads(), id),
    mediaId,
    isReady: session.isReady && !session.error && !session.isCompleted,
    positionSeconds: session.positionSeconds,
    durationSeconds: session.durationSeconds,
    queue,
    endAction,
    held: isGaplessHeld() || isSleepAtEndOfVideo(),
  });

  const waiting = useRef<{ mediaId: string; source: PlaybackSource } | null>(null);
  useEffect(() => {
    if (!nextId) return undefined;
    let wanted = true;
    void resolvePlaybackSource(nextId)
      .then(async (source) => {
        if (!wanted) return;
        waiting.current = { mediaId: nextId, source };
        if (!(await applyGaplessNext(player, source)) && wanted) waiting.current = null;
      })
      // The normal way opens it at the end, and says what is wrong with it.
      .catch(() => undefined);
    return () => {
      wanted = false;
      // Not after the player moved into it: that song plays now.
      if (waiting.current) {
        waiting.current = null;
        void applyGaplessNext(player, null);
      }
    };
  }, [nextId, player]);

  const latest = useRef({ handOver, sessionKey });
  useLayoutEffect(() => {
    latest.current = { handOver, sessionKey };
  });
  useEffect(
    () =>
      subscribeGaplessAdvance((advancedTo) => {
        const next = waiting.current;
        if (!next || next.mediaId !== advancedTo) return;
        waiting.current = null;
        latest.current.handOver(next.source);
        setPlayQueueCurrent(advancedTo);
        advancePlayerSession(latest.current.sessionKey, advancedTo);
      }),
    [],
  );
}
