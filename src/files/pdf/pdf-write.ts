/** Builds a PDF whose pages are JPEG pictures (merge, split, pictures to PDF). Pure; written piece by piece. */
import type { ByteSink } from '../archive/byte-file';

export type JpegPage = { jpeg: Uint8Array; pixelWidth: number; pixelHeight: number; width: number; height: number };

const ascii = (text: string) => Uint8Array.from(text, (letter) => letter.charCodeAt(0) & 0xff);
const size = (value: number) => String(Math.max(1, Math.round(value * 100) / 100));

export class PdfWriter {
  private readonly sink: ByteSink;
  private readonly offsets: number[] = [];
  private at = 0;
  private pages = 0;

  constructor(sink: ByteSink) {
    this.sink = sink;
    this.put(ascii('%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n'));
  }

  private put(bytes: Uint8Array): void {
    this.sink.write(bytes);
    this.at += bytes.length;
  }

  private object(id: number, ...parts: (string | Uint8Array)[]): void {
    this.offsets[id] = this.at;
    this.put(ascii(`${id} 0 obj\n`));
    for (const part of parts) this.put(typeof part === 'string' ? ascii(part) : part);
    this.put(ascii('\nendobj\n'));
  }

  /** `width` and `height` are the page's size in points; the picture fills it. */
  page({ jpeg, pixelWidth, pixelHeight, width, height }: JpegPage): void {
    // Objects 1 and 2 are the catalog and the page tree; every page then has three of its own.
    const id = 3 + this.pages * 3;
    this.pages += 1;
    const draw = `q ${size(width)} 0 0 ${size(height)} 0 0 cm /P Do Q`;
    this.object(id, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${size(width)} ${size(height)}] /Resources << /XObject << /P ${id + 2} 0 R >> >> /Contents ${id + 1} 0 R >>`);
    this.object(id + 1, `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`);
    this.object(
      id + 2,
      `<< /Type /XObject /Subtype /Image /Width ${pixelWidth} /Height ${pixelHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`,
      jpeg,
      '\nendstream',
    );
  }

  finish(): number {
    if (this.pages === 0) throw new Error('no pages');
    this.object(1, '<< /Type /Catalog /Pages 2 0 R >>');
    this.object(2, `<< /Type /Pages /Count ${this.pages} /Kids [${Array.from({ length: this.pages }, (_, index) => `${3 + index * 3} 0 R`).join(' ')}] >>`);
    const start = this.at;
    const count = this.offsets.length;
    let table = `xref\n0 ${count}\n0000000000 65535 f \n`;
    for (let id = 1; id < count; id += 1) table += `${String(this.offsets[id]).padStart(10, '0')} 00000 n \n`;
    this.put(ascii(`${table}trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`));
    return this.pages;
  }
}

/** "1-3, 5" → [0, 1, 2, 4]; null for anything that isn't a list of pages of a document with `total` pages. */
export function pagesOf(text: string, total: number): number[] | null {
  const pages: number[] = [];
  for (const part of text.split(',')) {
    const match = /^\s*(\d+)\s*(?:[-–]\s*(\d+)\s*)?$/.exec(part);
    if (!match) return null;
    const from = Number(match[1]);
    const to = Number(match[2] ?? match[1]);
    if (from < 1 || to < from || to > total) return null;
    for (let page = from; page <= to; page += 1) if (!pages.includes(page - 1)) pages.push(page - 1);
  }
  return pages.length > 0 ? pages : null;
}
