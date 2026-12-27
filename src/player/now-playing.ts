import { translate } from '@/localization';
import { useDownloadsStore } from '@/store/downloads';

/** Title, "Playing in VidoraX" and the library thumbnail (when there is one) for the media notification. */
export function nowPlayingMetadata(
  mediaId: string,
  displayName: string,
  artworkUrl?: string | null,
): { title: string; artist: string; artwork?: string } {
  const state = useDownloadsStore.getState();
  const thumbnail = (state.engineRowsById[mediaId] ?? state.itemsById[mediaId])?.thumbnailUrl;
  // A library video's own thumbnail file; an online stream's offer thumbnail (F17).
  const artwork =
    typeof thumbnail === 'string' && thumbnail.startsWith('file://')
      ? thumbnail
      : typeof artworkUrl === 'string' && /^https?:\/\//i.test(artworkUrl)
        ? artworkUrl
        : null;
  return {
    title: displayName,
    artist: translate('player.nowPlayingSubtitle'),
    ...(artwork ? { artwork } : null),
  };
}
