import { formatPlatform } from '@/screens/downloads/utils/download-format';
import type { FavoriteItem } from '@/store/favorites';
import { formatRelativeDate } from '@/utils/relative-date';

export function buildFavoriteMetaLine(item: FavoriteItem): string {
  const parts: string[] = [];
  const platform = formatPlatform(item.platform);
  const dateLabel = formatRelativeDate(item.createdAt);

  if (platform) {
    parts.push(platform);
  }
  if (dateLabel) {
    parts.push(dateLabel);
  }

  return parts.join(' · ');
}

export function formatFavoriteHost(sourceUrl: string): string {
  try {
    return new URL(sourceUrl).hostname.replace(/^www\./i, '');
  } catch {
    return sourceUrl;
  }
}
