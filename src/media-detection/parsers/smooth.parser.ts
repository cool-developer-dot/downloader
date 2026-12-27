/**
 * Microsoft Smooth Streaming links (`….ism/Manifest`, live `….isml/Manifest`). The engine reads such a manifest as the
 * DASH manifest it is equivalent to, so everywhere in the app one is a DASH source; only the link's shape and its type
 * differ. Pure: no network, no React Native.
 */

import { parseUrl } from '../utils/parsed-url';

const SMOOTH_MIME = 'application/vnd.ms-sstr+xml';

/** `movie.ism`, `movie.ism/` and `movie.ism/Manifest` — not `movie.ism/Manifest(format=m3u8-aapl)` nor `movie.ism/.mpd`. */
const MANIFEST_PATH = /\.isml?(?:\/manifest)?\/?$/i;
const PRESENTATION_PATH = /\.isml?\/?$/i;
/** One piece of the stream: `movie.ism/QualityLevels(2962000)/Fragments(video=0)`. */
const FRAGMENT_PATH = /\.isml?\/.*\b(?:fragments|fragmentinfo|keyframes|rawfragments)\(/i;

function pathOf(url: string): string | null {
  try {
    return parseUrl(url).pathname;
  } catch {
    return null;
  }
}

export function isSmoothManifestUrl(url: string): boolean {
  return MANIFEST_PATH.test(pathOf(url) ?? '');
}

/** A piece of a Smooth stream: never a video on its own. */
export function isSmoothFragmentUrl(url: string): boolean {
  let path = pathOf(url) ?? '';
  try {
    path = decodeURIComponent(path);
  } catch {
    // Compared as written.
  }
  return FRAGMENT_PATH.test(path);
}

export function isSmoothMimeType(mime: string | null | undefined): boolean {
  return mime?.split(';')[0]?.trim().toLowerCase() === SMOOTH_MIME;
}

/** The manifest of a link that names the presentation alone (`….ism` → `….ism/Manifest`); any other link as it is. */
export function smoothManifestUrl(url: string): string {
  const end = url.search(/[?#]/);
  const path = end < 0 ? url : url.slice(0, end);
  if (!PRESENTATION_PATH.test(path) || !isSmoothManifestUrl(url)) {
    return url;
  }
  return `${path.replace(/\/$/, '')}/Manifest${end < 0 ? '' : url.slice(end)}`;
}
