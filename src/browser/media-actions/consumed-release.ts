/**
 * A download started from the browser that ends with nothing saved (failed for any reason, or cancelled) gives its
 * video back to the page's offer. The page then shows "Video available" with the link it has now, instead of an empty
 * bar for a video it still remembers as taken.
 */
import { notifyBrowserDetectionSync } from '@/media-detection/services/browser-sync.service';
import { useDownloadsStore } from '@/store/downloads';

import { browserMediaActionService } from './browser-media-action.service';
import { newlyEndedWithoutFile, type DownloadRowLike } from './consumed-release-rows';

let detach: (() => void) | null = null;

/** Idempotent: one store subscription for the app's life. */
export function ensureConsumedReleaseOnFailure(): void {
  if (detach) {
    return;
  }
  detach = useDownloadsStore.subscribe((state, previous) => {
    if (state.engineRowsById === previous.engineRowsById) {
      return;
    }
    const ids = newlyEndedWithoutFile(
      state.engineRowsById as Record<string, DownloadRowLike>,
      previous.engineRowsById as Record<string, DownloadRowLike>,
    );
    let released = false;
    for (const id of ids) {
      released = browserMediaActionService.releaseConsumedDownload(id) || released;
    }
    if (released) {
      // The page is re-evaluated, so its current (fresh) source is verified and offered again.
      notifyBrowserDetectionSync();
    }
  });
}
