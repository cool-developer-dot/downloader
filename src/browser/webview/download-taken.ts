/**
 * A link that turned out to be a file leaves the page as it was: no document starts and the WebView says nothing more
 * about that load. Whoever takes the download says so here, so that the tab stops waiting for a page. Pure.
 */
export type TakenAs =
  /** Saved, asked about or refused: nothing more happens in this tab. */
  | 'file'
  /** A video VidoraX offers: the offer belongs to the link's own address, which therefore stays. */
  | 'video';

type Listener = (viewTag: number, takenAs: TakenAs) => void;

const listeners = new Set<Listener>();

export function onDownloadTaken(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function notifyDownloadTaken(viewTag: number, takenAs: TakenAs): void {
  for (const listener of [...listeners]) listener(viewTag, takenAs);
}

export type SettledTab = 'nothing' | 'stop' | 'home' | { backTo: string };

/** What the waiting tab does: `shown` is the page it really shows (null: none, it was opened for this link). */
export function settledTab(input: {
  takenAs: TakenAs;
  loading: boolean;
  onHome: boolean;
  /** Whether the tab's address is the page it shows. */
  addressIsShown: boolean;
  shown: string | null;
}): SettledTab {
  if (input.onHome) return 'nothing';
  if (input.takenAs === 'video' || input.addressIsShown) return input.loading ? 'stop' : 'nothing';
  return input.shown ? { backTo: input.shown } : 'home';
}
