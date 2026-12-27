/**
 * An online stream this phone cannot play, handed to another player app (the system chooser, VidoraX left out). The
 * stream's address and the page's Referer/User-Agent/Origin go along; the session's cookies never do.
 */

import { getVidoraMedia, isVidoraMediaAvailable } from '@modules/vidorax-media';

import { knownRemoteStream, streamOpenWithHeaders, streamOpenWithMimeType } from './remote-stream';

/** Resolves with the rejection code (ERR_NO_APP, ERR_NOT_FOUND…), or null when the chooser opened. */
export async function openStreamWithOtherApp(mediaId: string): Promise<string | null> {
  const stream = knownRemoteStream(mediaId);
  if (!stream || !isVidoraMediaAvailable()) {
    return 'ERR_NOT_FOUND';
  }
  if (!/^https?:/i.test(stream.uri)) {
    // #665: a home media server's file, which only VidoraX itself can read.
    return 'ERR_NO_APP';
  }
  const open = getVidoraMedia().openStreamWith;
  if (!open) {
    return 'ERR_NOT_FOUND';
  }
  try {
    await open(stream.uri, streamOpenWithMimeType(stream.contentType), stream.title || null, streamOpenWithHeaders(stream.headers));
    return null;
  } catch (error) {
    const code = (error as { code?: unknown })?.code;
    return typeof code === 'string' ? code : 'ERR_UNKNOWN';
  }
}
