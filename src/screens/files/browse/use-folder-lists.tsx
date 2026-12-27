import type { DsIconName } from '@/design';
import type { FolderEntry } from '@/files/api';
import { filesExtras, ROOT_FOLDER, setFilesExtras } from '@/files/ui/files-extras';
import { useTranslation, type TranslationKey } from '@/localization';
import { filesTypePath, navigation, routePaths } from '@/navigation';

import { pickFolder } from '../ask';
import { openPrivateFolder } from '../confirm-sensitive';
import { listAllFilesAndFolders } from '../hooks/use-files-data';
import type { Place, Places } from './PlacesSheet';

/** The lists of folders the user keeps (tabs, starred, quick access, history) and the drawer, for a `PlacesSheet`. */
export function useFolderLists({ folderId, open, show }: { folderId: string | null; open: (id: string) => void; show: (places: Places) => void }) {
  const { t } = useTranslation();

  /** The folders of a kept list that still exist, as rows; the ones that are gone leave the list. */
  const showFolders = async (key: 'tabs' | 'starred' | 'sidebar' | 'recentFolders', title: string, empty: TranslationKey, icon: DsIconName, action?: Places['action'], before: readonly Place[] = []) => {
    const { folders } = await listAllFilesAndFolders();
    const byId = new Map(folders.map((folder) => [folder.id, folder] as const));
    const list = () => {
      const kept = filesExtras()[key].filter((id) => id === ROOT_FOLDER || byId.has(id));
      if (kept.length !== filesExtras()[key].length) setFilesExtras({ [key]: kept });
      show({
        title,
        empty: t(empty),
        action,
        places: [
          ...before,
          ...kept.map((id) => ({
            id,
            icon,
            label: byId.get(id)?.name ?? t('guide.f746'),
            sub: parentName(byId.get(id), byId),
            value: id === folderId ? t('filesGuide.openNow') : undefined,
            open: () => open(id),
            remove: () => {
              setFilesExtras({ [key]: filesExtras()[key].filter((other) => other !== id) });
              list();
            },
          })),
        ],
      });
    };
    list();
  };

  const addTo = (key: 'tabs' | 'starred' | 'sidebar', then: () => void) => async () => {
    const picked = await pickFolder(t('guide.f741'), { existing: true });
    if (!picked) return;
    const id = picked.id ?? ROOT_FOLDER;
    if (!filesExtras()[key].includes(id)) setFilesExtras({ [key]: [...filesExtras()[key], id] });
    then();
  };
  const openTabs = () => {
    // The folder on screen is a tab as soon as tabs are used.
    if (folderId && !filesExtras().tabs.includes(folderId)) setFilesExtras({ tabs: [...filesExtras().tabs, folderId] });
    void showFolders('tabs', t('guide.f754'), 'filesGuide.tabsNone', 'folder-open', {
      label: t('filesGuide.tabAdd'),
      run: () => void addTo('tabs', openTabs)(),
    });
  };
  const openStarred = () =>
    void showFolders('starred', t('guide.f940'), 'filesGuide.starredNone', 'star', {
      label: t('filesGuide.starFolder'),
      run: () => void addTo('starred', openStarred)(),
    });
  const openQuick = () =>
    void showFolders('sidebar', t('guide.f751'), 'filesGuide.quickNone', 'folder', {
      label: t('filesGuide.quickAdd'),
      run: () => void addTo('sidebar', openQuick)(),
    });
  const openHistory = () =>
    void showFolders('recentFolders', t('guide.f760'), 'filesGuide.historyNone', 'history', {
      label: t('filesGuide.historyClear'),
      run: () => setFilesExtras({ recentFolders: [] }),
    });

  const goTo = (target: Parameters<typeof navigation.push>[0]) => () => navigation.push(target);
  const openDrawer = () =>
    void showFolders('sidebar', t('guide.f756'), 'filesGuide.quickNone', 'folder', undefined, [
      { id: 'home', icon: 'house', label: t('guide.f745'), open: () => navigation.navigate(routePaths.files) },
      { id: 'internal', icon: 'smartphone', label: t('guide.f746'), open: () => open(ROOT_FOLDER) },
      { id: 'added', icon: 'folder-open', label: t('filesCore.foldersChip'), open: goTo(routePaths.addedFolders) },
      { id: 'favorites', icon: 'heart', label: t('guide.f750'), open: goTo(routePaths.filesFavorites) },
      { id: 'recent', icon: 'clock', label: t('guide.f752'), open: goTo(filesTypePath('recent')) },
      { id: 'private', icon: 'lock', label: t('filesTab.privateFolder'), open: () => void openPrivateFolder() },
      { id: 'bin', icon: 'trash-2', label: t('fileManager.binTitle'), open: goTo(routePaths.filesRecycleBin) },
      { id: 'storage', icon: 'hard-drive', label: t('guide.s59'), open: goTo(routePaths.storage) },
      { id: 'settings', icon: 'settings', label: t('fileManager.settingsTitle'), open: goTo(routePaths.filesSettings) },
    ]);

  return { openTabs, openStarred, openQuick, openHistory, openDrawer };
}

function parentName(folder: FolderEntry | undefined, byId: ReadonlyMap<string, FolderEntry>): string | undefined {
  return folder?.parentId ? byId.get(folder.parentId)?.name : undefined;
}

