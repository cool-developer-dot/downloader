/**
 * #665 DLNA / UPnP: the media servers of the home network (a computer, router, NAS or TV box that shares its files)
 * and the way down their folders. Found and read natively (HomeNetwork.kt); a file then plays like any online stream:
 * an in-memory `stream:` id, no library row, no history. Pure: no native imports.
 */

import type { MediaServer, MediaServerEntry } from '@modules/vidorax-media';

/** The server's own top folder in every UPnP server. */
export const TOP_FOLDER = '0';

export type ServerFolder = { id: string; title: string };

/** Where the user is: a server, and the folders opened from its top one down. */
export type ServerPlace = { server: MediaServer; path: readonly ServerFolder[] };

export function openServer(server: MediaServer): ServerPlace {
  return { server, path: [{ id: TOP_FOLDER, title: server.name }] };
}

export function openFolder(place: ServerPlace, folder: ServerFolder): ServerPlace {
  return { server: place.server, path: [...place.path, folder] };
}

/** One folder up; null from the server's top one: back to the list of servers. */
export function goUp(place: ServerPlace): ServerPlace | null {
  return place.path.length > 1 ? { server: place.server, path: place.path.slice(0, -1) } : null;
}

export function currentFolder(place: ServerPlace): ServerFolder {
  return place.path[place.path.length - 1]!;
}

export function isSong(entry: Pick<MediaServerEntry, 'mimeType'>): boolean {
  return entry.mimeType != null && (entry.mimeType.startsWith('audio/') || entry.mimeType === 'application/ogg');
}

export type MediaServerProblem = 'no_wifi' | 'no_answer' | 'unsupported';

/** What to say about a native refusal. */
export function mediaServerProblem(error: unknown): MediaServerProblem {
  const code = (error as { code?: unknown } | null)?.code;
  return code === 'ERR_NO_WIFI' ? 'no_wifi' : code === 'ERR_UNSUPPORTED' ? 'unsupported' : 'no_answer';
}
