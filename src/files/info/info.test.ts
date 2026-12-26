/** Photo info, APK info and EPUB books (guide 56, 57, 60), on files built here byte by byte. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { ByteSource } from '../archive/byte-file.ts';
import { joinBytes } from '../archive/inflate.ts';
import { utf8Bytes } from '../archive/zip-crypto.ts';
import { ZipWriter } from '../archive/zip-write.ts';
import { readApk } from './apk-info.ts';
import { readChapter, readEpub, resolveInBook } from './epub.ts';
import { readExif } from './exif.ts';

const of = (data: Uint8Array): ByteSource => ({ size: data.length, read: (at, length) => data.subarray(at, at + length) });

async function zip(files: Record<string, Uint8Array | string>): Promise<ByteSource> {
  const parts: Uint8Array[] = [];
  const writer = new ZipWriter({ write: (part) => void parts.push(part.slice()) }, { level: 'fast', random: (size) => new Uint8Array(size) });
  for (const [name, data] of Object.entries(files)) await writer.add(name, of(typeof data === 'string' ? utf8Bytes(data) : data), 0, async () => undefined);
  writer.finish();
  return of(joinBytes(parts));
}

const le = (value: number, width: 2 | 4) => Uint8Array.from({ length: width }, (_, i) => Math.floor(value / 256 ** i) & 255);

describe('EXIF', () => {
  /** A little-endian TIFF with the given tables; text, short, long and rational values. */
  function tiff(): Uint8Array {
    const out = new Uint8Array(400);
    let free = 200;
    const put = (at: number, data: Uint8Array) => out.set(data, at);
    const table = (at: number, entries: [tag: number, type: number, value: string | number | [number, number][]][]) => {
      put(at, le(entries.length, 2));
      entries.forEach(([tag, type, value], i) => {
        const p = at + 2 + i * 12;
        put(p, le(tag, 2));
        put(p + 2, le(type, 2));
        if (typeof value === 'number') {
          put(p + 4, le(1, 4));
          put(p + 8, le(value, 4));
          return;
        }
        const data = typeof value === 'string' ? utf8Bytes(`${value}\0`) : joinBytes(value.flatMap(([a, b]) => [le(a, 4), le(b, 4)]));
        put(p + 4, le(typeof value === 'string' ? data.length : value.length, 4));
        if (data.length <= 4) put(p + 8, data);
        else {
          put(p + 8, le(free, 4));
          put(free, data);
          free += data.length;
        }
      });
    };
    put(0, Uint8Array.of(0x49, 0x49, 42, 0, 8, 0, 0, 0));
    table(8, [[0x010f, 2, 'samsung'], [0x0110, 2, 'SM-A175F'], [0x0112, 3, 6], [0x8769, 4, 90], [0x8825, 4, 140]]);
    table(90, [[0x829a, 5, [[1, 125]]], [0x829d, 5, [[18, 10]]], [0x8827, 3, 400], [0x9003, 2, '2026:05:01 10:20:30']]);
    table(140, [[1, 2, 'S'], [2, 5, [[33, 1], [30, 1], [0, 1]]], [3, 2, 'E'], [4, 5, [[73, 1], [0, 1], [36, 1]]]]);
    return out;
  }
  const jpeg = (data: Uint8Array) => {
    const body = joinBytes([utf8Bytes('Exif\0\0'), data]);
    const size = body.length + 2;
    return joinBytes([Uint8Array.of(0xff, 0xd8, 0xff, 0xe1, size >> 8, size & 255), body, Uint8Array.of(0xff, 0xc0, 0, 17, 8, 2, 0, 3, 0, 3, 0, 0, 0)]);
  };

  it('reads the camera, the shot, the place and the size', () => {
    const info = readExif(of(jpeg(tiff())));
    assert.equal(info.camera, 'samsung SM-A175F');
    assert.equal(info.takenAt, '2026-05-01 10:20:30');
    assert.equal(info.exposure, '1/125 s');
    assert.equal(info.aperture, 'f/1.8');
    assert.equal(info.iso, 'ISO 400');
    assert.equal(info.orientation, 6);
    assert.deepEqual([info.width, info.height], [768, 512]);
    assert.equal(info.latitude, -33.5);
    assert.ok(Math.abs(info.longitude! - 73.01) < 1e-9);
  });

  it('gives nothing, never an error, for a picture without it or a cut one', () => {
    assert.deepEqual(readExif(of(Uint8Array.of(0xff, 0xd8, 0xff, 0xd9))), {});
    const whole = jpeg(tiff());
    for (let length = 0; length < whole.length; length += 7) readExif(of(whole.slice(0, length)));
    assert.deepEqual(readExif(of(utf8Bytes('just some text, no picture at all'))), {});
  });
});

describe('APK info', () => {
  /** A binary manifest: string pool, resource ids, start tags. */
  function manifest(): Uint8Array {
    const names = ['versionCode', 'versionName', 'minSdkVersion', 'targetSdkVersion', 'name'];
    const ids = [0x0101021b, 0x0101021c, 0x0101020c, 0x01010270, 0x01010003];
    const strings = [...names, 'manifest', 'package', 'com.example.app', '2.5', 'uses-sdk', 'uses-permission', 'android.permission.CAMERA'];
    const index = (text: string) => strings.indexOf(text);
    const chunk = (type: number, head: number, body: Uint8Array) => joinBytes([le(type, 2), le(head, 2), le(body.length + 8, 4), body]);
    const data = strings.map((text) => joinBytes([le(text.length, 2), ...[...text].map((c) => le(c.charCodeAt(0), 2)), le(0, 2)]));
    let offset = 0;
    const offsets = data.map((bytes) => {
      const at = offset;
      offset += bytes.length;
      return le(at, 4);
    });
    const padding = new Uint8Array((4 - (offset % 4)) % 4);
    const pool = chunk(1, 28, joinBytes([le(strings.length, 4), le(0, 4), le(0, 4), le(28 + strings.length * 4, 4), le(0, 4), ...offsets, ...data, padding]));
    const attribute = (name: string, value: string | number) =>
      typeof value === 'string'
        ? joinBytes([le(0xffffffff, 4), le(index(name), 4), le(index(value), 4), le(8, 2), Uint8Array.of(0, 3), le(index(value), 4)])
        : joinBytes([le(0xffffffff, 4), le(index(name), 4), le(0xffffffff, 4), le(8, 2), Uint8Array.of(0, 16), le(value, 4)]);
    const tag = (name: string, attributes: [string, string | number][]) =>
      chunk(0x102, 16, joinBytes([le(1, 4), le(0xffffffff, 4), le(0xffffffff, 4), le(index(name), 4), le(20, 2), le(20, 2), le(attributes.length, 2), le(0, 2), le(0, 4), ...attributes.map(([a, b]) => attribute(a, b))]));
    return chunk(
      3,
      8,
      joinBytes([
        pool,
        chunk(0x180, 8, joinBytes(ids.map((id) => le(id, 4)))),
        tag('manifest', [['versionCode', 25], ['versionName', '2.5'], ['package', 'com.example.app']]),
        tag('uses-sdk', [['minSdkVersion', 24], ['targetSdkVersion', 35]]),
        tag('uses-permission', [['name', 'android.permission.CAMERA']]),
        tag('uses-permission', [['name', 'android.permission.CAMERA']]),
      ]),
    );
  }

  it('reads the package, versions, permissions and icon', async () => {
    const info = await readApk(await zip({ 'AndroidManifest.xml': manifest(), 'res/mipmap-mdpi-v4/ic_launcher.png': 'small', 'res/mipmap-xxhdpi-v4/ic_launcher.png': 'larger one', 'res/mipmap-xxxhdpi/ic_launcher_foreground.png': 'no' }));
    assert.equal(info.packageName, 'com.example.app');
    assert.equal(info.versionName, '2.5');
    assert.deepEqual([info.versionCode, info.minSdk, info.targetSdk], [25, 24, 35]);
    assert.deepEqual(info.permissions, ['android.permission.CAMERA']);
    assert.equal(info.icon?.path, 'res/mipmap-xxhdpi-v4/ic_launcher.png');
  });

  it('refuses a ZIP that is no app', async () => {
    await assert.rejects(async () => readApk(await zip({ 'a.txt': 'x' })));
  });
});

describe('EPUB', () => {
  const book = () =>
    zip({
      'META-INF/container.xml': '<container><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="x"/></rootfiles></container>',
      'OEBPS/content.opf':
        '<package><metadata><dc:title>Tom &amp; Co</dc:title><dc:creator id="a">A. Writer</dc:creator></metadata><manifest><item id="nav" href="nav.xhtml" properties="nav"/><item id="c1" href="text/one.xhtml"/><item id="c2" href="text/two%20b.xhtml"/><item id="gone" href="none.xhtml"/></manifest><spine><itemref idref="c1"/><itemref idref="c2"/><itemref idref="gone"/></spine></package>',
      'OEBPS/nav.xhtml': '<nav><ol><li><a href="text/one.xhtml">First</a></li><li><a href="text/two%20b.xhtml#x">Sec<b>ond</b></a></li></ol></nav>',
      'OEBPS/text/one.xhtml': '<html><head><script>bad()</script></head><body onload="bad()"><h1 onclick=\'bad()\'>Hi</h1><img src="../img/p.png"/><a href="https://x.example/">out</a><script src="x.js"></script></body></html>',
      'OEBPS/text/two b.xhtml': '<body>Two</body>',
      'OEBPS/img/p.png': 'PIC',
    });

  it('finds the title, the writer and the chapters in order', async () => {
    const { title, author, chapters } = await readEpub(await book());
    assert.equal(title, 'Tom & Co');
    assert.equal(author, 'A. Writer');
    assert.deepEqual(chapters, [
      { path: 'OEBPS/text/one.xhtml', title: 'First' },
      { path: 'OEBPS/text/two b.xhtml', title: 'Second' },
    ]);
  });

  it('gives a chapter with its pictures and without scripts or outside links', async () => {
    const source = await book();
    const html = await readChapter(source, await readEpub(source), 'OEBPS/text/one.xhtml', (bytes) => Buffer.from(bytes).toString('base64'));
    assert.match(html, /src="data:image\/png;base64,UElD"/);
    assert.doesNotMatch(html, /bad\(|script|x\.example/);
    assert.match(html, /<h1>Hi<\/h1>/);
  });

  it('keeps every link inside the book', () => {
    assert.equal(resolveInBook('a/b/c.xhtml', '../../../../x.png'), 'x.png');
    assert.equal(resolveInBook('a/c.xhtml', 'd/e.png#f'), 'a/d/e.png');
  });
});
