/** What a photo says about itself (#828): the camera, when and how it was taken, where. JPEG, PNG and WebP. Pure. */
import type { ByteSource } from '../archive/byte-file';
import { textOf } from '../archive/zip-crypto';

export type ExifInfo = {
  camera?: string;
  lens?: string;
  software?: string;
  takenAt?: string;
  exposure?: string;
  aperture?: string;
  iso?: string;
  focalLength?: string;
  flash?: boolean;
  width?: number;
  height?: number;
  orientation?: number;
  latitude?: number;
  longitude?: number;
};

const SIZES = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8];

type Value = string | number | number[];

function readTiff(tiff: Uint8Array): ExifInfo {
  const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength);
  const little = tiff[0] === 0x49;
  if (tiff.length < 8 || view.getUint16(2, little) !== 42) return {};

  const readTable = (at: number): Map<number, Value> => {
    const values = new Map<number, Value>();
    if (at <= 0 || at + 2 > tiff.length) return values;
    const count = view.getUint16(at, little);
    for (let i = 0; i < count && at + 14 + i * 12 <= tiff.length; i += 1) {
      const entry = at + 2 + i * 12;
      const type = view.getUint16(entry + 2, little);
      const amount = view.getUint32(entry + 4, little);
      const size = (SIZES[type] ?? 0) * amount;
      if (size === 0 || size > 65536) continue;
      const data = size <= 4 ? entry + 8 : view.getUint32(entry + 8, little);
      if (data + size > tiff.length) continue;
      if (type === 2) {
        values.set(view.getUint16(entry, little), textOf(tiff.subarray(data, data + size)).replace(/\0[\s\S]*$/, '').trim());
        continue;
      }
      const numbers = Array.from({ length: Math.min(amount, 16) }, (_, n) => {
        const p = data + n * SIZES[type]!;
        if (type === 3) return view.getUint16(p, little);
        if (type === 4) return view.getUint32(p, little);
        if (type === 9) return view.getInt32(p, little);
        if (type === 5) return view.getUint32(p, little) / (view.getUint32(p + 4, little) || 1);
        if (type === 10) return view.getInt32(p, little) / (view.getInt32(p + 4, little) || 1);
        return view.getUint8(p);
      });
      values.set(view.getUint16(entry, little), numbers.length === 1 ? numbers[0]! : numbers);
    }
    return values;
  };

  const main = readTable(view.getUint32(4, little));
  const pointer = (tag: number) => (typeof main.get(tag) === 'number' ? readTable(main.get(tag) as number) : new Map<number, Value>());
  const photo = pointer(0x8769);
  const place = pointer(0x8825);
  const text = (table: Map<number, Value>, tag: number) => (typeof table.get(tag) === 'string' ? (table.get(tag) as string) || undefined : undefined);
  const number = (table: Map<number, Value>, tag: number) => {
    const value = table.get(tag);
    const first = Array.isArray(value) ? value[0] : value;
    return typeof first === 'number' && Number.isFinite(first) ? first : undefined;
  };
  const degrees = (tag: number, ref: number, negative: string) => {
    const value = place.get(tag);
    if (!Array.isArray(value) || value.length < 3) return undefined;
    const total = value[0]! + value[1]! / 60 + value[2]! / 3600;
    return Number.isFinite(total) && Math.abs(total) <= 180 ? (text(place, ref) === negative ? -total : total) : undefined;
  };

  const make = text(main, 0x010f);
  const model = text(main, 0x0110);
  const time = number(photo, 0x829a);
  const stop = number(photo, 0x829d);
  const focal = number(photo, 0x920a);
  const flash = number(photo, 0x9209);
  const iso = number(photo, 0x8827);
  return {
    camera: model && make && !model.toLowerCase().startsWith(make.toLowerCase()) ? `${make} ${model}` : (model ?? make),
    lens: text(photo, 0xa434),
    software: text(main, 0x0131),
    // "2026:05:01 10:20:30" as written by the camera, without a time zone.
    takenAt: (text(photo, 0x9003) ?? text(main, 0x0132))?.replace(/^(\d{4}):(\d{2}):(\d{2})/, '$1-$2-$3'),
    exposure: time ? (time < 1 ? `1/${Math.round(1 / time)} s` : `${Number(time.toFixed(1))} s`) : undefined,
    aperture: stop ? `f/${Number(stop.toFixed(1))}` : undefined,
    iso: iso ? `ISO ${iso}` : undefined,
    focalLength: focal ? `${Number(focal.toFixed(1))} mm` : undefined,
    flash: flash == null ? undefined : (flash & 1) === 1,
    width: number(photo, 0xa002),
    height: number(photo, 0xa003),
    orientation: number(main, 0x0112),
    latitude: degrees(2, 1, 'S'),
    longitude: degrees(4, 3, 'W'),
  };
}

const known = (info: ExifInfo): ExifInfo => Object.fromEntries(Object.entries(info).filter(([, value]) => value !== undefined)) as ExifInfo;

/** Empty when the picture carries nothing. */
export function readExif(source: ByteSource): ExifInfo {
  const head = source.read(0, Math.min(source.size, 32));
  const ascii = (bytes: Uint8Array, at: number, length: number) => String.fromCharCode(...bytes.subarray(at, at + length));
  if (head.length < 16) return {};
  if (head[0] === 0xff && head[1] === 0xd8) return readJpeg(source);
  if (ascii(head, 1, 3) === 'PNG') {
    const view = new DataView(head.buffer, head.byteOffset, head.byteLength);
    const info: ExifInfo = { width: view.getUint32(16), height: view.getUint32(20) };
    for (let at = 8, n = 0; at + 8 <= source.size && n < 200; n += 1) {
      const chunk = source.read(at, 8);
      const size = new DataView(chunk.buffer, chunk.byteOffset, chunk.byteLength).getUint32(0);
      if (ascii(chunk, 4, 4) === 'eXIf' && size < 1_000_000) return known({ ...info, ...known(readTiff(source.read(at + 8, size).slice())) });
      if (ascii(chunk, 4, 4) === 'IEND') break;
      at += 12 + size;
    }
    return info;
  }
  if (ascii(head, 0, 4) === 'RIFF' && ascii(head, 8, 4) === 'WEBP') {
    for (let at = 12, n = 0; at + 8 <= source.size && n < 200; n += 1) {
      const chunk = source.read(at, 8);
      const size = new DataView(chunk.buffer, chunk.byteOffset, chunk.byteLength).getUint32(4, true);
      if (ascii(chunk, 0, 4) === 'EXIF' && size < 1_000_000) {
        const data = source.read(at + 8, size).slice();
        return known(readTiff(ascii(data, 0, 4) === 'Exif' ? data.slice(6) : data));
      }
      at += 8 + size + (size & 1);
    }
  }
  return {};
}

function readJpeg(source: ByteSource): ExifInfo {
  let info: ExifInfo = {};
  for (let at = 2, n = 0; at + 4 <= source.size && n < 200; n += 1) {
    const mark = source.read(at, 4);
    if (mark[0] !== 0xff) break;
    const kind = mark[1]!;
    const size = (mark[2]! << 8) | mark[3]!;
    if (kind === 0xda || size < 2) break;
    if (kind === 0xe1 && size < 65536) {
      const data = source.read(at + 4, size - 2).slice();
      if (String.fromCharCode(...data.subarray(0, 4)) === 'Exif') info = { ...info, ...known(readTiff(data.slice(6))) };
    }
    // The frame itself knows the size when the camera didn't write it.
    if (kind >= 0xc0 && kind <= 0xcf && kind !== 0xc4 && kind !== 0xc8 && kind !== 0xcc) {
      const frame = source.read(at + 4, 5);
      info = { height: (frame[1]! << 8) | frame[2]!, width: (frame[3]! << 8) | frame[4]!, ...info };
      break;
    }
    at += 2 + size;
  }
  return known(info);
}
