/**
 * #642 Gapless Playback: which song waits behind the one that plays, inside the same native player (GaplessNext.kt).
 *
 * Every media normally gets a player of its own (player-session-store), and the pause between two songs is the time
 * the next one needs to start. With the setting on, and a song next that would follow this one by itself, the running
 * player gets that song a little before the end and plays into it; the session then goes on as the next song's
 * (`handOver` in use-player-session). Everything else at the end of a song stays with `decideEndOfPlayback`.
 */

import { decideEndOfPlayback, type EndOfPlaybackAction } from './end-of-playback';

/** Prepared this long before the end: time enough to read a slow memory card, late enough to follow queue changes. */
export const GAPLESS_AHEAD_SECONDS = 25;

export type GaplessInput = {
  enabled: boolean;
  /** Both must be sound files of the phone: a video has a picture to start, a stream has to be fetched. */
  isSong: (mediaId: string) => boolean;
  mediaId: string | null;
  isReady: boolean;
  positionSeconds: number;
  durationSeconds: number | null;
  queue: readonly string[];
  endAction: EndOfPlaybackAction;
  /** The sleep timer stops at the end of this one, an A-B loop runs, or the user cancelled "up next". */
  held: boolean;
};

/** With Gapless on, a queue of songs plays on to its end, also with Auto Play Next (made for videos) off. */
export const queueRunsOn = (gaplessSong: boolean, queue: readonly string[], mediaId: string | null): boolean =>
  gaplessSong && mediaId != null && queue.length > 1 && queue.includes(mediaId);

/** The song to put behind this one now, or null. */
export function gaplessNextId(input: GaplessInput): string | null {
  const { mediaId, durationSeconds } = input;
  if (!input.enabled || input.held || !input.isReady || !mediaId || !durationSeconds || !input.isSong(mediaId)) return null;
  if (durationSeconds - input.positionSeconds > GAPLESS_AHEAD_SECONDS) return null;
  const end = decideEndOfPlayback({
    loop: null,
    action: input.endAction,
    queue: input.queue,
    mediaId,
    autoPlayNext: queueRunsOn(true, input.queue, mediaId),
    folderNextId: null,
  });
  return end.kind === 'next' && end.mediaId !== mediaId && input.isSong(end.mediaId) ? end.mediaId : null;
}

/** Set by the full Player while its A-B loop runs or its "up next" was cancelled (both live on that screen only). */
let heldByPlayer = false;
export const setGaplessHeld = (held: boolean): void => {
  heldByPlayer = held;
};
export const isGaplessHeld = (): boolean => heldByPlayer;
