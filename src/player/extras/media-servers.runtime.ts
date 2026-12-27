/** #665 DLNA / UPnP: plays a media server's file in the app's own player. */

import { getVidoraPlayer, type MediaServerEntry } from '@modules/vidorax-media';

import { openPlayer } from '@/navigation';

import { rememberRemoteStream } from '../remote-stream';

/** Asks the server for the file first, so a refusal is said on the list. `wanted`: the user is still waiting for it. */
export async function playMediaServerFile(entry: MediaServerEntry, wanted: () => boolean): Promise<void> {
  const native = getVidoraPlayer();
  if (!native || !entry.url) {
    throw new Error('no media server');
  }
  const uri = await native.openMediaServerFile(entry.url, entry.mimeType ?? 'video/mp4');
  if (wanted()) {
    openPlayer(rememberRemoteStream({ uri, headers: {}, contentType: 'progressive', title: entry.title, thumbnailUrl: null, mimeType: entry.mimeType }));
  }
}
