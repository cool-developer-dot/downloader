/** What the confirmed quality created: the download it started or found, and whether the video already existed. */
export type QualitySelectionDownloadCreated = {
  downloadId: string | null;
  duplicate: 'ALREADY_DOWNLOADED' | 'ALREADY_DOWNLOADING' | null;
  /** The sheet was for a pasted link: this is not the video of the page the browser has open. */
  pasted?: boolean;
  /** Only the video's sound was taken: the video itself is still to be had, so the page's button stays. */
  audioOnly?: boolean;
};

type DownloadCreatedListener = (created?: QualitySelectionDownloadCreated) => void;
type SheetClosedListener = () => void;

const downloadCreatedListeners = new Set<DownloadCreatedListener>();
const sheetClosedListeners = new Set<SheetClosedListener>();

/**
 * Browser CTA / quality sheet handoff bus.
 * Kept separate from QualitySelectionProvider to avoid import cycles with
 * useBrowserMediaAction.
 *
 * Created = Phase 1 job admitted → consume CTA.
 * Closed without create = quality cancel → restore AVAILABLE.
 */
export function registerQualitySelectionDownloadListener(
  listener: DownloadCreatedListener,
): () => void {
  downloadCreatedListeners.add(listener);
  return () => {
    downloadCreatedListeners.delete(listener);
  };
}

export function notifyQualitySelectionDownloadCreated(created?: QualitySelectionDownloadCreated): void {
  downloadCreatedListeners.forEach((listener) => {
    try {
      listener(created);
    } catch {
      // ignore
    }
  });
}

export function registerQualitySelectionClosedListener(
  listener: SheetClosedListener,
): () => void {
  sheetClosedListeners.add(listener);
  return () => {
    sheetClosedListeners.delete(listener);
  };
}

export function notifyQualitySelectionClosed(): void {
  sheetClosedListeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // ignore
    }
  });
}
