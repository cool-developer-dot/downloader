/**
 * Link grabber (#484) over any page: the links to files a page has — videos, songs, documents, pictures — read from the
 * page itself, or from its HTML when the page can't answer. Pure: no React Native.
 */

import { BROWSER_CHROME_CHANNEL } from '@/browser/bridge/browser-chrome.channel';
import { resolvePageUrl } from '@/media-detection/direct-analyzer/media-url';

import { classifyIntakeLink } from './link-intake';

/** What one answer holds at most (the bridge reads ≤ 50,000 characters). */
export const PAGE_FILES_MAX = 400;
const MAX_LENGTH = 2_048;
const MAX_CHARS = 40_000;

/**
 * The script that asks the page for its files. Fixed text: only `requestId` and the app's own extension list go in.
 * `File:Photo.jpg` is a wiki's page about a picture, not the picture, so a name with a colon doesn't count.
 */
export function buildPageFilesScript(requestId: string, extensions: readonly string[]): string {
  return `(function(){
  try {
    var FILE = new RegExp('/[^/:]+\\\\.(?:${extensions.join('|')})$', 'i');
    var links = [], seen = {}, chars = 0;
    function add(value, always) {
      var url = String(value || '').split('#')[0];
      if (links.length >= ${PAGE_FILES_MAX} || !/^https?:/i.test(url) || url.length > ${MAX_LENGTH} || seen[url]) return;
      if (!always && !FILE.test(url.split('?')[0])) return;
      if (chars + url.length > ${MAX_CHARS}) return;
      seen[url] = true;
      chars += url.length;
      links.push(url);
    }
    var media = document.querySelectorAll('video, audio, source');
    for (var i = 0; i < media.length; i++) { add(media[i].currentSrc, true); add(media[i].src, true); }
    var anchors = document.querySelectorAll('a[href], area[href]');
    for (var j = 0; j < anchors.length; j++) add(anchors[j].href, false);
    window.ReactNativeWebView.postMessage(JSON.stringify({
      channel: ${JSON.stringify(BROWSER_CHROME_CHANNEL)},
      type: 'page_links',
      payload: { requestId: ${JSON.stringify(requestId)}, pageUrl: String(location.href), links: links },
      ts: Date.now()
    }));
  } catch (e) {}
  return true;
})();
true;`;
}

const LINK = /<(a|area|video|audio|source)\b[^>]*?\s(?:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi;

function decode(value: string): string {
  return value.replace(/&amp;|&#38;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'");
}

/** The same links, from the page's HTML. */
export function pageFilesInHtml(html: string, pageUrl: string, extensions: readonly string[]): string[] {
  const base = /<base\b[^>]*\shref\s*=\s*["']([^"']+)["']/i.exec(html)?.[1];
  const from = (base && resolvePageUrl(decode(base), pageUrl)) || pageUrl;
  const found: string[] = [];
  const known = new Set(extensions);
  for (const match of html.matchAll(LINK)) {
    if (found.length >= PAGE_FILES_MAX) break;
    const link = decode(match[2] ?? match[3] ?? match[4] ?? '');
    const player = !/^a(?:rea)?$/i.test(match[1]!);
    // Looked at before it is resolved: that takes milliseconds each on a phone, and a page can have thousands of links.
    if (!player && !isFileLink(link, known)) continue;
    const url = resolvePageUrl(link, from);
    if (url) found.push(url);
  }
  return selectPageFiles(found, pageUrl);
}

function isFileLink(link: string, extensions: ReadonlySet<string>): boolean {
  const name = link.split(/[?#]/, 1)[0]!.split('/').pop() ?? '';
  const dot = name.lastIndexOf('.');
  return dot > 0 && !/:|%3a/i.test(name) && extensions.has(name.slice(dot + 1).toLowerCase());
}

/** The links the list offers: http(s) addresses the app may fetch, each once, in page order. */
export function selectPageFiles(raw: readonly unknown[], pageUrl: string): string[] {
  const out = new Set<string>();
  for (const value of raw) {
    if (out.size >= PAGE_FILES_MAX) break;
    const url = typeof value === 'string' ? resolvePageUrl(value, pageUrl) : null;
    if (url && url.length <= MAX_LENGTH && classifyIntakeLink(url) === 'ok') out.add(url);
  }
  return [...out];
}
