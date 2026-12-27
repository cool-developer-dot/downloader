import { memo, useMemo, useState } from 'react';

import type { ActionSheetItem } from '@/components/bottom-sheets/ActionSheet';
import { ActionSheetModal } from '@/components/bottom-sheets/ActionSheetModal';
import { AppModal } from '@/components/modals/AppModal';
import { useFolderColorsStore } from '@/files/organize/organize-stores';
import { filesExtras, setFilesExtras, toggled, useFilesExtra } from '@/files/ui/files-extras';
import type { FolderEntry } from '@/files/ui/files-index';
import { lockFolder, removeFolderLock, useLockedFoldersStore } from '@/files/ui/locked-folders';
import { useTranslation, type TranslationKey } from '@/localization';
import { navigation, routePaths } from '@/navigation';
import { useAppLockStore } from '@/security/app-lock';

import { announce } from '../announce';
import { askFolderDelete, askFolderRename } from '../ask';
import { SwatchPicker } from './SwatchPicker';

export type FolderMenuProps = {
  /** The folder whose ⋮ was tapped; null when the menu is closed. */
  folder: FolderEntry | null;
  onClose: () => void;
  testID?: string;
};

/**
 * Files F10 · #910 / F7 · #778: a folder's ⋮ — Color (8 swatches), Rename, Delete, and Lock folder, or Remove lock while it is open
 * (after the PIN). Locking needs App Lock's PIN, so without App Lock it offers the setup.
 */
export const FolderMenu = memo(function FolderMenu({ folder, onClose, testID = 'files-folder-menu' }: FolderMenuProps) {
  const { t } = useTranslation();
  const locked = useLockedFoldersStore((state) => state.locked);
  const sessionUnlocked = useLockedFoldersStore((state) => state.sessionUnlocked);
  const appLockEnabled = useAppLockStore((state) => state.isEnabled);
  const [colorFolder, setColorFolder] = useState<FolderEntry | null>(null);
  const colors = useFolderColorsStore((state) => state.colors);
  const starred = useFilesExtra('starred');
  const sidebar = useFilesExtra('sidebar');
  const tabs = useFilesExtra('tabs');
  const extrasLists = useMemo(() => ({ starred, sidebar, tabs }), [sidebar, starred, tabs]);

  const actions = useMemo<ActionSheetItem[]>(() => {
    if (!folder) {
      return [];
    }
    const isLocked = locked.includes(folder.id);
    // F7 #778: Color, for every folder.
    const color: ActionSheetItem = {
      id: 'color',
      label: t('fileManager.folderColor'),
      onPress: () => {
        onClose();
        setColorFolder(folder);
      },
    };
    const listed = (key: 'starred' | 'sidebar' | 'tabs') => extrasLists[key].includes(folder.id);
    const list = (key: 'starred' | 'sidebar' | 'tabs', add: TranslationKey, remove: TranslationKey): ActionSheetItem => ({
      id: key,
      label: t(listed(key) ? remove : add),
      onPress: () => {
        onClose();
        setFilesExtras({ [key]: toggled(filesExtras()[key], folder.id) });
      },
    });
    // #940 Starred, #978 favourite places (Quick access and the drawer), #754 Tabs, #758 Home folder.
    const places = [
      list('starred', 'filesGuide.star', 'filesGuide.unstar'),
      list('sidebar', 'filesGuide.toQuick', 'filesGuide.fromQuick'),
      list('tabs', 'filesGuide.toTab', 'filesGuide.closeTab'),
    ];
    const rename: ActionSheetItem = {
      id: 'rename',
      label: t('common.rename'),
      onPress: () => {
        onClose();
        void askFolderRename(folder);
      },
    };
    const remove: ActionSheetItem = {
      id: 'delete',
      label: t('common.delete'),
      destructive: true,
      onPress: () => {
        onClose();
        void askFolderDelete(folder);
      },
    };
    if (!isLocked) {
      return [
        ...places,
        color,
        rename,
        {
          id: 'lock',
          label: t('fileManager.lockFolder'),
          onPress: () => {
            onClose();
            if (!appLockEnabled) {
              announce(t('fileManager.folderLockNeedsAppLock'));
              navigation.push(routePaths.appLockSetup);
              return;
            }
            lockFolder(folder.id);
            announce(t('fileManager.folderLockedToast'));
          },
        },
        remove,
      ];
    }
    // The lock comes off only once the folder was opened with the PIN this session.
    return sessionUnlocked.includes(folder.id)
      ? [
          ...places,
          color,
          rename,
          {
            id: 'remove-lock',
            label: t('fileManager.removeLock'),
            onPress: () => {
              onClose();
              removeFolderLock(folder.id);
              announce(t('fileManager.folderLockRemovedToast'));
            },
          },
        ]
      : [...places, color];
  }, [appLockEnabled, extrasLists, folder, locked, onClose, sessionUnlocked, t]);

  return (
    <>
      <AppModal visible={colorFolder !== null} onClose={() => setColorFolder(null)} title={t('fileManager.folderColorTitle')} showCloseButton testID={`${testID}-color`}>
        {colorFolder ? (
          <SwatchPicker
            value={colors[colorFolder.id] ?? null}
            onChange={(value) => {
              useFolderColorsStore.getState().setColor([colorFolder.id], value);
              setColorFolder(null);
            }}
          />
        ) : null}
      </AppModal>
    <ActionSheetModal
      visible={folder !== null}
      onClose={onClose}
      title={folder?.name}
      subtitle={t('fileManager.folderLockNote')}
      actions={actions}
      testID={testID}
    />
    </>
  );
});
