/** #650 Waveform: the loudness along a file, read once per file and app run. */

import { useEffect, useState } from 'react';

import { getVidoraPlayer } from '@modules/vidorax-media';

import { resolvePlaybackSource } from '../resolve-playback-source';
import { ensurePlaybackSourceRuntime } from '../resolve-playback-source.runtime';

export const WAVEFORM_POINTS = 96;
const KEPT = 30;

const known = new Map<string, readonly number[]>();

export async function readWaveform(mediaId: string): Promise<readonly number[]> {
  const before = known.get(mediaId);
  if (before) return before;
  const native = getVidoraPlayer();
  if (!native) throw new Error('No player module');
  ensurePlaybackSourceRuntime();
  const { uri } = await resolvePlaybackSource(mediaId);
  const levels = await native.readWaveform(uri, WAVEFORM_POINTS);
  if (known.size >= KEPT) known.delete(known.keys().next().value!);
  known.set(mediaId, levels);
  return levels;
}

export type WaveformState = { state: 'reading' } | { state: 'failed' } | { state: 'ready'; levels: readonly number[] };

export function useWaveform(mediaId: string): WaveformState {
  const [result, setResult] = useState<{ mediaId: string; levels: readonly number[] | null } | null>(null);
  useEffect(() => {
    let live = true;
    readWaveform(mediaId)
      .catch(() => null)
      .then((levels) => {
        if (live) setResult({ mediaId, levels });
      });
    return () => {
      live = false;
    };
  }, [mediaId]);
  if (!result || result.mediaId !== mediaId) return { state: 'reading' };
  return result.levels ? { state: 'ready', levels: result.levels } : { state: 'failed' };
}

/** Where in the file a touch at `x` of a waveform `width` wide lands, in seconds. */
export function secondsAt(x: number, width: number, durationSeconds: number): number {
  if (width <= 0 || durationSeconds <= 0) return 0;
  return Math.min(1, Math.max(0, x / width)) * durationSeconds;
}
