import { useMemo } from 'react';

import { createArchiveOf } from '@/screens/files/archives/create-archive';
import { holdFiles } from '@/files/ops/file-ops';
import { hiddenCountForms } from '@/files/ui/count-wordings';
import { ownFilesOnly } from '@/files/ui/library-files';
import { useItemHiddenStore } from '@/library/item-organize-store';
import { translatePlural, useTranslation } from '@/localization';
import { navigation, routePaths } from '@/navigation';

import { announce, stoppedByReadOnly } from '../announce';
import type { MoreAction, SelectedEntry } from '../components/SelectionBar';
import { openSelectionDialog } from '../components/SelectionMoreHost';

function idsOf(entries: readonly SelectedEntry[]) {
  return {
    fileIds: entries.flatMap((entry) => (entry.kind === 'file' ? [entry.file.id] : [])),
    folderIds: entries.flatMap((entry) => (entry.kind === 'folder' ? [entry.folder.id] : [])),
  };
}

const hasFiles = (entries: readonly SelectedEntry[]) => entries.some((entry) => entry.kind === 'file');
const hasFolders = (entries: readonly SelectedEntry[]) => entries.some((entry) => entry.kind === 'folder');

/**
 * Files F4: what the selection bar's More ⋮ holds, one block per package — F5 Rename (the batch rename page for the
 * selected files); F7 Tag (a tag, with its colour, on every selected file), Color (the selected folders' icons) and
 * Hide (the selected files; not encryption — Private is the lock).
 */
export function useSelectionMoreActions(): MoreAction[] {
  const { t, language } = useTranslation();
  return useMemo<MoreAction[]>(
    () => [
      // #781 Copy, #782 Cut: held until Paste (+ menu of any folder, or a file's details).
      ...(['copy', 'cut'] as const).map((mode) => ({
        id: mode,
        label: t(mode === 'copy' ? 'guide.f781' : 'guide.f782'),
        works: hasFiles,
        onPress: (entries: readonly SelectedEntry[], done: () => void) => {
          const files = entries.flatMap((entry) => (entry.kind === 'file' ? [entry.file] : []));
          if (files.length === 0 || (mode === 'cut' && stoppedByReadOnly())) return;
          holdFiles(mode, files);
          announce(t('filesGuide.held'));
          done();
        },
      })),
      // #836 Create ZIP out of the selected files.
      {
        id: 'zip',
        label: t('guide.f836'),
        works: hasFiles,
        onPress: (entries, done) => {
          const files = entries.flatMap((entry) => (entry.kind === 'file' ? [entry.file] : []));
          if (files.length > 0) void createArchiveOf(files).then((made) => made && done());
        },
      },
      // F5 #793: rename the selected files at once.
      {
        id: 'rename',
        label: t('common.rename'),
        works: (entries) => entries.some((entry) => entry.kind === 'file' && ownFilesOnly([entry.file]).length > 0),
        onPress: (entries) => {
          // VidoraX's own files only: one the browser handed to Android can't be renamed by VidoraX.
          const ids = ownFilesOnly(entries.flatMap((entry) => (entry.kind === 'file' ? [entry.file] : []))).map((file) => file.id);
          if (ids.length > 0 && !stoppedByReadOnly()) {
            navigation.push(`${routePaths.filesBatchRename}?ids=${encodeURIComponent(ids.join(','))}`);
          }
        },
      },
      // F7 #939 / #977: one tag (and its colour) on every selected file.
      {
        id: 'tag',
        label: t('fileManager.addTag'),
        works: hasFiles,
        onPress: (entries, done) => {
          const { fileIds, folderIds } = idsOf(entries);
          if (fileIds.length > 0) openSelectionDialog({ kind: 'tag', fileIds, folderIds, done });
        },
      },
      // F7 #778: the selected folders' icon colour.
      {
        id: 'color',
        label: t('fileManager.folderColor'),
        works: hasFolders,
        onPress: (entries, done) => {
          const { fileIds, folderIds } = idsOf(entries);
          if (folderIds.length > 0) openSelectionDialog({ kind: 'color', fileIds, folderIds, done });
        },
      },
      // F7 #911: hide the selected files.
      {
        id: 'hide',
        label: t('fileManager.hide'),
        works: hasFiles,
        onPress: (entries, done) => {
          const { fileIds } = idsOf(entries);
          if (fileIds.length === 0) return;
          useItemHiddenStore.getState().setHidden(fileIds, true);
          announce(translatePlural(fileIds.length, hiddenCountForms, undefined, language));
          done();
        },
      },
    ],
    [language, t],
  );
}
