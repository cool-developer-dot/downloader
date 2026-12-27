import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { classifySource } from './classify-source';

const text = (value: string) => new TextEncoder().encode(value);
const bytes = (...values: number[]) => new Uint8Array([...values, ...new Array(Math.max(0, 64 - values.length)).fill(0)]);

/** The first bytes of https://cdn.jsdelivr.net/gh/belaviyo/download-with/samples/sample (an FLV; no extension). */
const FLV_HEADER = bytes(0x46, 0x4c, 0x56, 0x01, 0x05, 0x00, 0x00, 0x00, 0x09, 0x00, 0x00, 0x00, 0x00, 0x12, 0x00, 0x01);

describe('classifySource: the bytes decide, then the Content-Type, then the extension', () => {
  test('an extensionless URL served as application/octet-stream is an FLV by its bytes (belaviyo `sample`)', () => {
    const cls = classifySource({
      url: 'https://cdn.jsdelivr.net/gh/belaviyo/download-with/samples/sample',
      contentType: 'application/octet-stream',
      prefix: FLV_HEADER,
    });
    assert.deepEqual(cls, { type: 'media', mediaType: 'video', container: 'flv', mimeType: 'video/x-flv', evidence: 'bytes' });
  });

  test('the bytes beat a wrong label: an MP4 served as text/plain, a WebM named .mp4', () => {
    const mp4 = bytes(0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 2, 0, 0x69, 0x73, 0x6f, 0x6d);
    assert.equal((classifySource({ url: 'https://x.test/a', contentType: 'text/plain', prefix: mp4 }) as { container: string }).container, 'mp4');
    const webm = bytes(0x1a, 0x45, 0xdf, 0xa3, 0x01, 0, 0, 0, 0, 0, 0, 0x1f, 0x42, 0x86, 0x81, 0x01);
    assert.equal((classifySource({ url: 'https://x.test/a.mp4', contentType: 'video/mp4', prefix: webm }) as { container: string }).container, 'webm');
  });

  test('audio is recognised by its bytes: MP3 (ID3), Ogg, FLAC, WAVE, AAC and an M4A brand', () => {
    const id3 = classifySource({ url: 'https://x.test/a', contentType: 'application/octet-stream', prefix: bytes(0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 0x21) });
    assert.equal((id3 as { container: string }).container, 'mp3');
    const cases: [string, number[], string][] = [
      ['ogg', [0x4f, 0x67, 0x67, 0x53, 0, 2, 0, 0, 0, 0, 0, 0], 'ogg'],
      ['flac', [0x66, 0x4c, 0x61, 0x43, 0, 0, 0, 0x22, 0x10, 0, 0x10, 0], 'flac'],
      ['wav', [0x52, 0x49, 0x46, 0x46, 0x24, 0, 0, 0, 0x57, 0x41, 0x56, 0x45], 'wav'],
      ['aac', [0xff, 0xf1, 0x50, 0x80, 0x1c, 0x1f, 0xfc, 0x21, 0x10, 0x05, 0, 0], 'aac'],
      ['m4a', [0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 0x4d, 0x34, 0x41, 0x20], 'm4a'],
    ];
    for (const [name, head, container] of cases) {
      const cls = classifySource({ url: `https://x.test/${name}`, contentType: 'application/octet-stream', prefix: bytes(...head) });
      assert.deepEqual([cls.type, (cls as { mediaType?: string }).mediaType, (cls as { container?: string }).container], ['media', 'audio', container], name);
    }
  });

  test('an HLS playlist is one by its first line, under any label (text/plain, octet-stream, no extension)', () => {
    for (const contentType of ['text/plain', 'application/octet-stream', 'application/x-mpegURL', null]) {
      assert.equal(classifySource({ url: 'https://x.test/stream', contentType, prefix: text('#EXTM3U\n#EXT-X-VERSION:3\n') }).type, 'hls', String(contentType));
    }
    // A BOM and leading blanks do not hide it.
    assert.equal(classifySource({ url: 'https://x.test/s', prefix: new Uint8Array([0xef, 0xbb, 0xbf, ...text('\n  #EXTM3U\n')]) }).type, 'hls');
  });

  test('a DASH manifest is one by its root element, served as text/plain (Bitmovin) or with an XML declaration and comment', () => {
    const mpd = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<!-- generated -->\n<MPD id="x" type="static" xmlns="urn:mpeg:dash:schema:mpd:2011"></MPD>';
    assert.deepEqual(classifySource({ url: 'https://x.test/manifest', contentType: 'text/plain', prefix: text(mpd) }), { type: 'dash', evidence: 'bytes' });
    assert.equal(classifySource({ url: 'https://x.test/a.xml', prefix: text('<MPD xmlns="urn:mpeg:dash:schema:mpd:2011">') }).type, 'dash');
  });

  test('a Smooth Streaming manifest is read as DASH, in UTF-8 or in the UTF-16 its encoder writes', () => {
    const manifest = '<?xml version="1.0" encoding="utf-16"?>\n<!--Created with Expression Encoder-->\n<SmoothStreamingMedia MajorVersion="2" Duration="1209510000">';
    const utf16 = (littleEndian: boolean) => new Uint8Array([...manifest].flatMap((c) => (littleEndian ? [c.charCodeAt(0), 0] : [0, c.charCodeAt(0)])));
    for (const [name, prefix] of [
      ['utf-8', text(manifest)],
      ['utf-16le', utf16(true)],
      ['utf-16le with its mark', new Uint8Array([0xff, 0xfe, ...utf16(true)])],
      ['utf-16be with its mark', new Uint8Array([0xfe, 0xff, ...utf16(false)])],
    ] as const) {
      assert.deepEqual(classifySource({ url: 'https://x.test/play', contentType: 'text/xml', prefix }), { type: 'dash', evidence: 'bytes' }, name);
    }
    assert.equal(classifySource({ url: 'https://x.test/play', contentType: 'application/vnd.ms-sstr+xml' }).type, 'dash');
    assert.equal(classifySource({ url: 'https://x.test/movie.ism/Manifest?t=1' }).type, 'dash');
    // Any other UTF-16 XML stays a document.
    assert.equal(classifySource({ url: 'https://x.test/a.xml', contentType: 'text/xml', prefix: new Uint8Array([0xff, 0xfe, ...[...'<rss version="2.0">'].flatMap((c) => [c.charCodeAt(0), 0])]) }).type, 'page');
  });

  test('without bytes the Content-Type decides, then the extension (query string, fragment and case do not matter)', () => {
    assert.equal(classifySource({ url: 'https://x.test/m', contentType: 'application/dash+xml' }).type, 'dash');
    assert.equal(classifySource({ url: 'https://x.test/m', contentType: 'audio/x-mpegurl' }).type, 'hls');
    assert.equal((classifySource({ url: 'https://x.test/a', contentType: 'audio/ogg; codecs=vorbis' }) as { container: string }).container, 'ogg');
    assert.equal(classifySource({ url: 'https://x.test/live/master.M3U8?fastly_token=abc#t=1' }).type, 'hls');
    assert.equal(classifySource({ url: 'https://x.test/dir/Manifest.MPD?x=1' }).type, 'dash');
    assert.equal((classifySource({ url: 'https://x.test/CLIP.MKV?sig=1&b=2' }) as { container: string }).container, 'mkv');
    assert.equal((classifySource({ url: 'https://x.test/song.FLAC' }) as { container: string }).container, 'flac');
  });

  test('a file name from Content-Disposition names a link whose URL has none', () => {
    const cls = classifySource({ url: 'https://x.test/download?id=7', contentDisposition: 'attachment; filename="holiday.webm"' });
    assert.equal((cls as { container: string }).container, 'webm');
  });

  test('a page is a page: HTML under any label, JSON, and markup', () => {
    assert.deepEqual(classifySource({ url: 'https://x.test/v.mp4', contentType: 'video/mp4', prefix: text('<!DOCTYPE html><html><head>') }), { type: 'page', mimeType: 'text/html' });
    assert.equal(classifySource({ url: 'https://x.test/a', contentType: 'text/html; charset=UTF-8' }).type, 'page');
    assert.deepEqual(classifySource({ url: 'https://x.test/a', prefix: text('{"error":"expired"}') }), { type: 'page', mimeType: 'application/json' });
  });

  test('a plain-text body is never mistaken for a transport stream (0x47 is the letter G)', () => {
    const cls = classifySource({ url: 'https://x.test/a', contentType: 'text/plain', prefix: text('Gone. This link has expired and been removed.') });
    assert.notEqual(cls.type, 'media');
  });

  test('nothing that names media is unknown, not guessed', () => {
    assert.deepEqual(classifySource({ url: 'https://x.test/download', contentType: 'application/octet-stream', prefix: bytes(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12) }), { type: 'unknown' });
    assert.deepEqual(classifySource({ url: 'https://x.test/download' }), { type: 'unknown' });
  });
});
