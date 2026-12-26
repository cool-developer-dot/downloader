import type { VideoPlayer } from 'expo-video';
import { useEffect, useRef } from 'react';

import type { PlayerSessionState } from '../types';
import { loadFileTags } from './media-file-tags';
import { replayGainVolume } from './media-tags-reader';
import { bufferOptionsFor, fadeGain, usePlaybackExtras } from './playback-extras';
import { usePlayerSavesPower } from './power-save';

/** Sets one property of the native player; one that is already released is left alone. */
function setOn<K extends 'keepScreenOnWhilePlaying' | 'bufferOptions' | 'volume'>(player: VideoPlayer, key: K, value: VideoPlayer[K]): void {
  try {
    player[key] = value;
  } catch {
    // The player is already released.
  }
}

/**
 * The placement guide's extras that belong to the running session (full Player, mini player, screen off): the screen
 * stays on (#575, unless #699 saves power), the buffer size (#669), fade in and out (#559) and ReplayGain (#646).
 */
export function usePlaybackExtrasSession({
  player,
  mediaId,
  session,
}: {
  player: VideoPlayer;
  mediaId: string | null;
  session: PlayerSessionState;
}): void {
  const { keepScreenOn, buffer, fadeSeconds, replayGain } = usePlaybackExtras();
  const savesPower = usePlayerSavesPower();

  useEffect(() => {
    setOn(player, 'keepScreenOnWhilePlaying', keepScreenOn && !savesPower);
  }, [keepScreenOn, player, savesPower]);

  useEffect(() => {
    const options = bufferOptionsFor(buffer);
    if (options) setOn(player, 'bufferOptions', options);
  }, [buffer, player]);

  const gainRef = useRef<{ mediaId: string | null; gain: number }>({ mediaId: null, gain: 1 });
  useEffect(() => {
    if (!replayGain || !mediaId) return undefined;
    const cancelled = new AbortController();
    void loadFileTags(mediaId).then((tags) => {
      if (!cancelled.signal.aborted) gainRef.current = { mediaId, gain: replayGainVolume(tags?.replayGainDb ?? null) };
    });
    return () => cancelled.abort();
  }, [mediaId, replayGain]);

  // The session's own volume times both. Nothing is touched while both are off, except to put the volume back once.
  const shapedRef = useRef(false);
  const { volume, positionSeconds, durationSeconds, isReady } = session;
  useEffect(() => {
    const active = fadeSeconds > 0 || replayGain;
    if (!isReady || (!active && !shapedRef.current)) return;
    shapedRef.current = active;
    const tagGain = replayGain && gainRef.current.mediaId === mediaId ? gainRef.current.gain : 1;
    setOn(player, 'volume', volume * fadeGain(positionSeconds, durationSeconds, fadeSeconds) * tagGain);
  }, [durationSeconds, fadeSeconds, isReady, mediaId, player, positionSeconds, replayGain, volume]);
}
