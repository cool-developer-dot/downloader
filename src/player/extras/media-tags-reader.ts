/**
 * What a media file says about itself: title, artist, album, genre, lyrics, picture, ReplayGain (ID3v2, MP4 / M4A,
 * FLAC, Ogg) and an MP4's chapters (`chpl`). Pure over a random-access reader, so only the few parts that hold the
 * tags are read from the file. Anything unexpected ends in "no tags", never in an error.
 */

import { decodeSubtitleBytes } from '../subtitles/subtitle-encoding';

export type ByteSource = { size: number; read: (offset: number, length: number) => Uint8Array };

export type FileTags = {
  title: string | null;
  artist: string | null;
  album: string | null;
  genre: string | null;
  lyrics: string | null;
  picture: { mimeType: string; bytes: Uint8Array } | null;
  /** Decibels, from REPLAYGAIN_TRACK_GAIN. */
  replayGainDb: number | null;
  chapters: { title: string; startSeconds: number }[];
};

const EMPTY = (): FileTags => ({ title: null, artist: null, album: null, genre: null, lyrics: null, picture: null, replayGainDb: null, chapters: [] });

/** A tag block bigger than this is not read whole. */
const MAX_TAG_BYTES = 12 * 1024 * 1024;

const u32 = (b: Uint8Array, o: number) => ((b[o]! << 24) | (b[o + 1]! << 16) | (b[o + 2]! << 8) | b[o + 3]!) >>> 0;
const u32le = (b: Uint8Array, o: number) => ((b[o + 3]! << 24) | (b[o + 2]! << 16) | (b[o + 1]! << 8) | b[o]!) >>> 0;
const latin1 = (b: Uint8Array) => {
  let out = '';
  for (let i = 0; i < b.length; i += 8192) out += String.fromCharCode(...b.subarray(i, i + 8192));
  return out;
};
/** Hermes may have no TextDecoder, so the subtitle files' own decoder reads the text (UTF-8 first, else the likely legacy one). */
const utf8 = (b: Uint8Array) => decodeSubtitleBytes(b).text;
function utf16(b: Uint8Array, bigEndian: boolean): string {
  let be = bigEndian;
  let start = 0;
  if (b[0] === 0xff && b[1] === 0xfe) [be, start] = [false, 2];
  else if (b[0] === 0xfe && b[1] === 0xff) [be, start] = [true, 2];
  let out = '';
  for (let i = start; i + 1 < b.length; i += 2) out += String.fromCharCode(be ? (b[i]! << 8) | b[i + 1]! : (b[i + 1]! << 8) | b[i]!);
  return out;
}
const clean = (s: string) => s.replace(/\0+$/g, '').trim() || null;

export function parseGain(text: string | null): number | null {
  const n = Number.parseFloat((text ?? '').replace(',', '.'));
  return Number.isFinite(n) && Math.abs(n) <= 40 ? n : null;
}

/** #646: the volume (0–1) a ReplayGain asks for. The player can only turn a song down, so a quiet song stays at 1. */
export const replayGainVolume = (db: number | null): number => (db == null ? 1 : Math.min(1, 10 ** (db / 20)));

// ── ID3v2 (MP3, and AAC / WAV files that carry it) ─────────────────────────────────────────────────────────────────
const syncsafe = (b: Uint8Array, o: number) => (b[o]! << 21) | (b[o + 1]! << 14) | (b[o + 2]! << 7) | b[o + 3]!;

function decodeText(encoding: number, bytes: Uint8Array): string {
  return encoding === 1 ? utf16(bytes, false) : encoding === 2 ? utf16(bytes, true) : encoding === 3 ? utf8(bytes) : latin1(bytes);
}
/** Splits at the first terminator (one zero, or two for UTF-16 at an even place). */
function splitZero(encoding: number, bytes: Uint8Array): [Uint8Array, Uint8Array] {
  const wide = encoding === 1 || encoding === 2;
  for (let i = 0; i < bytes.length; i += wide ? 2 : 1) {
    if (bytes[i] === 0 && (!wide || bytes[i + 1] === 0)) return [bytes.subarray(0, i), bytes.subarray(i + (wide ? 2 : 1))];
  }
  return [bytes, new Uint8Array(0)];
}

function readId3(source: ByteSource, tags: FileTags): boolean {
  const head = source.read(0, 10);
  if (head.length < 10 || latin1(head.subarray(0, 3)) !== 'ID3') return false;
  const version = head[3]!;
  const size = syncsafe(head, 6);
  if (size <= 0 || size > MAX_TAG_BYTES) return true;
  const body = source.read(10, size);
  const short = version === 2;
  const headerLength = short ? 6 : 10;
  let at = 0;
  if (head[5]! & 0x40 && !short) at = version === 4 ? syncsafe(body, 0) : u32(body, 0) + 4;
  while (at + headerLength <= body.length && body[at] !== 0) {
    const id = latin1(body.subarray(at, at + (short ? 3 : 4)));
    const length = short ? (body[at + 3]! << 16) | (body[at + 4]! << 8) | body[at + 5]! : version === 4 ? syncsafe(body, at + 4) : u32(body, at + 4);
    const data = body.subarray(at + headerLength, at + headerLength + length);
    at += headerLength + length;
    if (length <= 0 || data.length === 0) continue;
    const encoding = data[0]!;
    const text = () => clean(decodeText(encoding, data.subarray(1)).split('\0')[0] ?? '');
    if (id === 'TIT2' || id === 'TT2') tags.title = text();
    else if (id === 'TPE1' || id === 'TP1') tags.artist = text();
    else if (id === 'TALB' || id === 'TAL') tags.album = text();
    else if (id === 'TCON' || id === 'TCO') tags.genre = genreName(text());
    else if (id === 'USLT' || id === 'ULT') {
      tags.lyrics = clean(decodeText(encoding, splitZero(encoding, data.subarray(4))[1]));
    } else if (id === 'TXXX' || id === 'TXX') {
      const [name, value] = splitZero(encoding, data.subarray(1));
      if (/^replaygain_track_gain$/i.test(decodeText(encoding, name).replace(/\0/g, '').trim())) tags.replayGainDb = parseGain(decodeText(encoding, value));
    } else if (id === 'APIC' && !tags.picture) {
      const [mime, rest] = splitZero(0, data.subarray(1));
      const picture = splitZero(encoding, rest.subarray(1))[1];
      if (picture.length > 0) tags.picture = { mimeType: latin1(mime) || 'image/jpeg', bytes: picture };
    }
  }
  return true;
}

const ID3_GENRES = ['Blues', 'Classic Rock', 'Country', 'Dance', 'Disco', 'Funk', 'Grunge', 'Hip-Hop', 'Jazz', 'Metal', 'New Age', 'Oldies', 'Other', 'Pop', 'R&B', 'Rap', 'Reggae', 'Rock', 'Techno', 'Industrial'];
/** "(17)" and "17" are ID3v1 numbers. */
function genreName(value: string | null): string | null {
  const number = /^\(?(\d{1,3})\)?$/.exec(value ?? '')?.[1];
  return number ? (ID3_GENRES[Number(number)] ?? value) : (value?.replace(/^\(\d+\)/, '') ?? null);
}

// ── MP4 / M4A boxes ────────────────────────────────────────────────────────────────────────────────────────────────
type Mp4Box = { type: string; start: number; end: number };

function* boxes(source: ByteSource, from: number, to: number): Generator<Mp4Box> {
  let at = from;
  for (let guard = 0; at + 8 <= to && guard < 4_000; guard += 1) {
    const head = source.read(at, 16);
    if (head.length < 8) return;
    let length = u32(head, 0);
    let headerLength = 8;
    if (length === 1 && head.length >= 16) {
      length = u32(head, 8) * 2 ** 32 + u32(head, 12);
      headerLength = 16;
    } else if (length === 0) {
      length = to - at;
    }
    if (length < headerLength) return;
    yield { type: latin1(head.subarray(4, 8)), start: at + headerLength, end: Math.min(to, at + length) };
    at += length;
  }
}
const child = (source: ByteSource, parent: Mp4Box | null, type: string, skip = 0): Mp4Box | null => {
  if (parent) for (const box of boxes(source, parent.start + skip, parent.end)) if (box.type === type) return box;
  return null;
};
const bytesOf = (source: ByteSource, box: Mp4Box | null) => (box && box.end - box.start <= MAX_TAG_BYTES ? source.read(box.start, box.end - box.start) : new Uint8Array(0));

function readMp4(source: ByteSource, tags: FileTags): boolean {
  if (latin1(source.read(4, 4)) !== 'ftyp') return false;
  const moov = child(source, { type: '', start: 0, end: source.size }, 'moov');
  const udta = child(source, moov, 'udta');
  const chpl = bytesOf(source, child(source, udta, 'chpl'));
  if (chpl.length > 9) tags.chapters = parseChpl(chpl);
  const ilst = child(source, child(source, udta, 'meta'), 'ilst', 0) ?? child(source, child(source, udta, 'meta'), 'ilst', 4);
  if (!ilst) return true;
  for (const item of boxes(source, ilst.start, ilst.end)) {
    const data = child(source, item, 'data');
    if (!data) continue;
    const value = () => clean(utf8(bytesOf(source, data).subarray(8)));
    if (item.type === '\u00a9nam') tags.title = value();
    else if (item.type === '\u00a9ART') tags.artist = value();
    else if (item.type === '\u00a9alb') tags.album = value();
    else if (item.type === '\u00a9gen') tags.genre = value();
    else if (item.type === '\u00a9lyr') tags.lyrics = value();
    else if (item.type === 'covr') {
      const bytes = bytesOf(source, data).subarray(8);
      if (bytes.length > 0) tags.picture = { mimeType: bytes[0] === 0x89 ? 'image/png' : 'image/jpeg', bytes };
    } else if (item.type === '----') {
      const name = utf8(bytesOf(source, child(source, item, 'name')).subarray(4));
      if (/^replaygain_track_gain$/i.test(name.trim())) tags.replayGainDb = parseGain(value());
    }
  }
  return true;
}

/** Nero chapters: a count, then each start in 100 ns units and its name. */
export function parseChpl(b: Uint8Array): FileTags['chapters'] {
  const chapters: FileTags['chapters'] = [];
  let at = b[0] === 1 ? 8 : 4;
  const count = b[at]!;
  at += 1;
  for (let i = 0; i < count && at + 9 <= b.length; i += 1) {
    const start = (u32(b, at) * 2 ** 32 + u32(b, at + 4)) / 10_000_000;
    const length = b[at + 8]!;
    chapters.push({ title: clean(utf8(b.subarray(at + 9, at + 9 + length))) ?? String(i + 1), startSeconds: start });
    at += 9 + length;
  }
  return chapters;
}

// ── Vorbis comments (FLAC, Ogg Vorbis, Opus) ───────────────────────────────────────────────────────────────────────
function readVorbisComments(b: Uint8Array, tags: FileTags): void {
  let at = 4 + u32le(b, 0);
  const count = u32le(b, at);
  at += 4;
  for (let i = 0; i < count && at + 4 <= b.length; i += 1) {
    const length = u32le(b, at);
    const entry = utf8(b.subarray(at + 4, at + 4 + length));
    at += 4 + length;
    const equals = entry.indexOf('=');
    const value = clean(entry.slice(equals + 1));
    const key = entry.slice(0, equals).toUpperCase();
    if (key === 'TITLE') tags.title = value;
    else if (key === 'ARTIST') tags.artist ??= value;
    else if (key === 'ALBUM') tags.album = value;
    else if (key === 'GENRE') tags.genre ??= value;
    else if (key === 'LYRICS' || key === 'UNSYNCEDLYRICS') tags.lyrics = value;
    else if (key === 'REPLAYGAIN_TRACK_GAIN') tags.replayGainDb = parseGain(value);
  }
}

function readFlac(source: ByteSource, tags: FileTags): boolean {
  if (latin1(source.read(0, 4)) !== 'fLaC') return false;
  let at = 4;
  for (let guard = 0; guard < 128; guard += 1) {
    const head = source.read(at, 4);
    if (head.length < 4) return true;
    const length = (head[1]! << 16) | (head[2]! << 8) | head[3]!;
    const type = head[0]! & 0x7f;
    if (type === 4) readVorbisComments(source.read(at + 4, length), tags);
    else if (type === 6 && !tags.picture && length < MAX_TAG_BYTES) {
      const b = source.read(at + 4, length);
      const mimeLength = u32(b, 4);
      const descriptionAt = 8 + mimeLength;
      const dataAt = descriptionAt + 4 + u32(b, descriptionAt) + 16;
      const bytes = b.subarray(dataAt + 4, dataAt + 4 + u32(b, dataAt));
      if (bytes.length > 0) tags.picture = { mimeType: latin1(b.subarray(8, 8 + mimeLength)) || 'image/jpeg', bytes };
    }
    if (head[0]! & 0x80) return true;
    at += 4 + length;
  }
  return true;
}

function readOgg(source: ByteSource, tags: FileTags): boolean {
  if (latin1(source.read(0, 4)) !== 'OggS') return false;
  const start = source.read(0, 64 * 1024);
  const text = latin1(start);
  const vorbis = text.indexOf('\u0003vorbis');
  const opus = text.indexOf('OpusTags');
  const at = vorbis >= 0 ? vorbis + 7 : opus >= 0 ? opus + 8 : -1;
  if (at >= 0) readVorbisComments(start.subarray(at), tags);
  return true;
}

export function readFileTags(source: ByteSource): FileTags {
  const tags = EMPTY();
  try {
    if (!readId3(source, tags) && !readMp4(source, tags) && !readFlac(source, tags)) readOgg(source, tags);
  } catch {
    // A damaged tag block: what was read so far stands.
  }
  return tags;
}
