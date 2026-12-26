/**
 * #654 Audiobook / Podcast Mode: while it is on, every audio file goes on where it was left (also with "Resume
 * playback" off), and Previous / Next jump 30 seconds instead of changing the file.
 */

import { fileTypeOf } from '@/files/engine/file-types';
import { useDownloadsStore } from '@/store/downloads';

import { getPlaybackExtras, usePlaybackExtras } from './playback-extras';

export const AUDIOBOOK_JUMP_SECONDS = 30;

type Rows = ReturnType<typeof useDownloadsStore.getState>;

function isAudioIn(state: Rows, mediaId: string | null): boolean {
  const row = mediaId ? (state.engineRowsById[mediaId] ?? state.itemsById[mediaId]) : null;
  return row != null && fileTypeOf(row.mimeType, row.fileName ?? '') === 'audio';
}

/** Whether this file is played as an audiobook now. */
export function isAudiobook(mediaId: string | null): boolean {
  return getPlaybackExtras().audiobookMode && isAudioIn(useDownloadsStore.getState(), mediaId);
}

export function useIsAudiobook(mediaId: string | null): boolean {
  const { audiobookMode } = usePlaybackExtras();
  const audio = useDownloadsStore((state) => isAudioIn(state, mediaId));
  return audiobookMode && audio;
}
