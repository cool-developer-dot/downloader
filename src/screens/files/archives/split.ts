/** #844 / #965: cuts a file into parts of a size that fits (a message, a disc, a memory card); #966 puts them together. */
import { joinFiles, partsOf, splitFile } from '@/files/ops/file-ops';
import { JobStopped } from '@/files/ops/jobs';
import { fileBytes, fileLabel } from '@/files/ui/file-fields';
import type { FileEntry } from '@/files/ui/files-index';
import { translate } from '@/localization';

import { announce, stoppedByReadOnly } from '../announce';
import { askChoice, askText, pickFile } from '../ask';
import { listAllFiles } from '../hooks/use-files-data';

const MB = 1024 * 1024;
const PART_SIZES = [10, 25, 100, 700, 2000, 4000] as const;
const MAX_PARTS = 999;

const said = (error: unknown) => {
  if (!(error instanceof JobStopped)) announce(translate('filesGuide.splitFailed'));
};

export async function splitInParts(title: string, filter: (file: FileEntry) => boolean): Promise<void> {
  if (stoppedByReadOnly()) return;
  const file = await pickFile({ title, filter: (other) => fileBytes(other) > MB && filter(other), empty: translate('filesGuide.splitNone') });
  if (!file) return;
  const total = fileBytes(file);
  const fits = PART_SIZES.filter((size) => size * MB < total && total / (size * MB) <= MAX_PARTS);
  const picked = await askChoice({
    title: translate('filesGuide.splitInto'),
    options: [...fits.map((size) => ({ value: String(size), label: `${size} MB · ${Math.ceil(total / (size * MB))}` })), { value: 'own', label: translate('filesGuide.splitOwn') }],
  });
  if (!picked) return;
  const typed = picked === 'own' ? await askText({ title, label: translate('filesGuide.splitOwnMb'), keyboard: 'number-pad' }) : picked;
  const size = Number.parseInt(typed ?? '', 10);
  if (!(size > 0)) return;
  if (size * MB >= total || total / (size * MB) > MAX_PARTS) {
    announce(translate('filesGuide.splitBadSize'));
    return;
  }
  try {
    const parts = await splitFile(file, size * MB);
    announce(translate('filesGuide.splitDone', { name: fileLabel(file), count: parts }));
  } catch (error) {
    said(error);
  }
}

export async function joinParts(): Promise<void> {
  if (stoppedByReadOnly()) return;
  const first = await pickFile({ title: translate('guide.f966'), filter: isPart, empty: translate('filesGuide.joinNone') });
  if (!first) return;
  const beside = (await listAllFiles()).filter((file) => file.folderId === first.folderId);
  const parts = partsOf(first, beside);
  if (!parts || parts.length < 2) {
    announce(translate('filesGuide.joinMissing'));
    return;
  }
  try {
    const joined = await joinFiles(parts, beside.map(fileLabel));
    announce(translate('filesGuide.archiveMade', { name: joined.name }));
  } catch (error) {
    said(error);
  }
}

const isPart = (file: FileEntry) => /\.001$/.test(file.fileName);
