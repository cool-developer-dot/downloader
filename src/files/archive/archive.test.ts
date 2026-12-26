/** Archives (guide 57), checked against Node's own zlib both ways, and the system's unzip where there is one. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { deflateRawSync, gzipSync, inflateRawSync } from 'node:zlib';

import { safeEntryPath, type ByteSource } from './byte-file.ts';
import { crc32 } from './crc32.ts';
import { deflatePiece } from './deflate.ts';
import { inflateAll, Inflater, joinBytes } from './inflate.ts';
import { extractTarEntry, gunzip, readTar } from './tar-read.ts';
import { utf8Bytes } from './zip-crypto.ts';
import { ArchiveError, extractZipEntry, readZip } from './zip-read.ts';
import { ZipWriter, type ZipLevel } from './zip-write.ts';

const go = async () => undefined;
const random = (size: number) => Uint8Array.from({ length: size }, (_, i) => (i * 73 + 11) & 255);
const of = (data: Uint8Array): ByteSource => ({ size: data.length, read: (at, length) => data.subarray(at, at + length) });
function sink() {
  const parts: Uint8Array[] = [];
  return { write: (part: Uint8Array) => void parts.push(part.slice()), all: () => joinBytes(parts) };
}

/** Text that repeats, noise that doesn't, and a mix larger than one step and one window. */
function samples(): Record<string, Uint8Array> {
  let seed = 7;
  const noise = Uint8Array.from({ length: 200_000 }, () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) >> 16);
  const text = utf8Bytes('VidoraX — ویڈیو ڈاؤن لوڈر. The quick brown fox jumps over the lazy dog.\n'.repeat(9000));
  return { empty: new Uint8Array(0), one: Uint8Array.of(65), noise, text, zeros: new Uint8Array(700_000), mix: joinBytes([text, noise, text]) };
}

async function zipOf(files: Record<string, Uint8Array>, level: ZipLevel, password?: string): Promise<Uint8Array> {
  const out = sink();
  const writer = new ZipWriter(out, { level, password, random });
  for (const [name, data] of Object.entries(files)) await writer.add(name, of(data), Date.UTC(2026, 5, 1, 10, 30), go);
  writer.finish();
  return out.all();
}

async function problemOf(run: () => unknown): Promise<string> {
  try {
    await run();
    return 'none';
  } catch (error) {
    return error instanceof ArchiveError ? error.problem : String(error);
  }
}

describe('inflate', () => {
  for (const [name, data] of Object.entries(samples())) {
    it(`reads what zlib packs: ${name}`, () => {
      for (const level of [0, 1, 6, 9]) assert.deepEqual(inflateAll(deflateRawSync(data, { level }), 10_000_000), data);
    });
  }

  it('takes its input in pieces of any size', () => {
    const data = samples().mix!;
    const packed = deflateRawSync(data);
    let at = 0;
    const inflater = new Inflater(() => packed.subarray(at, (at += 777)));
    const parts: Uint8Array[] = [];
    for (let part = inflater.next(); part; part = inflater.next()) parts.push(part);
    assert.deepEqual(joinBytes(parts), data);
  });

  it('stops on damaged data and at the size limit', () => {
    const packed = deflateRawSync(samples().text!);
    assert.throws(() => inflateAll(packed.subarray(0, 100), 1_000_000));
    assert.throws(() => inflateAll(Uint8Array.of(7, 255, 1), 1000));
    assert.throws(() => inflateAll(packed, 1000));
  });
});

describe('deflate', () => {
  it('packs what zlib reads, in one piece or several, and makes text smaller', () => {
    for (const data of Object.values(samples())) {
      for (const effort of [6, 96]) {
        const pieces: Uint8Array[] = [];
        for (let at = 0; at === 0 || at < data.length; at += 65_000) pieces.push(deflatePiece(data.subarray(at, at + 65_000), at + 65_000 >= data.length, effort));
        assert.deepEqual(new Uint8Array(inflateRawSync(joinBytes(pieces))), data);
      }
    }
    assert.ok(deflatePiece(samples().text!, true, 6).length < samples().text!.length / 10);
  });
});

describe('zip', () => {
  const files = { 'read me.txt': samples().text!, 'folder/ویڈیو.bin': samples().noise!, 'empty.txt': samples().empty! };

  for (const password of [undefined, 'pass ورڈ 1']) {
    for (const level of ['none', 'fast', 'best'] as const) {
      it(`writes and reads back (${level}${password ? ', with a password' : ''})`, async () => {
        const zip = of(await zipOf(files, level, password));
        const entries = readZip(zip);
        assert.deepEqual(entries.map((entry) => entry.path), Object.keys(files));
        for (const entry of entries) {
          assert.equal(entry.encrypted, password != null);
          const out = sink();
          await extractZipEntry(zip, entry, out, go, password);
          assert.deepEqual(out.all(), files[entry.path as keyof typeof files]);
        }
      });
    }
  }

  it('says when the password is missing or wrong', async () => {
    const zip = of(await zipOf(files, 'fast', 'right'));
    const entry = readZip(zip)[0]!;
    assert.equal(await problemOf(() => extractZipEntry(zip, entry, sink(), go)), 'needs-password');
    assert.equal(await problemOf(() => extractZipEntry(zip, entry, sink(), go, 'wrong')), 'wrong-password');
  });

  it('is a file the system unzip accepts, and reads one the system zip made', async (test) => {
    const dir = mkdtempSync(path.join(tmpdir(), 'vx-zip-'));
    try {
      writeFileSync(path.join(dir, 'ours.zip'), await zipOf({ 'a.txt': files['read me.txt'] }, 'best'));
      writeFileSync(path.join(dir, 'locked.zip'), await zipOf({ 'a.txt': files['read me.txt'] }, 'fast', 'secret'));
      writeFileSync(path.join(dir, 'b.txt'), files['read me.txt']);
      try {
        execFileSync('unzip', ['-v'], { stdio: 'ignore' });
        execFileSync('zip', ['-v'], { stdio: 'ignore' });
      } catch {
        test.skip('no zip / unzip here');
        return;
      }
      const options = { cwd: dir, maxBuffer: 10_000_000, stdio: ['ignore', 'pipe', 'ignore'] as ['ignore', 'pipe', 'ignore'] };
      assert.deepEqual(new Uint8Array(execFileSync('unzip', ['-p', 'ours.zip', 'a.txt'], options)), files['read me.txt']);
      assert.deepEqual(new Uint8Array(execFileSync('unzip', ['-p', '-P', 'secret', 'locked.zip', 'a.txt'], options)), files['read me.txt']);
      execFileSync('zip', ['-q', '-P', 'theirs', 'system.zip', 'b.txt'], options);
      const theirs = of(new Uint8Array(readFileSync(path.join(dir, 'system.zip'))));
      const out = sink();
      await extractZipEntry(theirs, readZip(theirs)[0]!, out, go, 'theirs');
      assert.deepEqual(out.all(), files['read me.txt']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('refuses what is not a ZIP, a cut one, and changed data', async () => {
    assert.equal(await problemOf(() => readZip(of(samples().noise!))), 'damaged');
    const zip = await zipOf({ 'a.bin': samples().noise! }, 'none');
    assert.equal(await problemOf(() => readZip(of(zip.subarray(0, zip.length - 30)))), 'damaged');
    zip[2000]! ^= 1;
    assert.equal(await problemOf(() => extractZipEntry(of(zip), readZip(of(zip))[0]!, sink(), go)), 'damaged');
  });

  it('keeps every path inside the folder it is unpacked to', () => {
    assert.equal(safeEntryPath('../../etc/passwd'), 'etc/passwd');
    assert.equal(safeEntryPath('C:\\Windows\\..\\a:b?.txt'), 'Windows/a_b_.txt');
    assert.equal(safeEntryPath('/abs/./x'), 'abs/x');
    assert.equal(safeEntryPath('../'), '');
  });
});

describe('tar and gzip', () => {
  function tarOf(files: Record<string, Uint8Array>): Uint8Array {
    const parts: Uint8Array[] = [];
    for (const [name, data] of Object.entries(files)) {
      const header = new Uint8Array(512);
      const put = (at: number, text: string) => header.set(utf8Bytes(text), at);
      put(0, name);
      put(100, '0000644\0');
      put(124, `${data.length.toString(8).padStart(11, '0')}\0`);
      put(136, '14000000000\0');
      put(156, name.endsWith('/') ? '5' : '0');
      put(257, 'ustar\0');
      header.fill(32, 148, 156);
      put(148, `${header.reduce((sum, value) => sum + value, 0).toString(8).padStart(6, '0')}\0 `);
      parts.push(header, data, new Uint8Array((512 - (data.length % 512)) % 512));
    }
    parts.push(new Uint8Array(1024));
    return joinBytes(parts);
  }

  it('reads a tar, and a tar packed with gzip', async () => {
    const tar = tarOf({ 'docs/': new Uint8Array(0), 'docs/a.txt': samples().text!, '../b.bin': samples().noise! });
    const packed = sink();
    assert.equal(await gunzip(of(new Uint8Array(gzipSync(tar))), packed, go), null);
    assert.deepEqual(packed.all(), tar);
    const source = of(packed.all());
    const entries = readTar(source);
    assert.deepEqual(entries.map((entry) => [entry.path, entry.folder]), [['docs', true], ['docs/a.txt', false], ['b.bin', false]]);
    const out = sink();
    await extractTarEntry(source, entries[1]!, out, go);
    assert.deepEqual(out.all(), samples().text);
  });

  it('refuses a damaged gzip or tar', async () => {
    const gz = new Uint8Array(gzipSync(samples().text!));
    gz[gz.length - 6]! ^= 1;
    assert.equal(await problemOf(() => gunzip(of(gz), sink(), go)), 'damaged');
    assert.equal(await problemOf(() => readTar(of(samples().noise!))), 'damaged');
  });
});

describe('crc32', () => {
  it('is the standard one, also in pieces', () => {
    const data = utf8Bytes('123456789');
    assert.equal(crc32(data), 0xcbf43926);
    assert.equal(crc32(data.subarray(4), crc32(data.subarray(0, 4))), 0xcbf43926);
  });
});
