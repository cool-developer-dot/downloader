/** #764 Remember view per folder: a folder's own view and sort, over the shared ones. */
import { useMemo } from 'react';

import { filesExtras, setFilesExtras, useFilesExtra } from './files-extras';
import { FILES_SORT_KEYS, getFilesViewSettings, setFilesViewSettings, useFilesViewSettings, type FilesViewSettings } from './files-view-settings';

export type LookChange = Partial<Pick<FilesViewSettings, 'viewMode' | 'sortKey' | 'sortDirection'>>;

export function useFolderLook(folderId: string): FilesViewSettings {
  const shared = useFilesViewSettings();
  const own = useFilesExtra('perFolderLook');
  const look = useFilesExtra('folderLooks')[folderId];
  return useMemo(() => (own && look && isSortKey(look.sortKey) ? { ...shared, ...look, sortKey: look.sortKey } : shared), [look, own, shared]);
}

/** Changes how the lists look: for this folder alone while folders keep their own look, else for all of them. */
export function setFolderLook(folderId: string | null, change: LookChange): void {
  const extras = filesExtras();
  if (!extras.perFolderLook || !folderId) {
    setFilesViewSettings(change);
    return;
  }
  const { viewMode, sortKey, sortDirection } = getFilesViewSettings();
  setFilesExtras({ folderLooks: { ...extras.folderLooks, [folderId]: { ...(extras.folderLooks[folderId] ?? { viewMode, sortKey, sortDirection }), ...change } } });
}

function isSortKey(value: string): value is FilesViewSettings['sortKey'] {
  return (FILES_SORT_KEYS as readonly string[]).includes(value);
}
