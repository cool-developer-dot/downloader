/** #870 E-book reader: an EPUB is a ZIP of web pages; this finds its title and chapters and makes one page whole. Pure. */
import { safeEntryPath, type ByteSource } from '../archive/byte-file';
import { textOf } from '../archive/zip-crypto';
import { ArchiveError, readZip, type ZipEntry } from '../archive/zip-read';
import { readSmallEntry } from './apk-info';

export type EpubChapter = { path: string; title: string | null };
export type EpubBook = { title: string | null; author: string | null; chapters: EpubChapter[]; entries: Map<string, ZipEntry> };

const MAX_PAGE = 4 * 1024 * 1024;
const MAX_PICTURE = 6 * 1024 * 1024;

const attribute = (tag: string, name: string): string | null => {
  const match = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i').exec(tag);
  return match ? plain(match[2] ?? match[3] ?? '') : null;
};

function plain(text: string): string {
  return text
    .replace(/<[^>]*>/g, '')
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Math.min(Number(code), 0x10ffff)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => String.fromCodePoint(Math.min(parseInt(code, 16), 0x10ffff)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

/** `href` as seen from the page `from`, inside the book. */
export function resolveInBook(from: string, href: string): string {
  const [path = ''] = href.split('#');
  let decoded = path;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    // Kept as written.
  }
  const parts = decoded.startsWith('/') ? [] : from.split('/').slice(0, -1);
  for (const part of decoded.split('/')) {
    if (part === '..') parts.pop();
    else if (part && part !== '.') parts.push(part);
  }
  return safeEntryPath(parts.join('/'));
}

export async function readEpub(source: ByteSource): Promise<EpubBook> {
  const entries = new Map(readZip(source).map((entry) => [entry.path, entry] as const));
  const text = async (path: string) => {
    const entry = entries.get(path);
    if (!entry) throw new ArchiveError('damaged');
    return textOf(await readSmallEntry(source, entry, MAX_PAGE));
  };
  const container = await text('META-INF/container.xml');
  const root = attribute(/<rootfile\b[^>]*>/i.exec(container)?.[0] ?? '', 'full-path');
  if (!root) throw new ArchiveError('damaged');
  const packagePath = safeEntryPath(root);
  const opf = await text(packagePath);
  const items = new Map((opf.match(/<(?:opf:)?item\b[^>]*>/gi) ?? []).map((tag) => [attribute(tag, 'id') ?? '', tag] as const));
  const named = await chapterNames(items, packagePath, text).catch(() => new Map<string, string>());
  const chapters = (opf.match(/<(?:opf:)?itemref\b[^>]*>/gi) ?? [])
    .map((tag) => attribute(items.get(attribute(tag, 'idref') ?? '') ?? '', 'href'))
    .filter((href): href is string => Boolean(href))
    .map((href) => resolveInBook(packagePath, href))
    .filter((path) => entries.has(path))
    .map((path) => ({ path, title: named.get(path) ?? null }));
  if (chapters.length === 0) throw new ArchiveError('damaged');
  const field = (name: string) => plain(new RegExp(`<dc:${name}\\b[^>]*>([\\s\\S]*?)</dc:${name}>`, 'i').exec(opf)?.[1] ?? '') || null;
  return { title: field('title'), author: field('creator'), chapters, entries };
}

/** The contents list: EPUB 3's nav page, or EPUB 2's NCX. */
async function chapterNames(items: Map<string, string>, packagePath: string, text: (path: string) => Promise<string>): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  const remember = (from: string, href: string | null | undefined, title: string) => {
    if (!href || !title) return;
    const path = resolveInBook(from, href);
    if (!names.has(path)) names.set(path, title);
  };
  const tags = [...items.values()];
  const nav = attribute(tags.find((tag) => /\bnav\b/.test(attribute(tag, 'properties') ?? '')) ?? '', 'href');
  if (nav) {
    const path = resolveInBook(packagePath, nav);
    for (const [, tag, title] of (await text(path)).matchAll(/(<a\b[^>]*>)([\s\S]*?)<\/a>/gi)) remember(path, attribute(tag!, 'href'), plain(title!));
    return names;
  }
  const ncx = attribute(tags.find((tag) => attribute(tag, 'media-type') === 'application/x-dtbncx+xml') ?? '', 'href');
  if (ncx) {
    const path = resolveInBook(packagePath, ncx);
    for (const [, title, tag] of (await text(path)).matchAll(/<navLabel>([\s\S]*?)<\/navLabel>\s*(<content\b[^>]*>)/gi)) remember(path, attribute(tag!, 'src'), plain(title!));
  }
  return names;
}

const PICTURE_TYPE: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml' };

/** One chapter as a page of its own: no scripts, nothing from the internet, its pictures inside it. */
export async function readChapter(source: ByteSource, book: EpubBook, path: string, base64: (bytes: Uint8Array) => string): Promise<string> {
  const entry = book.entries.get(path);
  if (!entry) throw new ArchiveError('damaged');
  const page = textOf(await readSmallEntry(source, entry, MAX_PAGE));
  const body = (/<body\b[^>]*>([\s\S]*)<\/body>/i.exec(page)?.[1] ?? page)
    .replace(/<(script|style|iframe|object|embed|form)\b[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<(script|iframe|object|embed|link|meta|base)\b[^>]*>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  const pieces: string[] = [];
  let last = 0;
  for (const match of body.matchAll(/(\s(?:src|xlink:href|href)\s*=\s*)("([^"]*)"|'([^']*)')/gi)) {
    const href = match[3] ?? match[4] ?? '';
    const extension = /\.(\w+)(?:[?#].*)?$/.exec(href)?.[1]?.toLowerCase() ?? '';
    const type = PICTURE_TYPE[extension];
    const picture = type && !/^[a-z]+:/i.test(href) ? book.entries.get(resolveInBook(path, href)) : undefined;
    pieces.push(body.slice(last, match.index));
    if (picture && picture.size <= MAX_PICTURE) pieces.push(`${match[1]}"data:${type};base64,${base64(await readSmallEntry(source, picture, MAX_PICTURE))}"`);
    last = match.index + match[0].length;
  }
  return pieces.join('') + body.slice(last);
}
