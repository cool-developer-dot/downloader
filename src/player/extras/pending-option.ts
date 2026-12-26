/**
 * A Player tool asked for from outside the Player (the placement guide's Player screens): the Player that opens next
 * runs it once its video is ready. In memory only and never part of a link, so nothing outside the app can start one.
 */

type Pending = { mediaId: string; optionId: string };

let pending: Pending | null = null;
const listeners = new Set<() => void>();

export function requestPlayerOption(mediaId: string, optionId: string): void {
  pending = { mediaId, optionId };
  listeners.forEach((listener) => listener());
}

/** The tool asked for on this video; asking takes it, so it runs once. */
export function takePlayerOption(mediaId: string | null): string | null {
  if (!pending || pending.mediaId !== mediaId) return null;
  const { optionId } = pending;
  pending = null;
  return optionId;
}

export function subscribePlayerOption(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
