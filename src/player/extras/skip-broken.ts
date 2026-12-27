/**
 * #662 Skip Corrupt Files: when the queue moves to a file that can't be played, the one after it starts (going back
 * with Previous: the one before it, or Previous could never get past the broken file). A file the user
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

let moved: { id: string; back: boolean } | null = null;

/** The player goes to this file by itself or by Previous (`back`) / Next: it may be skipped. */
export function markQueueMove(mediaId: string, back = false): void {
  moved = { id: mediaId, back };
}

/** The last move was Previous: skipping goes on in that direction. */
export const movingBack = (): boolean => moved?.back === true;

/** The file to play instead of this broken one; null to show its error. */
export function nextAfterBroken(input: {
  error: PlayerErrorCode | null;
  mediaId: string | null;
  ids: readonly string[];
  skipCorrupt: boolean;
}): string | null {
  const { error, mediaId, ids, skipCorrupt } = input;
  if (!skipCorrupt || !error || !BROKEN_FILE.has(error) || !mediaId || moved?.id !== mediaId) return null;
  const { previousId, nextId } = queueNeighbours(ids, mediaId);
  return moved.back ? previousId : nextId;
}
