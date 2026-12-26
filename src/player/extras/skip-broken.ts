/**
 * #662 Skip Corrupt Files: when the queue moves on to a file that can't be played, the next one starts. A file the user
 * opened themselves keeps its error screen (it offers another app and help), and so does a stream that is offline.
 */

import { queueNeighbours } from '../play-queue';
import type { PlayerErrorCode } from '../types';

const BROKEN_FILE: ReadonlySet<PlayerErrorCode> = new Set([
  'MEDIA_NOT_FOUND',
  'FILE_UNAVAILABLE',
  'UNSUPPORTED_MEDIA',
  'CORRUPT_MEDIA',
  'PLAYBACK_FAILED',
  'PREPARATION_TIMEOUT',
]);

let movedTo: string | null = null;

/** The player goes to this file by itself or by Previous / Next: it may be skipped. */
export function markQueueMove(mediaId: string): void {
  movedTo = mediaId;
}

/** The file to play instead of this broken one; null to show its error. */
export function nextAfterBroken(input: {
  error: PlayerErrorCode | null;
  mediaId: string | null;
  ids: readonly string[];
  skipCorrupt: boolean;
}): string | null {
  const { error, mediaId, ids, skipCorrupt } = input;
  if (!skipCorrupt || !error || !BROKEN_FILE.has(error) || !mediaId || movedTo !== mediaId) return null;
  return queueNeighbours(ids, mediaId).nextId;
}
