import type { VideoPlayer } from 'expo-video';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { getV2Engine } from '@/downloads/v2/engine-port';
import { isTrashed } from '@/files/trash/bin-store';
import { isMovedToPrivate } from '@/privacy/private-media-guard';
import { getVidoraPlayer } from '@modules/vidorax-media';

import { isDeviceMediaId } from '../device-media';
import { applyMusicWidget } from '../engine/native-player';
import { useAlbumArt } from '../extras/album-art';
import { useIsAudiobook, useIsSong } from '../extras/audiobook';
import { useFileTags } from '../extras/media-file-tags';
import { usePlayQueueNeighbours } from '../play-queue';
import { isStreamMediaId } from '../remote-stream';
import type { PlayerSessionState } from '../types';

/**
 * #660 Music widget: the running session's song on the home screen (videos and streams never are). A song of the
 * Private Folder plays in the folder's own window, never in this session.
 */
export function useMusicWidget({ player, mediaId, session }: { player: VideoPlayer; mediaId: string | null; session: PlayerSessionState }): void {
  const audio = useIsSong(mediaId);
  const songId = mediaId && audio && !isStreamMediaId(mediaId) && !isMovedToPrivate(mediaId) ? mediaId : null;
  const artist = useFileTags(songId)?.artist ?? null;
  const art = useAlbumArt(songId);
  const audiobook = useIsAudiobook(songId);
  const { previousId, nextId } = usePlayQueueNeighbours(songId);
  const title = session.displayName;
  const shown = songId != null && title != null && session.isReady && !session.error;
  const playing = session.isPlaying;
  const hasNext = audiobook || nextId != null;
  const hasPrevious = audiobook || previousId != null;

  useEffect(() => {
    if (shown) applyMusicWidget(player, { id: songId, title, artist, art, playing, hasNext, hasPrevious });
  }, [art, artist, hasNext, hasPrevious, player, playing, shown, songId, title]);
  useEffect(() => (shown ? () => applyMusicWidget(null, null) : undefined), [shown]);
}

/** The widget must not go on naming a song that was deleted (the Recycle bin too) or moved to the Private Folder: looked at on leaving the app. */
export function useMusicWidgetCleanUp(): void {
  useEffect(() => {
    const check = async () => {
      const native = getVidoraPlayer();
      const id = native?.getMusicWidgetSong?.();
      if (!native || !id || isDeviceMediaId(id)) return;
      const engine = getV2Engine();
      if (!engine) return;
      if (isMovedToPrivate(id) || isTrashed(id) || (await engine.getLibraryItem(id)) == null) await native.clearMusicWidget();
    };
    const run = () => void check().catch(() => undefined);
    const subscription = AppState.addEventListener('change', (state) => state === 'background' && run());
    return () => subscription.remove();
  }, []);
}
