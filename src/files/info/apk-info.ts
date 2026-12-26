/** #830 APK info: what an app file says about itself (its binary AndroidManifest.xml). Pure. */
import { u16, u32, type ByteSource } from '../archive/byte-file';
import { joinBytes } from '../archive/inflate';
import { ArchiveError, extractZipEntry, readZip, type ZipEntry } from '../archive/zip-read';

export type ApkInfo = {
  packageName: string;
  versionName: string | null;
  versionCode: number | null;
  minSdk: number | null;
  targetSdk: number | null;
  permissions: string[];
  /** The largest launcher picture, when it is a plain image. */
  icon: ZipEntry | null;
};

/** Android's version name of an API level, for the levels still met. */
const ANDROID: Record<number, string> = {
  19: '4.4', 21: '5.0', 22: '5.1', 23: '6.0', 24: '7.0', 25: '7.1', 26: '8.0', 27: '8.1', 28: '9', 29: '10', 30: '11', 31: '12', 32: '12L', 33: '13', 34: '14', 35: '15', 36: '16',
};
export const androidVersionOf = (api: number | null): string | null => (api == null ? null : (ANDROID[api] ?? null));

type Attribute = { name: string; resource: number; text: string | null; data: number };
type Element = { name: string; attributes: Attribute[] };

function readStrings(data: Uint8Array, at: number): string[] {
  const count = u32(data, at + 8);
  const utf8 = (u32(data, at + 16) & 256) !== 0;
  const start = at + u32(data, at + 20);
  if (count > 100_000) throw new ArchiveError('damaged');
  return Array.from({ length: count }, (_, i) => {
    let p = start + u32(data, at + 28 + i * 4);
    if (utf8) {
      p += data[p]! & 0x80 ? 2 : 1;
      const length = data[p]! & 0x80 ? ((data[p]! & 0x7f) << 8) | data[p + 1]! : data[p]!;
      p += data[p]! & 0x80 ? 2 : 1;
      const raw = String.fromCharCode(...data.subarray(p, p + length));
      try {
        return decodeURIComponent(escape(raw));
      } catch {
        return raw;
      }
    }
    let length = u16(data, p);
    p += 2;
    if (length & 0x8000) {
      length = ((length & 0x7fff) << 16) | u16(data, p);
      p += 2;
    }
    let text = '';
    for (let n = 0; n < Math.min(length, 4096); n += 1) text += String.fromCharCode(u16(data, p + n * 2));
    return text;
  });
}

/** The elements of a binary XML file, in order. */
export function readBinaryXml(data: Uint8Array): Element[] {
  if (data.length < 8 || u16(data, 0) !== 3) throw new ArchiveError('damaged');
  let strings: string[] = [];
  let resources: number[] = [];
  const elements: Element[] = [];
  for (let at = u16(data, 2); at + 8 <= data.length; ) {
    const type = u16(data, at);
    const size = u32(data, at + 4);
    if (size < 8 || at + size > data.length) break;
    if (type === 1) strings = readStrings(data, at);
    else if (type === 0x180) resources = Array.from({ length: (size - 8) / 4 }, (_, i) => u32(data, at + 8 + i * 4));
    else if (type === 0x102) {
      const body = at + u16(data, at + 2);
      const first = body + u16(data, body + 8);
      const each = u16(data, body + 10);
      const count = u16(data, body + 12);
      elements.push({
        name: strings[u32(data, body + 4)] ?? '',
        attributes: Array.from({ length: count }, (_, i) => {
          const p = first + i * each;
          const name = u32(data, p + 4);
          const raw = u32(data, p + 8);
          const value = u32(data, p + 16);
          return {
            name: strings[name] ?? '',
            resource: resources[name] ?? 0,
            text: raw !== 0xffffffff ? (strings[raw] ?? null) : data[p + 15] === 3 ? (strings[value] ?? null) : null,
            data: value,
          };
        }),
      });
    }
    at += size;
  }
  return elements;
}

const NAME = 0x01010003;
const VERSION_CODE = 0x0101021b;
const VERSION_NAME = 0x0101021c;
const MIN_SDK = 0x0101020c;
const TARGET_SDK = 0x01010270;

export async function readSmallEntry(source: ByteSource, entry: ZipEntry, maxBytes: number): Promise<Uint8Array> {
  if (entry.size > maxBytes) throw new ArchiveError('too-large');
  const parts: Uint8Array[] = [];
  await extractZipEntry(source, entry, { write: (part) => void parts.push(part.slice()) }, async () => undefined);
  return joinBytes(parts);
}

const DENSITY: Record<string, number> = { ldpi: 1, mdpi: 2, tvdpi: 2, hdpi: 3, xhdpi: 4, xxhdpi: 5, xxxhdpi: 6 };

function iconOf(entries: readonly ZipEntry[]): ZipEntry | null {
  const icons = entries.filter((entry) => /^res\/(?:mipmap|drawable)[^/]*\/[^/]*(?:ic_launcher|app_icon|icon)[^/]*\.(?:png|webp|jpe?g)$/i.test(entry.path) && !/background|foreground|monochrome|notif/i.test(entry.path));
  const score = (entry: ZipEntry) => {
    const density = /-(x*hdpi|[lm]dpi|tvdpi)/.exec(entry.path)?.[1] ?? '';
    return (DENSITY[density] ?? 0) + (/ic_launcher\.\w+$/.test(entry.path) ? 10 : 0);
  };
  return icons.sort((a, b) => score(b) - score(a) || b.size - a.size)[0] ?? null;
}

export async function readApk(source: ByteSource): Promise<ApkInfo> {
  const entries = readZip(source);
  const manifest = entries.find((entry) => entry.path === 'AndroidManifest.xml');
  if (!manifest) throw new ArchiveError('unsupported');
  const elements = readBinaryXml(await readSmallEntry(source, manifest, 8 * 1024 * 1024));
  const find = (element: Element | undefined, resource: number, name: string) => element?.attributes.find((attribute) => attribute.resource === resource || (attribute.resource === 0 && attribute.name === name));
  const root = elements.find((element) => element.name === 'manifest');
  const packageName = root?.attributes.find((attribute) => attribute.name === 'package')?.text;
  if (!packageName) throw new ArchiveError('damaged');
  const sdk = elements.find((element) => element.name === 'uses-sdk');
  const permissions = elements
    .filter((element) => element.name.startsWith('uses-permission'))
    .map((element) => find(element, NAME, 'name')?.text)
    .filter((name): name is string => Boolean(name));
  return {
    packageName,
    versionName: find(root, VERSION_NAME, 'versionName')?.text ?? null,
    versionCode: find(root, VERSION_CODE, 'versionCode')?.data ?? null,
    minSdk: find(sdk, MIN_SDK, 'minSdkVersion')?.data ?? null,
    targetSdk: find(sdk, TARGET_SDK, 'targetSdkVersion')?.data ?? null,
    permissions: [...new Set(permissions)],
    icon: iconOf(entries),
  };
}
