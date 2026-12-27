import { useFocusEffect } from 'expo-router';
import { memo, useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, View, type ListRenderItem, Pressable as RNPressable } from 'react-native';

import { AdBanner } from '@/ads';
import {
  ds,
  DsButton,
  DsCard,
  DsRow,
  DsRowGroup,
  DsScreen,
  DsSearchField,
  DsSectionLabel,
  DsText,
  DsTile,
  DsTileGrid,
} from '@/design';
import { filesCapabilities } from '@/files/api';
import { folderAccessAvailable } from '@/files/folder-access/folder-access-api';
import { filesExtras, ROOT_FOLDER, useFilesExtra } from '@/files/ui/files-extras';
import type { FolderEntry } from '@/files/ui/files-index';
import { useFilesViewSettings } from '@/files/ui/files-view-settings';
import { GuideFab, GuideGroups, GuideTopBar } from '@/guide';
import { useTheme } from '@/hooks/use-theme';
import { useTranslation } from '@/localization';
import { filesFolderPath, filesTypePath, navigation, routePaths } from '@/navigation';

import { stoppedByReadOnly } from './announce';
import { openPrivateFolder } from './confirm-sensitive';
import { BatteryLine } from './browse/BatteryLine';
import { useBrowseGuide, type SelectMode } from './browse/use-browse-guide';
import { FolderRow } from './components/FolderRow';
import { NewFolderDialog } from './components/NewFolderDialog';
import { OrganizeNowModal } from './components/OrganizeNowModal';
import { useFilesHome } from './hooks/use-files-data';
import { useRecycleBin } from './hooks/use-recycle-bin';
import { folderListEntries, folderMetaLine, formatFileBytes } from './utils/file-rows';
import { buildTypeTiles, tileA11y } from './utils/type-tiles';

let startedAtHome = false;
const openFolderId = (id: string) => navigation.push(filesFolderPath(id));
/** The top level's list, already selecting: this page has no files of its own to select. */
const selectInRoot = (mode: SelectMode) => navigation.push(`${filesFolderPath(ROOT_FOLDER)}?select=${mode}`);
/** The field here only opens the search, which has the real one. */
const noText = () => undefined;

/**
 * Files tab (guide screen 26 "Browse" on design 26): search, the guide's Storage and Quick access chips, the six type
 * tiles, Private folder, Recycle bin, the top-level VidoraX folders, and the guide's Navigate, Selecting and + menu
 * chips (`useBrowseGuide`, shared with the folder screens). Pull to refresh rescans the library.
 */
export const FilesScreen = memo(function FilesScreen() {
  const theme = useTheme();
  const { t, language } = useTranslation();
  const { data, status, refreshing, refresh, reload } = useFilesHome();
  // F8: the Recycle bin's count, read only while F13's bin is live.
  const bin = useRecycleBin(filesCapabilities.recycleBin);
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [organizeOpen, setOrganizeOpen] = useState(false);
  const settings = useFilesViewSettings();
  const overview = useFilesExtra('overview');
  const batteryInfo = useFilesExtra('batteryInfo');
  const plusButton = useFilesExtra('plusButton');
  const itemCount = useFilesExtra('itemCount');
  const folderSize = useFilesExtra('folderSize');
  const browse = useBrowseGuide({
    folderId: null,
    folderName: t('filesTab.title'),
    parent: null,
    open: openFolderId,
    select: selectInRoot,
    favoritesCount: data.favoritesCount,
    recentCount: data.recentCount,
  });

  // #758 Set home folder: Files starts there, once per run of the app; Back comes to this page.
  useFocusEffect(
    useCallback(() => {
      const { homeFolder } = filesExtras();
      if (startedAtHome) return;
      startedAtHome = true;
      if (homeFolder) openFolderId(homeFolder);
    }, []),
  );

  const free = formatFileBytes(data.space?.freeBytes);
  const subtitle = free ? t('fileManager.subtitleFree', { free }) : t('filesTab.subtitle');
  const tiles = buildTypeTiles(data.counts);
  // The folders in F2's order (Name ascending by default; Size counts everything in a folder).
  const folders = useMemo(() => {
    const folderSizes: Record<string, number> = {};
    for (const [id, stats] of Object.entries(data.statsById)) {
      folderSizes[id] = stats.totalBytes;
    }
    return folderListEntries(data.listing?.folders ?? [], [], { ...settings, folderSizes }).flatMap((entry) =>
      entry.kind === 'folder' ? [entry.folder] : [],
    );
  }, [data.listing, data.statsById, settings]);

  const openFolder = useCallback((folder: FolderEntry) => navigation.push(filesFolderPath(folder.id)), []);
  const openPrivate = useCallback(() => void openPrivateFolder(), []);
  const onRefresh = useCallback(() => void refresh(), [refresh]);

  const renderFolder = useCallback<ListRenderItem<FolderEntry>>(
    ({ item, index }) => (
      <FolderRow
        folder={item}
        meta={folderMetaLine(data.statsById[item.id], t, { count: itemCount, size: folderSize })}
        first={index === 0}
        last={index === folders.length - 1}
        onPress={openFolder}
        testID={`files-folder-${item.id}`}
      />
    ),
    [data.statsById, folderSize, folders.length, itemCount, openFolder, t],
  );

  const pad = { marginHorizontal: -ds.space.screenX };
  const header = (
    <View style={{ gap: ds.space.stack, paddingBottom: ds.space.sectionBottom }}>
      <View style={pad}>
        <GuideTopBar screen={26} bindings={browse.bindings} title={t('filesTab.title')} subtitle={subtitle}>
          <RNPressable onPress={() => navigation.push(routePaths.filesSearch)} accessibilityRole="button" accessibilityLabel={t('filesTab.searchA11y')} testID="files-search">
            <View pointerEvents="none" importantForAccessibility="no-hide-descendants">
              <DsSearchField value="" onChangeText={noText} placeholder={t('fileManager.searchPlaceholder')} />
            </View>
          </RNPressable>
        </GuideTopBar>
      </View>
      <GuideGroups screen={26} bindings={browse.bindings} only={['hStorage']} compact />
      {batteryInfo ? <BatteryLine /> : null}
      {overview ? (
        <DsTileGrid>
          {tiles.map((tile) => {
            const label = t(tile.labelKey);
            const a11y = tileA11y(tile, label);
            return (
              <DsTile
                key={tile.type}
                icon={tile.icon}
                label={label}
                accessibilityLabel={t(a11y.key, a11y.params)}
                accessibilityHint={t('fileManager.tileHint')}
                onPress={() => navigation.push(filesTypePath(tile.type))}
                testID={`files-tile-${tile.type}`}
              />
            );
          })}
        </DsTileGrid>
      ) : null}
      <GuideGroups screen={26} bindings={browse.bindings} only={['hQuickAccess']} compact />
      <DsRowGroup>
        {/* Formats guide: files no tile takes (fonts, 3D models, programs, …), once there are any. */}
        {(data.counts?.other?.count ?? 0) > 0 ? (
          <DsRow
            icon="file-down"
            title={t('fileManager.otherRow', { count: data.counts?.other?.count ?? 0 })}
            subtitle={t('fileManager.otherRowHint')}
            onPress={() => navigation.push(filesTypePath('other'))}
            testID="files-other"
          />
        ) : null}
        <DsRow
          icon="lock"
          title={t('filesTab.privateFolder')}
          subtitle={t('filesTab.privateFolderHint')}
          onPress={openPrivate}
          testID="files-private-folder"
        />
        {/* F8: the Recycle bin, under Private folder — only once F13's bin is live. */}
        {filesCapabilities.recycleBin ? (
          <DsRow
            icon="trash-2"
            title={t('fileManager.binRow', { count: bin.items.length })}
            subtitle={t('fileManager.binRowHint')}
            onPress={() => navigation.push(routePaths.filesRecycleBin)}
            testID="files-recycle-bin"
          />
        ) : null}
        {folderAccessAvailable() ? (
          <DsRow icon="folder-open" title={t('filesCore.foldersChip')} subtitle={t('filesCore.foldersSub')} onPress={() => navigation.push(routePaths.addedFolders)} testID="files-added-folders" />
        ) : null}
        {/* F7 #937: files in no folder go into folders by type, site or month. */}
        <DsRow icon="folder-plus" title={t('fileManager.organizeNow')} onPress={() => stoppedByReadOnly() || setOrganizeOpen(true)} testID="files-organize" />
      </DsRowGroup>
      <DsSectionLabel>{t('filesTab.folders')}</DsSectionLabel>
    </View>
  );

  const empty =
    status === 'loading' ? (
      <View style={{ paddingVertical: 24, alignItems: 'center' }}>
        <ActivityIndicator color={theme.colors.primary} accessibilityLabel={t('common.loading')} />
      </View>
    ) : (
      <DsCard testID="files-folders-empty">
        <View style={{ gap: 6, alignItems: 'center', paddingVertical: 8 }}>
          <DsText variant="bodyStrong" align="center">
            {status === 'error' ? t('fileManager.loadFailed') : t('fileManager.foldersEmpty')}
          </DsText>
          {status === 'error' ? null : (
            <DsText variant="body" align="center">
              {t('fileManager.foldersEmptyHint')}
            </DsText>
          )}
          <DsButton
            label={t('downloads.newFolder')}
            icon="folder-plus"
            onPress={() => stoppedByReadOnly() || setNewFolderOpen(true)}
            style={{ marginTop: 8, alignSelf: 'center' }}
            testID="files-new-folder-button"
          />
        </View>
      </DsCard>
    );

  return (
    <DsScreen scroll={false} testID="files-screen">
      <FlatList
        data={folders}
        keyExtractor={(folder) => folder.id}
        renderItem={renderFolder}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        ListFooterComponent={
          <View style={{ gap: 18, marginTop: 18 }}>
            <GuideGroups screen={26} bindings={browse.bindings} only={['hNavigate', 'hSelectingFiles', 'hPlusMenu']} />
            {folders.length > 0 && !plusButton ? <AdBanner /> : null}
          </View>
        }
        contentContainerStyle={{ paddingHorizontal: ds.space.screenX, paddingBottom: plusButton ? 88 : 24 }}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={theme.colors.primary}
            colors={[theme.colors.primary]}
            progressBackgroundColor={theme.colors.card}
            accessibilityLabel={t('common.refreshA11y')}
          />
        }
        extraData={language}
        testID="files-list"
      />
      {plusButton ? <GuideFab label={t('guide.hPlusMenu')} onPress={browse.openPlus} testID="files-plus" /> : null}
      {browse.sheets}
      <NewFolderDialog visible={newFolderOpen} onClose={() => setNewFolderOpen(false)} />
      <OrganizeNowModal visible={organizeOpen} onClose={() => setOrganizeOpen(false)} onDone={() => void reload()} />
    </DsScreen>
  );
});
