import { isSmoothManifestUrl } from '@/media-detection/parsers/smooth.parser';

/**
 * A failed download that can be saved as a plain file instead: the engine refused the source as a format it cannot
 * keep (a ProRes or FFV1 video, sound with no picture), and the source is one file over http(s) — not a streaming
 * manifest, whose file alone would be useless.
 */
export function canSaveFailedAsFile(item: { status?: string | null; errorCode?: string | null; sourceUrl?: string | null }): boolean {
  if (item.status !== 'FAILED' || (item.errorCode ?? '').toUpperCase() !== 'UNSUPPORTED_FORMAT') return false;
  const url = item.sourceUrl ?? '';
  if (!/^https?:\/\//i.test(url)) return false;
  const path = url.split(/[?#]/)[0]!.toLowerCase();
  return !path.endsWith('.m3u8') && !path.endsWith('.mpd') && !isSmoothManifestUrl(url);
}
