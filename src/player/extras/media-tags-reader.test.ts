import assert from 'node:assert/strict';
import { test } from 'node:test';

import { parseChpl, readFileTags, replayGainVolume, type ByteSource } from './media-tags-reader.ts';

const text = (s: string) => [...new TextEncoder().encode(s)];
const latin = (s: string) => [...s].map((c) => c.charCodeAt(0));
const be = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const le = (n: number) => be(n).reverse();
const safe = (n: number) => [(n >>> 21) & 127, (n >>> 14) & 127, (n >>> 7) & 127, n & 127];
const source = (bytes: number[]): ByteSource => {
  const all = Uint8Array.from(bytes);
  return { size: all.length, read: (offset, length) => all.subarray(offset, offset + length) };
};
const utf16le = (s: string) => [0xff, 0xfe, ...[...s].flatMap((c) => [c.charCodeAt(0) & 255, c.charCodeAt(0) >> 8])];

test('ID3: names in two alphabets, a numbered genre, lyrics, gain and the picture', () => {
  const frame = (id: string, data: number[]) => [...latin(id), ...be(data.length), 0, 0, ...data];
  const frames = [
    ...frame('TIT2', [1, ...utf16le('نغمہ')]),
    ...frame('TPE1', [3, ...text('Artist')]),
    ...frame('TCON', [0, ...latin('(17)')]),
    ...frame('USLT', [3, ...latin('eng'), 0, ...text('La la')]),
    ...frame('TXXX', [0, ...latin('REPLAYGAIN_TRACK_GAIN'), 0, ...latin('-6.0 dB')]),
    ...frame('APIC', [0, ...latin('image/png'), 0, 3, 0, 1, 2, 3]),
  ];
  const tags = readFileTags(source([...latin('ID3'), 3, 0, 0, ...safe(frames.length), ...frames]));
  assert.deepEqual([tags.title, tags.artist, tags.genre, tags.lyrics, tags.replayGainDb], ['نغمہ', 'Artist', 'Rock', 'La la', -6]);
  assert.equal(tags.picture?.mimeType, 'image/png');
  assert.deepEqual([...tags.picture!.bytes], [1, 2, 3]);
});

test('MP4: its names and its chapters', () => {
  const box = (type: string, data: number[]) => [...be(data.length + 8), ...latin(type), ...data];
  const item = (type: string, value: string) => box(type, box('data', [...be(1), ...be(0), ...text(value)]));
  const chapter = (seconds: number, name: string) => [...be(0), ...be(seconds * 10_000_000), text(name).length, ...text(name)];
  const chpl = [1, 0, 0, 0, 0, 0, 0, 0, 2, ...chapter(0, 'Start'), ...chapter(60, 'باب')];
  const udta = box('udta', [...box('chpl', chpl), ...box('meta', [0, 0, 0, 0, ...box('ilst', [...item('\u00a9nam', 'Film'), ...item('\u00a9ART', 'Who')])])]);
  const tags = readFileTags(source([...box('ftyp', latin('M4A ')), ...box('moov', udta), ...box('mdat', [1, 2, 3])]));
  assert.deepEqual([tags.title, tags.artist], ['Film', 'Who']);
  assert.deepEqual(tags.chapters, [
    { title: 'Start', startSeconds: 0 },
    { title: 'باب', startSeconds: 60 },
  ]);
  assert.deepEqual(parseChpl(Uint8Array.from([0, 0, 0, 0, 5])), [], 'a count without chapters');
});

test('FLAC: the comments block', () => {
  const comment = (s: string) => [...le(text(s).length), ...text(s)];
  const block = [...comment('enc'), ...le(3), ...comment('title=Song'), ...comment('ARTIST=A'), ...comment('ARTIST=B')];
  const tags = readFileTags(source([...latin('fLaC'), 0x84, 0, 0, block.length, ...block]));
  assert.deepEqual([tags.title, tags.artist], ['Song', 'A']);
});

test('damaged or unknown files have no tags and never throw', () => {
  for (const bytes of [[], [1, 2, 3], latin('ID3'), [...latin('ID3'), 3, 0, 0, 0, 0, 1, 0, ...latin('TIT2'), 255, 255, 255, 255], [...be(8), ...latin('ftyp'), ...be(4), ...latin('moov')], latin('fLaC')]) {
    assert.equal(readFileTags(source(bytes)).artist, null);
  }
});

test('#646: a loud song is turned down, a quiet one is left', () => {
  assert.equal(replayGainVolume(null), 1);
  assert.equal(replayGainVolume(6), 1);
  assert.ok(Math.abs(replayGainVolume(-6) - 0.501) < 0.001);
});
