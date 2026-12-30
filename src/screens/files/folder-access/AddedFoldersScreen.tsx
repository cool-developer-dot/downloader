import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { memo, useCallback, useState } from 'react';
import { View } from 'react-native';

import { showAppDialog } from '@/components/modals/app-dialog';
import { DsButton, DsHeader, DsRow, DsRowGroup, DsScreen, DsText } from '@/design';
import { addFolder, listAddedFolders, removeFolder, type AddedFolderView } from '@/files/folder-access/folder-access-api';
import { isRemovableTree, type AddedFolder } from '@/files/folder-access/folder-access-model';
import { useTranslation } from '@/localization';
import { navigation } from '@/navigation';
import { routePaths } from '@/navigation/constants/route-paths';
import { sensitiveAllowed } from '@/screens/files/confirm-sensitive';

/**
 * F15 · design 27 "Folders VidoraX can open" (and the Files tab's "SD card" / "Folders I added" chips with `only`).
 * Lists the folders the user picked in Android's folder picker; Add opens that picker, a long press removes one.
 */
export const AddedFoldersScreen = memo(function AddedFoldersScreen() {
  const { t } = useTranslation();
  const { only } = useLocalSearchParams<{ only?: string }>();
  const usb = only === 'usb';
  const sdOnly = only === 'sd' || usb;
  const [folders, setFolders] = useState<AddedFolderView[]>([]);

  const reload = useCallback(() => {
    const all = listAddedFolders();
    setFolders(sdOnly ? all.filter((folder) => folder.removable) : all);
  }, [sdOnly]);

  useFocusEffect(reload);

  const openFolder = useCallback((folder: AddedFolder) => {
    void sensitiveAllowed(folder.label).then((allowed) => {
      if (allowed) navigation.push({ pathname: routePaths.addedFolder, params: { tree: folder.treeUri, name: folder.label } });
    });
  }, []);

  const add = useCallback(async () => {
    const folder = await addFolder();
    if (!folder) {
      return;
    }
    reload();
    // Android's picker opens on the phone's own storage: a folder from there is added but not listed on this page.
    if (sdOnly && !isRemovableTree(folder.treeUri)) {
      const openIt = await showAppDialog({
        title: t('filesCore.notRemovableTitle'),
        message: t('filesCore.notRemovableMessage', { name: folder.label }),
        confirmLabel: t('filesCore.notRemovableOpen'),
        cancelLabel: t('common.close'),
      });
      if (openIt) openFolder(folder);
    }
  }, [openFolder, reload, sdOnly, t]);

  const open = useCallback(
    (folder: AddedFolderView) => {
      if (folder.accessible) openFolder(folder);
      else void add();
    },
    [add, openFolder],
  );

  const confirmRemove = useCallback(
    (folder: AddedFolderView) => {
      void showAppDialog({
        title: t('filesCore.removeTitle', { name: folder.label }),
        message: t('filesCore.removeMessage'),
        confirmLabel: t('filesCore.remove'),
        cancelLabel: t('common.cancel'),
      }).then((sure) => {
        if (sure) void removeFolder(folder.treeUri).then(reload);
      });
    },
    [reload, t],
  );

  return (
    <DsScreen testID="added-folders-screen">
      <DsHeader
        title={usb ? t('guide.f748') : sdOnly ? t('filesCore.sdCardTitle') : t('filesCore.foldersTitle')}
        subtitle={usb ? t('filesGuide.usbSub') : sdOnly ? t('filesCore.sdCardSub') : t('filesCore.foldersSub')}
        onBack={() => navigation.back()}
      />
      {folders.length > 0 ? (
        <DsRowGroup>
          {folders.map((folder) => (
            <DsRow
              key={folder.treeUri}
              icon="folder"
              title={folder.label}
              subtitle={
                folder.accessible
                  ? folder.removable
                    ? t('filesCore.onSdCard')
                    : t('filesCore.onPhone')
                  : t('filesCore.accessLost')
              }
              onPress={() => open(folder)}
              onLongPress={() => confirmRemove(folder)}
              accessibilityHint={t('filesCore.folderRowHint')}
              testID={`added-folder-${folder.label}`}
            />
          ))}
        </DsRowGroup>
      ) : (
        <View style={{ paddingVertical: 24, gap: 6 }}>
          <DsText variant="rowTitle">{usb ? t('filesGuide.usbNone') : sdOnly ? t('filesCore.noSdFolders') : t('filesCore.noFolders')}</DsText>
          <DsText variant="rowSub">{usb ? t('filesGuide.usbHint') : t('filesCore.noFoldersHint')}</DsText>
        </View>
      )}
      <View style={{ marginTop: 16 }}>
        <DsButton
          label={usb ? t('filesGuide.usbAdd') : sdOnly ? t('filesCore.addFromSd') : t('filesCore.addFolder')}
          icon="plus"
          fullWidth
          onPress={() => void add()}
          testID="added-folders-add"
        />
      </View>
    </DsScreen>
  );
});
