/** Live & Convert → Compress after download: the pure rules (see `auto-compress.ts`). */

import type { CompressPreset } from './compress-plan';
import type { PlayerEditOutcome } from './player-edit-run';

/** Medium: about half the size at a quality that still looks right on a phone. */
export const AUTO_COMPRESS_PRESET: CompressPreset = 'medium';
/** What to do with a queued item after a run: try it again later (another edit was running), or it is done. */
export function autoCompressNext(outcome: PlayerEditOutcome): 'retry' | 'done' {
  return outcome.kind === 'busy' ? 'retry' : 'done';
}

/** A finished compress (or a failure worth knowing about) is said; "not possible" (audio, already small) is quiet. */
export function autoCompressShouldAnnounce(outcome: PlayerEditOutcome): boolean {
  return outcome.kind === 'finished' || outcome.kind === 'no-space';
}

/** The compressed copy itself, or another edit's output: never compressed again. */
export function isEditOutputTitle(title: string | null | undefined, label: string): boolean {
  return typeof title === 'string' && title.trim().toLowerCase().endsWith(`(${label.toLowerCase()})`);
}
