import { createZip } from '@/files/archive/archive-runtime';
import type { FileEntry } from '@/files/api';
import { fileLabel } from '@/files/ui/file-fields';
import { filesExtras } from '@/files/ui/files-extras';
import { translate } from '@/localization';

import { announce, stoppedByReadOnly } from '../announce';
import { askText } from '../ask';
import { listAllFiles } from '../hooks/use-files-data';

/** #836 / #840: asks for a name (and a password) and makes a ZIP of the files, next to the first one. True when made. */
export async function createArchiveOf(files: readonly FileEntry[], withPassword = false): Promise<boolean> {
  const first = files[0];
  if (!first || stoppedByReadOnly()) return false;
  const base = files.length === 1 ? fileLabel(first).replace(/\.[^.]+$/, '') : translate('filesGuide.archiveName');
  const name = await askText({ title: translate('guide.f836'), label: translate('filesGuide.nameField'), value: `${base}.zip`, confirm: translate('common.create') });
  if (!name) return false;
  let password: string | undefined;
  if (withPassword) {
    const typed = await askText({
      title: translate('guide.f840'),
      label: translate('filesGuide.password'),
      note: translate('filesGuide.passwordNote'),
      secure: true,
    });
    if (!typed) return false;
    password = typed;
  }
  const folderId = first.folderId;
  try {
    const taken = (await listAllFiles()).filter((file) => file.folderId === folderId).map(fileLabel);
    const made = await createZip(files, { name: /\.zip$/i.test(name) ? name : `${name}.zip`, folderId, taken, level: filesExtras().zipLevel, password });
    announce(translate('filesGuide.archiveMade', { name: made.name }));
    return true;
  } catch {
    announce(translate('filesGuide.archiveFailed'));
    return false;
  }
}
