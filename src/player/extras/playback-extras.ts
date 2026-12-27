/**
 * The Player settings of the client's placement guide that no earlier package had (screens 19, 20, 22, 23, 25 and 52),
 * app-wide in one MMKV record. Each field is checked on its own when read.
 */

import { mmkvKeys } from '@/storage/constants';
import { mmkvGetObject, mmkvSetObject } from '@/storage/mmkv';
import { createStore } from '@/store/shared/create-store';

export const VIDEO_FILTERS = ['none', 'vivid', 'warm', 'cool', 'mono', 'sepia'] as const;
export type VideoFilterId = (typeof VIDEO_FILTERS)[number];
export const BUFFER_SIZES = ['auto', 'small', 'large'] as const;
export type BufferSize = (typeof BUFFER_SIZES)[number];
export const FADE_SECONDS = [0, 1, 2, 3, 5] as const;
export const INTRO_SECONDS = [30, 60, 85, 90, 120] as const;
/** Contrast and saturation in percent: 100 is the video as it is. */
export const PICTURE_MIN = 50;
export const PICTURE_MAX = 150;

export type PlaybackExtras = {
  /** #575: the screen stays on while a video plays. */
  keepScreenOn: boolean;
  /** #710: the picture and its buttons sit at the bottom of the screen in portrait. */
  oneHand: boolean;
  /** #723: strength of the warm layer over the picture, 0 (off) to 100. */
  blueLight: number;
  /** #572 */
  filter: VideoFilterId;
  /** #571 */
  contrast: number;
  saturation: number;
  /** #734: a "Skip intro" button shows at the start of a video and jumps this far. */
  skipIntro: boolean;
  introSeconds: number;
  /** #662: a file that can't be played is passed over when there is a next one. */
  skipCorrupt: boolean;
  /** #699: no frames above the scrubber, and streams stay at the data saver quality. */
  batterySaver: boolean;
  /** #669 */
  buffer: BufferSize;
  /** #559: seconds the sound takes to rise at the start and to fall at the end; 0 is off. */
  fadeSeconds: number;
  /** #646: play each song at the loudness its ReplayGain tag asks for. */
  replayGain: boolean;
  /** #654: audio skips in 30 second steps and keeps its place and speed. */
  audiobookMode: boolean;
  /** #642: the next song of the queue starts without a pause. */
  gapless: boolean;
  /** The guide's Visualizer: bars that move with a song. */
  visualizer: boolean;
};

export const DEFAULT_PLAYBACK_EXTRAS: PlaybackExtras = {
  keepScreenOn: true,
  oneHand: false,
  blueLight: 0,
  filter: 'none',
  contrast: 100,
  saturation: 100,
  skipIntro: false,
  introSeconds: 85,
  skipCorrupt: true,
  batterySaver: false,
  buffer: 'auto',
  fadeSeconds: 0,
  replayGain: false,
  audiobookMode: false,
  gapless: false,
  visualizer: false,
};

export function normalizePlaybackExtras(value: unknown): PlaybackExtras {
  const saved = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const d = DEFAULT_PLAYBACK_EXTRAS;
  const flag = (key: keyof PlaybackExtras) => (typeof saved[key] === 'boolean' ? (saved[key] as boolean) : (d[key] as boolean));
  const between = (key: keyof PlaybackExtras, min: number, max: number) => {
    const raw = saved[key];
    return typeof raw === 'number' && Number.isFinite(raw) ? Math.min(max, Math.max(min, Math.round(raw))) : (d[key] as number);
  };
  const oneOf = <T>(key: keyof PlaybackExtras, options: readonly T[]): T =>
    options.includes(saved[key] as T) ? (saved[key] as T) : (d[key] as T);
  return {
    keepScreenOn: flag('keepScreenOn'),
    oneHand: flag('oneHand'),
    blueLight: between('blueLight', 0, 100),
    filter: oneOf('filter', VIDEO_FILTERS),
    contrast: between('contrast', PICTURE_MIN, PICTURE_MAX),
    saturation: between('saturation', PICTURE_MIN, PICTURE_MAX),
    skipIntro: flag('skipIntro'),
    introSeconds: oneOf<number>('introSeconds', INTRO_SECONDS),
    skipCorrupt: flag('skipCorrupt'),
    batterySaver: flag('batterySaver'),
    buffer: oneOf('buffer', BUFFER_SIZES),
    fadeSeconds: oneOf<number>('fadeSeconds', FADE_SECONDS),
    replayGain: flag('replayGain'),
    audiobookMode: flag('audiobookMode'),
    gapless: flag('gapless'),
    visualizer: flag('visualizer'),
  };
}

function read(): PlaybackExtras {
  try {
    return normalizePlaybackExtras(mmkvGetObject(mmkvKeys.playerExtras));
  } catch {
    return DEFAULT_PLAYBACK_EXTRAS;
  }
}

const useStore = createStore<PlaybackExtras>()(() => read());

export const usePlaybackExtras = (): PlaybackExtras => useStore((state) => state);
export const getPlaybackExtras = (): PlaybackExtras => useStore.getState();

export function setPlaybackExtras(patch: Partial<PlaybackExtras>): void {
  const next = normalizePlaybackExtras({ ...useStore.getState(), ...patch });
  try {
    mmkvSetObject(mmkvKeys.playerExtras, next);
  } catch {
    // Kept for this run even when it can't be saved.
  }
  useStore.setState(next, true);
}

type FilterFunction = { contrast: number } | { saturate: number } | { sepia: number } | { grayscale: number } | { brightness: number } | { hueRotate: string };

const FILTERS: Record<VideoFilterId, readonly FilterFunction[]> = {
  none: [],
  vivid: [{ saturate: 1.4 }, { contrast: 1.1 }],
  warm: [{ sepia: 0.35 }, { saturate: 1.2 }],
  cool: [{ hueRotate: '12deg' }, { saturate: 0.9 }],
  mono: [{ grayscale: 1 }],
  sepia: [{ sepia: 0.9 }],
};

/** The picture's `filter` style for these settings; undefined when the video shows as it is. */
export function pictureFilter(extras: Pick<PlaybackExtras, 'filter' | 'contrast' | 'saturation'>): FilterFunction[] | undefined {
  const list: FilterFunction[] = [...FILTERS[extras.filter]];
  if (extras.contrast !== 100) list.push({ contrast: extras.contrast / 100 });
  if (extras.saturation !== 100) list.push({ saturate: extras.saturation / 100 });
  return list.length > 0 ? list : undefined;
}

/** #559: how loud the sound is at this moment (0.05–1): rising over the first seconds, falling over the last. */
export function fadeGain(positionSeconds: number, durationSeconds: number | null, fadeSeconds: number): number {
  if (fadeSeconds <= 0) return 1;
  const rising = positionSeconds / fadeSeconds;
  const falling = durationSeconds && durationSeconds > fadeSeconds * 2 ? (durationSeconds - positionSeconds) / fadeSeconds : 1;
  return Math.min(1, Math.max(0.05, Math.min(rising, falling)));
}

/** expo-video's `bufferOptions` for the chosen size; null leaves the player's own. */
export function bufferOptionsFor(size: BufferSize): { preferredForwardBufferDuration: number; minBufferForPlayback: number } | null {
  if (size === 'small') return { preferredForwardBufferDuration: 10, minBufferForPlayback: 1 };
  if (size === 'large') return { preferredForwardBufferDuration: 120, minBufferForPlayback: 4 };
  return null;
}
