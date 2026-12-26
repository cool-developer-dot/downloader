import type { DirectMediaCandidate } from '@/media-detection/direct-analyzer/extract-page-media';

import type { PageResolution, PageResolver } from './types';

const HOST = /(?:^|\.)dailymotion\.[a-z]{2,3}$/i;
const ID = /^x[0-9a-z]+$/i;

/** The video id a Dailymotion page, embed, short link or player URL names, or null. */
export function dailymotionId(url: URL): string | null {
  const host = url.hostname.toLowerCase();
  if (host === 'dai.ly') {
    const id = url.pathname.split('/').filter(Boolean)[0];
    return id && ID.test(id) ? id : null;
  }
  if (!HOST.test(host)) return null;
  const fromQuery = url.searchParams.get('video');
  if (fromQuery && ID.test(fromQuery)) return fromQuery;
  const match = /\/(?:embed\/)?video\/(x[0-9a-z]+)/i.exec(url.pathname);
  return match ? match[1]! : null;
}

type Metadata = {
  title?: string;
  duration?: number;
  posters?: Record<string, string>;
  live_public_status?: string;
  qualities?: Record<string, { type?: string; url?: string }[]>;
  error?: { type?: string; code?: string; message?: string };
};

function candidate(url: string, kind: 'hls' | 'progressive', title: string | null, durationMs: number | null): DirectMediaCandidate {
  return {
    url: url.split('#')[0]!,
    kind,
    audioUrl: null,
    evidence: 'declared',
    origin: 'embedded_json',
    mimeType: kind === 'hls' ? 'application/vnd.apple.mpegurl' : null,
    width: null,
    height: null,
    bitrate: null,
    qualityLabel: null,
    durationMs,
  };
}

/** Dailymotion's public player metadata: the page itself carries no video URL (og:video is absent). */
export const dailymotionResolver: PageResolver = {
  id: 'dailymotion',
  matches: (url) => dailymotionId(url) !== null,
  async resolve({ url, signal, fetchJson }): Promise<PageResolution | null> {
    const id = dailymotionId(url);
    if (!id) return null;
    const meta = (await fetchJson(`https://www.dailymotion.com/player/metadata/video/${id}`, signal)) as Metadata | null;
    if (!meta) return null;
    if (meta.error) {
      return { ok: false, reason: meta.error.type === 'not_found' ? 'NOT_FOUND' : 'ACCESS_DENIED' };
    }
    const durationMs = typeof meta.duration === 'number' && meta.duration > 0 ? meta.duration * 1000 : null;
    const seen = new Set<string>();
    const candidates: DirectMediaCandidate[] = [];
    for (const list of Object.values(meta.qualities ?? {})) {
      for (const item of list) {
        if (!item.url || seen.has(item.url)) continue;
        seen.add(item.url);
        if (item.type === 'application/x-mpegURL') candidates.push(candidate(item.url, 'hls', meta.title ?? null, durationMs));
        else if (item.type === 'video/mp4') candidates.push(candidate(item.url, 'progressive', meta.title ?? null, durationMs));
      }
    }
    const posters = Object.entries(meta.posters ?? {}).sort((a, b) => Number(b[0]) - Number(a[0]));
    return {
      ok: true,
      title: meta.title ?? null,
      thumbnailUrl: posters[0]?.[1] ?? null,
      durationMs,
      live: meta.live_public_status === 'on_air',
      candidates,
      referer: 'https://www.dailymotion.com/',
    };
  },
};
