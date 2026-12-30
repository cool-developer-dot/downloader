import type { PlatformPageKind } from '../platform/types';
import { parseUrl } from '../utils/parsed-url';

/** Known CDN / media host patterns — hostname substring match. */
export const PLATFORM_CDN_HOSTS: Record<PlatformPageKind, readonly string[]> = {
  tiktok: [
    'tiktokcdn.com',
    'tiktokcdn-us.com',
    'tiktokcdn-eu.com',
    'tiktokv.com',
    'tiktok.com',
    'muscdn.com',
    'byteoversea.com',
    'ibyteimg.com',
    'snssdk.com',
  ],
  instagram: [
    'cdninstagram.com',
    'fbcdn.net',
    'instagram.com',
    'scontent',
  ],
  generic: [],
};

export function hostOf(url: string): string | null {
  try {
    return parseUrl(url).hostname.toLowerCase();
  } catch {
    return null;
  }
}

export function matchesPlatformCdn(
  mediaUrl: string,
  platform: PlatformPageKind,
): boolean {
  const host = hostOf(mediaUrl);
  if (!host) {
    return false;
  }
  const patterns = PLATFORM_CDN_HOSTS[platform] ?? [];
  return patterns.some((pattern) => host.includes(pattern));
}

const THUMBNAIL_WORD = '(?:thumb(?:nail)?s?|previews?|poster|cover|sprites?)';
const THUMBNAIL_WORD_IN_NAME = new RegExp(`(?:^|[_.-])${THUMBNAIL_WORD}(?:[_.-]|$)`, 'i');

/**
 * A video file whose own name says nothing of a thumbnail, in a folder that does (`/preview/mp4/sample-5s.mp4`). The
 * folder alone proves nothing: whether it is a teaser is decided by the player that shows it.
 */
export function isVideoFileInThumbnailFolder(url: string): boolean {
  try {
    const { pathname, search } = parseUrl(url);
    const name = pathname.split('/').pop() ?? '';
    return (
      /\.(?:mp4|webm|mov|m4v|mkv|avi|mpe?g|ogv|flv|wmv|3gp)$/i.test(name) &&
      !THUMBNAIL_WORD_IN_NAME.test(name) &&
      !isLikelySocialThumbnail(`https://x.invalid/${name}${search}`)
    );
  } catch {
    return false;
  }
}

export function isLikelySocialThumbnail(url: string): boolean {
  const lower = url.toLowerCase();
  return (
    /[?&](width|w|height|h)=(?:[1-9]\d{0,2})(?:&|$)/i.test(lower) ||
    /(?:^|[/_.-])(thumb|thumbnail|preview|poster|cover|sprite)(?:[/_.-]|$)/i.test(
      lower,
    ) ||
    /\/s\d{2,3}x\d{2,3}\//i.test(lower)
  );
}

export function isLikelySocialProfileAsset(url: string): boolean {
  const lower = url.toLowerCase();
  return (
    /profile[_-]?pic/i.test(lower) ||
    /avatar/i.test(lower) ||
    /\/(?:s150x150|s320x320|s640x640)\//i.test(lower)
  );
}
