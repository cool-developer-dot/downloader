/**
 * #654 Audiobook / Podcast Mode: while it is on, every audio file goes on where it was left (also with "Resume
 * playback" off), and Previous / Next jump 30 seconds instead of changing the file.
 */

import { fileTypeOf } from '@/files/engine/file-types';
import { useDownloadsStore } from '@/store/downloads';

import { knownDeviceVideo } from '../device-media';
import { isStreamMediaId, knownRemoteStream, streamSongType } from '../remote-stream';
import { getPlaybackExtras, usePlaybackExtras } from './playback-extras';

export const AUDIOBOOK_JUMP_SECONDS = 30;

type Rows = ReturnType<typeof useDownloadsStore.getState>;

export function isAudioIn(state: Rows, mediaId: string | null): boolean {
  if (isStreamMediaId(mediaId)) return streamSongType(knownRemoteStream(mediaId)) != null;
  // A song the browser downloaded, or one made in Files.
  const file = mediaId ? knownDeviceVideo(mediaId) : null;
  if (file) return fileTypeOf(file.mimeType, file.title) === 'audio';
  const row = mediaId ? (state.engineRowsById[mediaId] ?? state.itemsById[mediaId]) : null;
  return row != null && fileTypeOf(row.mimeType, row.fileName ?? '') === 'audio';
}

/** Whether this file is played as an audiobook now. */
export function isAudiobook(mediaId: string | null): boolean {
  return getPlaybackExtras().audiobookMode && isAudioIn(useDownloadsStore.getState(), mediaId);
}

/** Whether this file is a song: it has no picture to show. */
export function useIsSong(mediaId: string | null): boolean {
  return useDownloadsStore((state) => isAudioIn(state, mediaId));
}

export function useIsAudiobook(mediaId: string | null): boolean {
  const { audiobookMode } = usePlaybackExtras();
  const audio = useIsSong(mediaId);
  return audiobookMode && audio;
}
