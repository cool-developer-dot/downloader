/**
 * #880 Merge / split PDF. Android can draw a PDF's pages but not cut a PDF, so the new file holds the pages as sharp
 * pictures: they look the same, their text can no longer be selected (the screen says so).
 */
import { Directory, File, Paths } from 'expo-file-system';
import { getVidoraWeb, isVidoraWebAvailable } from '@modules/vidorax-web';

import { createLocalFile, type LocalFile } from '@/files/local/local-files';
import { fileOnPhone, fromBase64, writingFile } from '@/files/ops/bytes';
import { logOperation } from '@/files/ops/history';
import { addJob } from '@/files/ops/jobs';
import { fileLabel } from '@/files/ui/file-fields';
import type { FileEntry } from '@/files/ui/files-index';
import { editPicture } from '@/screens/files/viewers/canvas';

import { PdfWriter } from './pdf-write';

const PAGE_PIXELS = 1600;
const WHOLE = { x: 0, y: 0, width: 1, height: 1 };

export type PdfProblem = 'protected' | 'failed' | 'unavailable';
export class PdfError extends Error {
  readonly problem: PdfProblem;
  constructor(problem: PdfProblem) {
    super(problem);
    this.problem = problem;
  }
}

/** A copy where Android's PDF reader looks for it (`cache/pdf`). */
export async function pdfInCache(file: FileEntry): Promise<string> {
  const folder = new Directory(Paths.cache, 'pdf');
  folder.create({ idempotent: true, intermediates: true });
  const copy = new File(folder, `files-${file.id.replace(/[^A-Za-z0-9_-]/g, '_')}-${Date.now().toString(36)}.pdf`);
  await (await fileOnPhone(file)).copy(copy);
  return decodeURIComponent(copy.uri.replace(/^file:\/\//, ''));
}

async function withPdf<T>(file: FileEntry, work: (pages: [number, number][], draw: (index: number) => Promise<string>) => Promise<T>): Promise<T> {
  const web = isVidoraWebAvailable() ? getVidoraWeb() : null;
  if (!web?.openPdf || !web.renderPdfPage) throw new PdfError('unavailable');
  const path = await pdfInCache(file);
  try {
    const { status, id, pages } = await web.openPdf(path);
    if (status !== 'ok' || id == null || !pages) throw new PdfError(status === 'protected' ? 'protected' : 'failed');
    try {
      return await work(pages, async (index) => {
        const picture = await web.renderPdfPage!(id, index, PAGE_PIXELS);
        if (!picture) throw new PdfError('failed');
        return new File(picture).base64();
      });
    } finally {
      web.closePdf?.(id);
    }
  } finally {
    web.deletePdf?.(path);
  }
}

export const pageCountOf = (file: FileEntry) => withPdf(file, async (pages) => pages.length);

/** One new PDF from pages of others, in this order. `pages` null: all of them. */
export async function makePdf(name: string, folderId: string | null, taken: readonly string[], parts: readonly { file: FileEntry; pages: readonly number[] | null }[]): Promise<LocalFile> {
  let total = 0;
  for (const { file, pages } of parts) total += pages?.length ?? (await pageCountOf(file));
  const made = await addJob(parts.length > 1 ? 'join' : 'split', name, total, (step) =>
    createLocalFile({
      name,
      folderId,
      taken,
      write: (target) =>
        writingFile(target, async (sink) => {
          const pdf = new PdfWriter(sink);
          let done = 0;
          for (const { file, pages } of parts) {
            await withPdf(file, async (sizes, draw) => {
              for (const index of pages ?? sizes.keys()) {
                const [width, height] = sizes[index]!;
                const picture = await editPicture(await draw(index), 'image/png', { turns: 0, crop: WHOLE, width: null, format: 'image/jpeg' });
                pdf.page({ jpeg: fromBase64(picture.base64), pixelWidth: picture.width, pixelHeight: picture.height, width, height });
                await step((done += 1));
              }
            });
          }
          pdf.finish();
        }),
    }),
  );
  logOperation(parts.length > 1 ? 'join' : 'split', made.name, parts.length > 1 ? parts.length : total);
  return made;
}

export const pdfNameOf = (file: FileEntry, ending: string) => `${fileLabel(file).replace(/\.pdf$/i, '')} ${ending}.pdf`;
