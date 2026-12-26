/** #674 IPTV M3U: the channels of a playlist of web links. Pure. */

import { parseExtinf } from '@/playlists/m3u';

export type IptvChannel = { name: string; group: string | null; url: string };

/** More than a list on a phone can use; the rest is left out. */
export const MAX_CHANNELS = 5_000;

export function parseIptvPlaylist(text: string): IptvChannel[] {
  const channels: IptvChannel[] = [];
  let name: string | null = null;
  let group: string | null = null;
  for (const raw of text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/)) {
    const line = raw.trim();
    if (/^#EXTINF:/i.test(line)) {
      name = parseExtinf(line).title;
      group = /group-title="([^"]*)"/i.exec(line)?.[1]?.trim() || null;
    } else if (/^#EXTGRP:/i.test(line)) {
      group = line.slice(8).trim() || null;
    } else if (/^https?:\/\//i.test(line)) {
      if (channels.length < MAX_CHANNELS) channels.push({ name: name || line, group, url: line });
      name = null;
      group = null;
    }
  }
  return channels;
}

export function filterChannels(channels: readonly IptvChannel[], query: string): IptvChannel[] {
  const wanted = query.trim().toLowerCase();
  return wanted ? channels.filter((c) => `${c.name} ${c.group ?? ''}`.toLowerCase().includes(wanted)) : [...channels];
}
