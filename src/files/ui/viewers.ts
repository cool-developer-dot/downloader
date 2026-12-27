/** Which of VidoraX's own viewers shows a file (guide screen 60). Pure. */
import { fileExtension } from './file-types';

export const VIEWER_KINDS = ['image', 'text', 'code', 'epub', 'hex'] as const;
export type ViewerKind = (typeof VIEWER_KINDS)[number];

const IMAGES = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'heic', 'heif', 'avif', 'svg', 'ico']);
const TEXT = new Set([
  'txt', 'md', 'log', 'csv', 'tsv', 'srt', 'vtt', 'ass', 'ssa', 'lrc', 'sub', 'nfo', 'ini', 'cfg', 'conf', 'properties', 'm3u', 'm3u8', 'pls', 'cue', 'rtf',
  // The other text subtitles, notes, link files and playlists of the formats guide.
  'sbv', 'smi', 'sami', 'ttml', 'dfxp', 'scc', 'idx', 'markdown', 'tex', 'latex', 'bib', 'tab', 'xspf', 'meta4', 'metalink', 'url', 'env',
]);
const CODE = new Set([
  'js', 'jsx', 'ts', 'tsx', 'mjs', 'json', 'html', 'htm', 'xml', 'css', 'scss', 'py', 'java', 'kt', 'kts', 'c', 'h', 'cpp', 'hpp', 'cs', 'go', 'rs', 'rb', 'php',
  'swift', 'dart', 'lua', 'pl', 'r', 'sql', 'sh', 'bash', 'bat', 'ps1', 'yml', 'yaml', 'toml', 'gradle', 'vue', 'svelte',
  'xhtml', 'xsd', 'xsl', 'jsonl', 'ndjson', 'geojson', 'ipynb', 'rss', 'atom', 'opml', 'sass', 'less',
]);

/** The viewer a file opens in, or null when VidoraX has none for it (any file still opens as bytes). */
export function viewerOf(name: string, mimeType: string | null = null): Exclude<ViewerKind, 'hex'> | null {
  const extension = fileExtension(name);
  if (IMAGES.has(extension)) return 'image';
  if (extension === 'epub' || mimeType === 'application/epub+zip') return 'epub';
  if (CODE.has(extension)) return 'code';
  if (TEXT.has(extension)) return 'text';
  if (extension) return null;
  return mimeType?.startsWith('image/') ? 'image' : mimeType?.startsWith('text/') ? 'text' : null;
}

/** Kinds of file the user can have opened by another app instead (#947). */
export const ASSOCIATION_KINDS = ['image', 'text', 'epub', 'pdf', 'archive'] as const;
export type AssociationKind = (typeof ASSOCIATION_KINDS)[number];

export type CodePiece = { text: string; kind: 'plain' | 'comment' | 'string' | 'number' | 'word' };

const WORDS = new Set(
  ('abstract and as async await bool boolean break case catch class const continue def default del do double elif else enum except export extends false final finally float fn for from fun func function if impl implements ' +
    'import in int interface is let long match module mut new nil none not null object or override package pass private protected public raise return self static string struct super switch this throw true try type undefined ' +
    'use val var void when where while with yield').split(' '),
);
const TOKEN = /(\/\/.*|\/\*.*?(?:\*\/|$)|<!--.*?(?:-->|$)|#(?![0-9a-fA-F]{3,8}\b).*)|("(?:\\.|[^"\\])*"?|'(?:\\.|[^'\\])*'?|`(?:\\.|[^`\\])*`?)|(\b\d[\w.]*)|([A-Za-z_]\w*)/g;

/** One line of code cut into coloured pieces: a light touch, not a parser. */
export function colourLine(line: string): CodePiece[] {
  if (line.length > 2000) return [{ text: line, kind: 'plain' }];
  const pieces: CodePiece[] = [];
  const push = (text: string, kind: CodePiece['kind']) => {
    if (!text) return;
    const last = pieces[pieces.length - 1];
    if (last?.kind === kind) last.text += text;
    else pieces.push({ text, kind });
  };
  let at = 0;
  for (const match of line.matchAll(TOKEN)) {
    push(line.slice(at, match.index), 'plain');
    push(match[0], match[1] ? 'comment' : match[2] ? 'string' : match[3] ? 'number' : WORDS.has(match[0]) ? 'word' : 'plain');
    at = match.index + match[0].length;
  }
  push(line.slice(at), 'plain');
  return pieces;
}

export const HEX_ROW = 8;
/** "0000001F  50 4B 03 04 14 00 00 00  PK......" */
export function hexRow(bytes: Uint8Array, offset: number): { offset: string; hex: string; text: string } {
  const cells = Array.from(bytes, (byte) => byte.toString(16).toUpperCase().padStart(2, '0'));
  return {
    offset: offset.toString(16).toUpperCase().padStart(8, '0'),
    hex: cells.join(' ').padEnd(HEX_ROW * 3 - 1, ' '),
    text: Array.from(bytes, (byte) => (byte >= 32 && byte < 127 ? String.fromCharCode(byte) : '·')).join(''),
  };
}
