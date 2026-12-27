import { translate } from '@/localization/translate';

import { describePlatformPage } from '../platform';
import type { PlatformPageKind } from '../platform/types';
import { isSafeMediaUrl } from '../utils';
import { isShareOrShortLink } from './page-url.resolver';

/**
 * True when a pasted URL is a social PAGE URL — not a direct media file.
 * These must go through Browser + media-detection, not analyzeMediaUrl on the page URL.
 */
export function requiresPageMediaResolution(url: string): boolean {
  const trimmed = url.trim();
  if (!isSafeMediaUrl(trimmed)) {
    return false;
  }

  const platform = describePlatformPage(trimmed);
  if (platform.kind === 'tiktok' || platform.kind === 'instagram') {
    return true;
  }

  return isShareOrShortLink(trimmed);
}

export function classifyPasteInput(url: string): 'direct' | 'page' {
  return requiresPageMediaResolution(url) ? 'page' : 'direct';
}

export function resolvePastePlatformKind(url: string): PlatformPageKind {
  return describePlatformPage(url.trim()).kind;
}

export function platformResolutionStatusCopy(
  _platform: PlatformPageKind,
  phase: 'resolving' | 'loading' | 'waiting' | 'playback',
): string {
  switch (phase) {
    case 'resolving':
      return translate('lightVideoSheet.stepPage');
    case 'loading':
      return translate('lightVideoSheet.stepBrowser');
    case 'waiting':
      return translate('lightVideoSheet.stepWaiting');
    case 'playback':
      return translate('lightVideoSheet.stepPlayOnce');
    default:
      return translate('lightVideoSheet.stepMedia');
  }
}
