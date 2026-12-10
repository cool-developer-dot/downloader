/**
 * Formats guide (Downloadable File Formats Guide, parts 1–5): which Files tile each downloadable format is filed
 * under, by its extension. Pure; the one table both type classifiers (`src/files/ui/file-types.ts`,
 * `src/files/engine/file-types.ts`) read, so a format can never land in one tile on the Files tab and another on the
 * Storage page.
 *
 * Fonts, 3D and CAD files, programs, keys and the like have no tile: they are `other`, listed under "Other files".
 */

export type ExtensionKind = 'video' | 'audio' | 'image' | 'doc' | 'archive' | 'apk';

const KINDS: Record<ExtensionKind, readonly string[]> = {
  // Part 1: video containers, streaming manifests, camera and raw streams.
  video: [
    'mp4', 'm4v', 'mkv', 'webm', 'mov', 'qt', 'avi', 'wmv', 'asf', 'flv', 'f4v', '3gp', '3g2', 'mpg', 'mpeg', 'mpe',
    'm2v', 'm1v', 'ts', 'mts', 'm2ts', 'm2t', 'tod', 'mod', 'vob', 'ogv', 'ogm', 'mxf', 'rm', 'rmvb', 'dv', 'dif',
    'divx', 'xvid', 'swf', 'm3u8', 'mpd', 'ism', 'isml', 'r3d', 'braw', 'ari', 'h264', '264', 'h265', '265', 'hevc',
    'ivf', 'y4m', 'nut', 'evo', 'wtv', 'dvr-ms',
  ],
  // Part 3: audio, playlists of audio.
  audio: [
    'mp3', 'aac', 'm4a', 'm4b', 'm4r', 'ogg', 'oga', 'opus', 'weba', 'wav', 'wave', 'flac', 'alac', 'aiff', 'aif',
    'aifc', 'ape', 'wv', 'tta', 'dsf', 'dff', 'wma', 'amr', 'awb', 'ac3', 'eac3', 'ec3', 'dts', 'mid', 'midi', 'kar',
    'mka', 'mpc', 'spx', 'caf', 'au', 'snd', 'ra', 'ram', 'xm', 'it', 's3m', 'mp2', 'mpga', 'm3u', 'pls', 'xspf',
  ],
  // Part 2: pictures, animations, icons, vector, layered and camera RAW images.
  image: [
    'jpg', 'jpeg', 'jfif', 'pjpeg', 'png', 'apng', 'webp', 'avif', 'heic', 'heif', 'jxl', 'jp2', 'j2k', 'jpx', 'jxr',
    'wdp', 'bmp', 'tif', 'tiff', 'tga', 'pcx', 'pbm', 'pgm', 'ppm', 'pnm', 'dds', 'exr', 'hdr', 'gif', 'mng', 'ico',
    'cur', 'icns', 'svg', 'svgz', 'eps', 'ai', 'emf', 'wmf', 'psd', 'psb', 'xcf', 'kra', 'ora',
    'cr2', 'cr3', 'crw', 'nef', 'nrw', 'arw', 'srf', 'sr2', 'dng', 'raf', 'orf', 'rw2', 'pef', 'srw', 'x3f', 'raw',
    'rwl', '3fr', 'erf', 'kdc', 'mrw',
  ],
  // Part 4: documents, spreadsheets, slides, web pages, eBooks; and the text people read: subtitles, lyrics, data
  // and code files, mail, calendars and contacts.
  doc: [
    'pdf', 'xps', 'oxps', 'ps', 'djvu', 'djv', 'doc', 'dot', 'docx', 'dotx', 'docm', 'dotm', 'rtf', 'odt', 'ott',
    'pages', 'wps', 'txt', 'log', 'md', 'markdown', 'tex', 'latex', 'bib', 'xls', 'xlt', 'xlsx', 'xltx', 'xlsm',
    'xlsb', 'xltm', 'ods', 'ots', 'numbers', 'csv', 'tsv', 'tab', 'ppt', 'pps', 'pot', 'pptx', 'ppsx', 'potx', 'pptm',
    'ppsm', 'potm', 'odp', 'otp', 'key', 'html', 'htm', 'xhtml', 'mht', 'mhtml', 'vsd', 'vsdx', 'mpp', 'pub', 'one',
    'onetoc2', 'odg',
    'epub', 'mobi', 'prc', 'azw', 'azw3', 'kfx', 'fb2', 'cbz', 'cbr', 'cb7', 'cbt', 'lit', 'pdb', 'ibooks',
    'srt', 'vtt', 'ass', 'ssa', 'sub', 'smi', 'sami', 'ttml', 'dfxp', 'sbv', 'idx', 'sup', 'scc', 'lrc',
    'json', 'jsonl', 'ndjson', 'xml', 'xsd', 'xsl', 'yaml', 'yml', 'toml', 'ini', 'cfg', 'conf', 'env', 'sql', 'rss',
    'atom', 'opml', 'ipynb', 'geojson', 'kml', 'gpx',
    'js', 'mjs', 'jsx', 'tsx', 'css', 'scss', 'sass', 'less', 'c', 'cpp', 'h', 'hpp', 'java', 'cs', 'go', 'rs', 'php',
    'swift', 'kt',
    'eml', 'emlx', 'msg', 'mbox', 'ics', 'ical', 'vcf', 'vcard',
  ],
  // Part 5.1–5.2: archives, compressed files, split archives and disk images.
  archive: [
    'zip', 'zipx', 'rar', '7z', 'tar', 'gz', 'tgz', 'bz2', 'tbz', 'tbz2', 'xz', 'txz', 'lzma', 'tlz', 'zst', 'zstd',
    'tzst', 'br', 'cab', 'lzh', 'lha', 'arj', 'z', 'sit', 'sitx', 'iso', 'dmg', 'img', 'cue', 'vhd', 'vhdx',
    'vmdk', 'qcow2', 'ova', 'ovf', 'lz', 'lz4', 'cpio', 'ar',
  ],
  // Part 5.3: Android apps (never installed by VidoraX; they open on their details page).
  apk: ['apk', 'apks', 'xapk', 'apkm', 'aab'],
};

const BY_EXTENSION = new Map<string, ExtensionKind>();
for (const kind of Object.keys(KINDS) as ExtensionKind[]) {
  for (const extension of KINDS[kind]) {
    BY_EXTENSION.set(extension, kind);
  }
}

/** Split archive parts: `.001`, `.z01`, `.r00`, `.part1.rar` (the last is a `.rar` already). */
const SPLIT_PART = /^(?:\d{3}|z\d{2}|r\d{2})$/;

/** The tile a lower-case extension (no dot) belongs to; null when the guide gives it none. */
export function kindOfExtension(extension: string): ExtensionKind | null {
  const value = extension.toLowerCase();
  return BY_EXTENSION.get(value) ?? (SPLIT_PART.test(value) ? 'archive' : null);
}

/** Every extension in the table (tests). */
export function knownExtensions(): string[] {
  return [...BY_EXTENSION.keys()];
}

/**
 * Formats guide: audio and video files VidoraX's player cannot read on any phone — playlists and pointers to other
 * files, streaming manifests saved as files, camera and raw streams, Flash, and old or rare codecs Android has no
 * reader for. They open with another app ("Open with") instead of an error in the player.
 */
const NOT_PLAYABLE_IN_APP = new Set([
  'm3u', 'pls', 'xspf', 'ram', 'mpd', 'ism', 'isml', 'r3d', 'braw', 'ari', 'swf', 'h264', '264', 'h265', '265', 'hevc',
  'ivf', 'y4m', 'nut', 'evo', 'wtv', 'dvr-ms', 'rm', 'rmvb', 'ra', 'wmv', 'asf', 'wma', 'mxf', 'dv', 'dif', 'ape', 'wv',
  'tta', 'dsf', 'dff', 'mpc', 'spx', 'caf', 'au', 'snd', 'aiff', 'aif', 'aifc', 'xm', 'it', 's3m', 'mid', 'midi',
  'kar', 'dts', 'm2v', 'm1v',
]);

/** False for a format the player cannot read (see [NOT_PLAYABLE_IN_APP]); true for everything else. */
export function playsInApp(extension: string): boolean {
  return !NOT_PLAYABLE_IN_APP.has(extension.toLowerCase());
}
