/** Taking files out of an archive (#837, #839, #842, #847): asks for its password, says how it went, #848 after it. */
import { extractArchive, listArchive } from '@/files/archive/archive-runtime';
import { ArchiveError, type ArchiveEntry } from '@/files/archive/zip-read';
import { JobStopped } from '@/files/ops/jobs';
import { fileLabel } from '@/files/ui/file-fields';
import { filesExtras } from '@/files/ui/files-extras';
import type { FileEntry } from '@/files/ui/files-index';
import { translate, type TranslationKey } from '@/localization';

import { announce, stoppedByReadOnly } from '../announce';
import { askText } from '../ask';
import { listAllFiles } from '../hooks/use-files-data';

const PROBLEMS: Record<ArchiveError['problem'], TranslationKey> = {
  damaged: 'filesGuide.zipDamaged',
  unsupported: 'filesGuide.zipUnsupported',
  'too-many': 'filesGuide.zipTooMany',
  'too-large': 'filesGuide.zipTooLarge',
  bomb: 'filesGuide.zipBomb',
  'wrong-password': 'filesGuide.zipWrongPassword',
  'needs-password': 'filesGuide.zipNeedsPassword',
};
export const archiveProblem = (error: unknown): string => translate(error instanceof ArchiveError ? PROBLEMS[error.problem] : 'files.openFailed');

/** Takes `paths` (or everything) out into a folder. True when it did. */
export async function takeOut(archive: FileEntry, folder: { id: string | null; name: string }, paths?: ReadonlySet<string>, known?: readonly ArchiveEntry[]): Promise<boolean> {
  if (stoppedByReadOnly()) return false;
  try {
    const entries = known ?? (await listArchive(archive));
    const wanted = entries.filter((entry) => !paths || paths.has(entry.path));
    const taken = (await listAllFiles()).filter((file) => file.folderId === folder.id).map(fileLabel);
    let password: string | undefined;
    for (let attempt = 0; ; attempt += 1) {
      if (wanted.some((entry) => entry.encrypted)) {
        const typed = await askText({ title: fileLabel(archive), label: translate('filesGuide.password'), secure: true, note: translate(attempt === 0 ? 'filesGuide.zipNeedsPassword' : 'filesGuide.zipWrongPassword') });
        if (!typed) return false;
        password = typed;
      }
      try {
        const made = await extractArchive(archive, { paths, password, folderId: folder.id, taken });
        announce(translate('filesGuide.takenOut', { count: made.length, folder: folder.name }));
        return true;
      } catch (error) {
        if (!(error instanceof ArchiveError && error.problem === 'wrong-password')) throw error;
      }
    }
  } catch (error) {
    if (!(error instanceof JobStopped)) announce(archiveProblem(error));
    return false;
  }
}

export const deletesAfterwards = () => filesExtras().deleteAfterExtract;
