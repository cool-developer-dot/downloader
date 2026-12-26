import type { AfterDownloadAction } from '@/downloads/v2/after-download';
import type { TranslationKey } from '@/localization/types';

/** The names and one-line explanations of the post-download actions (#361), as every choice sheet shows them. */
export const AFTER_DOWNLOAD_LABELS: Record<AfterDownloadAction, TranslationKey> = {
  none: 'afterDownload.none',
  details: 'afterDownload.details',
  play: 'afterDownload.play',
  gallery: 'afterDownload.gallery',
};

export const AFTER_DOWNLOAD_HINTS: Record<AfterDownloadAction, TranslationKey> = {
  none: 'afterDownload.noneHint',
  details: 'afterDownload.detailsHint',
  play: 'afterDownload.playHint',
  gallery: 'afterDownload.galleryHint',
};
