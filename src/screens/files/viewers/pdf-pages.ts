/** #880 Merge / split PDF: asks which files or pages, and makes the new PDF beside the first one. */
import { JobStopped } from '@/files/ops/jobs';
import { makePdf, pageCountOf, PdfError, pdfNameOf } from '@/files/pdf/pdf-tools';
import { pagesOf } from '@/files/pdf/pdf-write';
import { fileLabel } from '@/files/ui/file-fields';
import type { FileEntry } from '@/files/ui/files-index';
import { translate } from '@/localization';

import { announce, stoppedByReadOnly } from '../announce';
import { askChoice, askText, pickFile, pickFiles } from '../ask';
import { listAllFiles } from '../hooks/use-files-data';

export const isPdf = (file: FileEntry) => /\.pdf$/i.test(file.fileName) || file.mimeType === 'application/pdf';

export async function mergeOrSplitPdf(): Promise<void> {
  if (stoppedByReadOnly()) return;
  const mode = await askChoice({
    title: translate('guide.f880'),
    options: [
      { value: 'merge', label: translate('filesGuide.pdfMerge') },
      { value: 'split', label: translate('filesGuide.pdfSplit') },
    ],
  });
  if (!mode) return;
  const empty = translate('filesGuide.pdfNone');
  // The new file holds the pages as pictures: said before anything is made.
  const note = translate('filesGuide.pdfPictures');
  try {
    if (mode === 'merge') {
      const files = await pickFiles({ title: translate('filesGuide.pdfMergePick'), filter: isPdf, empty });
      if (!files || files.length < 2) {
        if (files) announce(translate('filesGuide.pdfTwo'));
        return;
      }
      const name = await askText({ title: translate('guide.f880'), label: translate('filesGuide.nameField'), value: pdfNameOf(files[0]!, translate('filesGuide.pdfMerged')), note, confirm: translate('common.create') });
      if (name) await make(name, files[0]!, files.map((file) => ({ file, pages: null })));
      return;
    }
    const file = await pickFile({ title: translate('filesGuide.pdfSplitPick'), filter: isPdf, empty });
    if (!file) return;
    const total = await pageCountOf(file);
    const typed = await askText({ title: fileLabel(file), label: translate('filesGuide.pdfPages', { total }), note });
    if (!typed) return;
    const pages = pagesOf(typed, total);
    if (!pages) {
      announce(translate('filesGuide.pdfPagesBad', { total }));
      return;
    }
    await make(pdfNameOf(file, typed.replace(/\s+/g, '')), file, [{ file, pages }]);
  } catch (error) {
    if (error instanceof JobStopped) return;
    announce(translate(error instanceof PdfError && error.problem === 'protected' ? 'browserCapture.pdfProtected' : 'browserCapture.pdfFailed'));
  }
}

async function make(name: string, beside: FileEntry, parts: Parameters<typeof makePdf>[3]): Promise<void> {
  const taken = (await listAllFiles()).filter((file) => file.folderId === beside.folderId).map(fileLabel);
  const made = await makePdf(/\.pdf$/i.test(name) ? name : `${name}.pdf`, beside.folderId, taken, parts);
  announce(translate('filesGuide.archiveMade', { name: made.name }));
}
