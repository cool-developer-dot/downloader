import { memo, useCallback, useMemo, useState } from 'react';
import { BackHandler, ScrollView, View } from 'react-native';
import { useFocusEffect } from 'expo-router';

import { AdBanner } from '@/ads';
import { ds, DsButton, DsHeader, DsRow, DsRowGroup, DsScreen, DsText } from '@/design';
import { GuideGroups, GuideHeading, GuideOther, GuideTopBar, guideKey, useGuideInfo, type GuideBindings } from '@/guide';
import { useTranslation } from '@/localization';
import { useShowInFolderSheetActions } from '@/screens/library/hooks/useShowInFolderSheetAction';
import { ConfirmModal } from '@/components/modals/ConfirmModal';

import {
  LibraryEmptyState,
  LibraryErrorState,
  LibraryHeaderControls,
  LibraryList,
  LibrarySkeleton,
} from './components';
import { navigation, routePaths } from '@/navigation';
import { fileTypeOf } from '@/files/api';
import { openAnyFileWith, shareAnyFile } from '@/files/ops/file-ops';
import { isLibraryFileId } from '@/files/ui/library-files';
import { announceOpen, announceShare } from '@/screens/files/announce';

import { useLibraryScreen } from './hooks/useLibraryScreen';
import { useWithSaveThumbnailAction } from './hooks/useSaveThumbnailSheetAction';
import { ActionSheetModal } from '@/components/bottom-sheets/ActionSheetModal';
import type { ActionSheetItem } from '@/components/bottom-sheets/ActionSheet';
import { UNFILED_FOLDER_SELECTION_ID } from '@/library/constants';
import { useTagSheetActions } from '@/screens/downloads/hooks/useTagSheetActions';
import { useFoldersStore } from '@/store/organization/folders';
import { EmptyState } from '@/components/common/EmptyState';
import { usePrivateMoveSheet } from '@/screens/library/hooks/usePrivateMoveSheet';
import { useQueueSheetActions } from '@/screens/library/hooks/useQueueSheetActions';
import { usePrivateEntry } from '@/screens/private/use-private-entry';
import { PrivateMoveDialog } from '@/screens/private/PrivateMoveDialog';
// P7 Playlists: the item menu's Add to playlist / Select, the selection mode, the add sheet.
import { AddToPlaylistSheet } from '@/screens/playlists/components/AddToPlaylistSheet';
import { DURATION_BUCKETS } from '@/library/duration-buckets';
import { groupSeries } from '@/player/extras/series';
import { EngineChoiceSheet } from '@/screens/player/engine/EngineChoiceSheet';
import { DURATION_LABEL_KEYS } from './components/LibraryHeaderControls';
import { LibrarySelectionBar } from './components/LibrarySelectionBar';
import { useLibraryPlaylists } from './hooks/useLibraryPlaylists';
// P9 #628: Filter → Include / exclude folders.
import { LibraryFolderVisibilitySheet } from './components/LibraryFolderVisibilitySheet';
import { countByKind, itemsOfKind, type LibraryKind } from './utils/library-kind';

/**
 * Guide screen 18 "Library", the Player tab: the guide's views and actions, then the two folders, Videos and Audio. A
 * view opens the folder it is about (Play Count and Duration Filter) or lists the series under the folders; Quick
 * Delete opens the videos in a mode where a tap deletes.
 */
export const LibraryScreen = memo(function LibraryScreen() {
  const { t, tp, rtl } = useTranslation();
  // The Player tab opens on two folders, Videos and Audio (null); a folder shows its list with its filters.
  const [kind, setKind] = useState<LibraryKind | null>(null);
  const [durationOpen, setDurationOpen] = useState(false);
  const [bySeries, setBySeries] = useState(false);
  const [openShow, setOpenShow] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const { info, sheet: infoSheet } = useGuideInfo();
  const privateEntry = usePrivateEntry();
  const {
    visibleItems,
    searchDraft,
    filter,
    folderId,
    sort,
    viewMode,
    quality,
    qualities,
    controlsDirty,
    folderSelectionSheetVisible,
    sortSheetVisible,
    qualitySheetVisible,
    refreshing,
    status,
    error,
    onChangeSearch,
    closeFolderSelection,
    onSelectFolderSelection,
    openSortSheet,
    closeSortSheet,
    openQualitySheet,
    closeQualitySheet,
    onSelectFilter,
    onSelectSort,
    onSelectQuality,
    onToggleViewMode,
    onReset,
    refresh,
    openPlayer,
    openItemActions,
    closeItemActions,
    actionSheetVisible,
    actionItemId,
    openItemExternal,
    shareItem,
    saveItemToDevice,
    requestDeleteItem,
    cancelDeleteItem,
    confirmDeleteItem,
    deleteConfirmId,
    deleteLoading,
    openDownloads,
    durationBucket,
    onSelectDuration,
    excludedFolderIds,
    hiddenFolderCount,
    folderVisibilityVisible,
    openFolderVisibility,
    closeFolderVisibility,
    playCounts,
  } = useLibraryScreen();
  const showInFolderActionsFor = useShowInFolderSheetActions();

  const foldersById = useFoldersStore((s) => s.itemsById);
  const tagActionsFor = useTagSheetActions();
  // P6 #620: Play next / Add to queue, while a video is open in the Player or the mini player.
  const queueActionsFor = useQueueSheetActions();
  const folderOrderedIds = useFoldersStore((s) => s.orderedIds);
  const { privateMoveActionsFor, privateMove } = usePrivateMoveSheet();
  const playlists = useLibraryPlaylists(visibleItems);
  const playlistActionsFor = playlists.actionsFor;

  const completedActions = useMemo<ActionSheetItem[]>(() => {
    if (!actionItemId) {
      return [];
    }
    const id = actionItemId;
    // A browser download or a file made in Files (as in Files): only what works without a library item.
    if (!isLibraryFileId(id)) {
      const item = visibleItems.find((candidate) => candidate.id === id);
      const file = item && { ...item, fileType: fileTypeOf(item.mimeType, item.fileName), folderId: item.folderId ?? null };
      return [
        {
          id: 'open',
          label: t('library.openWith'),
          icon: 'open-in-new',
          onPress: () => {
            closeItemActions();
            if (file) void openAnyFileWith(file).then((result) => announceOpen(result, t));
          },
        },
        {
          id: 'share',
          label: t('library.share'),
          icon: 'share-variant',
          onPress: () => {
            closeItemActions();
            if (file) void shareAnyFile(file).then((result) => announceShare(result, t));
          },
        },
        {
          id: 'delete',
          label: t('library.deleteFromVidoraX'),
          icon: 'trash-can-outline',
          onPress: () => {
            closeItemActions();
            requestDeleteItem(id);
          },
        },
      ];
    }
    return [
      {
        id: 'open',
        label: t('library.openWith'),
        icon: 'open-in-new',
        onPress: () => {
          closeItemActions();
          void openItemExternal(id);
        },
      },
      ...queueActionsFor(
        id,
        visibleItems.find((item) => item.id === id)?.displayName ?? null,
        closeItemActions,
      ),
      ...tagActionsFor(id, closeItemActions),
      ...playlistActionsFor(id, closeItemActions),
      {
        id: 'share',
        label: t('library.share'),
        icon: 'share-variant',
        onPress: () => {
          closeItemActions();
          void shareItem(id);
        },
      },
      ...showInFolderActionsFor(id, closeItemActions),
      {
        id: 'save',
        label: t('library.saveToDevice'),
        icon: 'content-save-outline',
        onPress: () => {
          closeItemActions();
          void saveItemToDevice(id);
        },
      },
      ...privateMoveActionsFor(id, closeItemActions),
      {
        id: 'delete',
        label: t('library.deleteFromVidoraX'),
        icon: 'trash-can-outline',
        onPress: () => {
          closeItemActions();
          requestDeleteItem(id);
        },
      },
    ];
  }, [
    actionItemId,
    closeItemActions,
    showInFolderActionsFor,
    openItemExternal,
    playlistActionsFor,
    privateMoveActionsFor,
    queueActionsFor,
    requestDeleteItem,
    saveItemToDevice,
    tagActionsFor,
    visibleItems,
    shareItem,
    t,
  ]);
  const completedActionsWithThumbnail = useWithSaveThumbnailAction(
    completedActions,
    actionItemId && isLibraryFileId(actionItemId) ? actionItemId : null,
    closeItemActions,
  );

  const folderSelectionActions = useMemo<ActionSheetItem[]>(
    () => {
      const actions: ActionSheetItem[] = [
        {
          id: UNFILED_FOLDER_SELECTION_ID,
          label:
            filter === 'folder' && folderId === UNFILED_FOLDER_SELECTION_ID
              ? 'Unfiled / Downloads ✓'
              : 'Unfiled / Downloads',
          onPress: () => onSelectFolderSelection(UNFILED_FOLDER_SELECTION_ID),
        },
      ];

      for (const id of folderOrderedIds) {
        const folder = foldersById[id];
        if (!folder) continue;
        const selected = filter === 'folder' && folderId === id;
        actions.push({
          id,
          label: selected ? `${folder.name} ✓` : folder.name,
          onPress: () => onSelectFolderSelection(id),
        });
      }

      return actions;
    },
    [filter, folderId, folderOrderedIds, foldersById, onSelectFolderSelection],
  );

  const handleRefresh = useCallback(() => {
    void refresh();
  }, [refresh]);

  const leaveFolder = useCallback(() => {
    if (searchDraft) {
      onChangeSearch('');
    }
    setDeleting(false);
    setKind(null);
  }, [onChangeSearch, searchDraft]);

  // Android Back inside a folder goes back to the two folders (only while this tab is the one on screen).
  useFocusEffect(
    useCallback(() => {
      if (kind == null) {
        return undefined;
      }
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        leaveFolder();
        return true;
      });
      return () => sub.remove();
    }, [kind, leaveFolder]),
  );

  // Design 18's "48 videos · 120 songs".
  const counts = countByKind(visibleItems);
  const subtitle =
    [
      counts.videos > 0
        ? counts.videos === 1
          ? t('playerDesign.countVideosOne')
          : t('playerDesign.countVideos', { count: counts.videos })
        : null,
      counts.audio > 0 ? t('playerDesign.countAudio', { count: counts.audio }) : null,
    ]
      .filter(Boolean)
      .join(' · ') || undefined;
  const shownItems = useMemo(() => itemsOfKind(visibleItems, kind ?? 'video'), [kind, visibleItems]);

  // P9 #708: how many times the video was played, after the menu's usual line.
  const actionPlays = actionItemId ? (playCounts[actionItemId]?.playCount ?? 0) : 0;
  const actionSubtitle =
    actionPlays > 0
      ? actionPlays === 1
        ? t('libraryStats.playedOnce')
        : t('libraryStats.playedTimes', { count: actionPlays })
      : undefined;
  const actionTitle = visibleItems.find((item) => item.id === actionItemId)?.displayName ?? t('library.actionsTitle');

  const folderList = useMemo(
    () =>
      folderOrderedIds
        .map((id) => foldersById[id])
        .filter((folder): folder is NonNullable<typeof folder> => folder != null)
        .map((folder) => ({ id: folder.id, name: folder.name })),
    [folderOrderedIds, foldersById],
  );

  const folderCountLabel = (folderKind: LibraryKind) =>
    folderKind === 'audio'
      ? counts.audio > 0 || searchDraft
        ? t('playerDesign.countAudio', { count: counts.audio })
        : t('playerDesign.folderAudioEmpty')
      : counts.videos === 1
        ? t('playerDesign.countVideosOne')
        : counts.videos > 0 || searchDraft
          ? t('playerDesign.countVideos', { count: counts.videos })
          : t('playerDesign.folderVideosEmpty');

  const openVideos = () => setKind('video');
  const bindings: GuideBindings<18> = {
    f628: { onPress: openFolderVisibility, selected: hiddenFolderCount > 0, value: hiddenFolderCount > 0 ? String(hiddenFolderCount) : undefined },
    f708: {
      onPress: () => {
        onSelectSort('most_played');
        openVideos();
      },
      selected: sort === 'most_played',
    },
    f711: { onPress: () => setDurationOpen(true), selected: durationBucket !== 'any', value: durationBucket === 'any' ? undefined : t(DURATION_LABEL_KEYS[durationBucket]) },
    f732: { onPress: () => setBySeries((on) => !on), selected: bySeries },
    f726: {
      onPress: () => {
        setDeleting(true);
        openVideos();
      },
    },
    f725: { onPress: info('f725', 'playerGuide.otg', { label: 'playerGuide.openAddedFolders', run: () => navigation.push(routePaths.addedFolders) }) },
    xPlaylists: { onPress: () => navigation.push(routePaths.playlists) },
    xNetworkStream: { onPress: () => navigation.push(routePaths.networkStream) },
  };
  const { series } = useMemo(
    () => (bySeries ? groupSeries(itemsOfKind(visibleItems, 'video'), (item) => item.displayName) : { series: [] }),
    [bySeries, visibleItems],
  );
  const seriesList = bySeries ? (
    <View style={{ gap: 8 }}>
      <GuideHeading>{t(guideKey('f732'))}</GuideHeading>
      {series.length === 0 ? <DsText variant="body">{t('playerGuide.seriesNone')}</DsText> : null}
      {series.map((group) => (
        <DsRowGroup key={group.show} testID={`library-series-${group.show}`}>
          <DsRow
            icon="tv"
            title={group.show}
            subtitle={tp('playerGuide.episodesOther', group.items.length)}
            trailing="none"
            onPress={() => setOpenShow((show) => (show === group.show ? null : group.show))}
          />
          {openShow === group.show ? group.items.map((item) => <DsRow key={item.id} icon="play" title={item.displayName} onPress={() => openPlayer(item.id)} />) : null}
        </DsRowGroup>
      ))}
    </View>
  ) : null;

  const header =
    kind == null ? (
      <GuideTopBar screen={18} bindings={bindings} subtitle={subtitle} />
    ) : (
    <View style={{ paddingHorizontal: ds.space.screenX, gap: 10, marginBottom: 10 }}>
      <DsHeader
        title={kind === 'audio' ? t('playerDesign.kindAudio') : t('playerDesign.kindVideos')}
        subtitle={folderCountLabel(kind)}
        onBack={leaveFolder}
        testID="library-header"
      />
      {deleting ? (
        <View style={{ flexDirection: rtl.rowDirection, alignItems: 'center', gap: 10 }} accessibilityLiveRegion="polite">
          <DsText variant="rowSub" style={{ flex: 1 }}>
            {t('playerGuide.deleteHint')}
          </DsText>
          <DsButton label={t('common.done')} variant="secondary" onPress={() => setDeleting(false)} testID="library-delete-done" />
        </View>
      ) : null}
      <LibraryHeaderControls
        inFolder
        kind={kind}
        onSelectKind={setKind}
        onOpenPlaylists={() => navigation.push(routePaths.playlists)}
        onOpenNetwork={() => navigation.push(routePaths.networkStream)}
        searchDraft={searchDraft}
        filter={filter}
        sort={sort}
        viewMode={viewMode}
        quality={quality}
        qualities={qualities}
        controlsDirty={controlsDirty}
        sortSheetVisible={sortSheetVisible}
        qualitySheetVisible={qualitySheetVisible}
        onChangeSearch={onChangeSearch}
        onOpenSort={openSortSheet}
        onCloseSort={closeSortSheet}
        onOpenQuality={openQualitySheet}
        onCloseQuality={closeQualitySheet}
        onSelectFilter={onSelectFilter}
        onSelectSort={onSelectSort}
        onSelectQuality={onSelectQuality}
        onToggleViewMode={onToggleViewMode}
        onReset={onReset}
        durationBucket={durationBucket}
        onSelectDuration={onSelectDuration}
      />
    </View>
  );

  // The Player tab's home: the two folders.
  const folders = (
    <DsRowGroup testID="library-folders">
      <DsRow
        icon="film"
        title={t('playerDesign.kindVideos')}
        subtitle={folderCountLabel('video')}
        trailing="chevron"
        onPress={() => setKind('video')}
        testID="library-folder-video"
      />
      <DsRow
        icon="music"
        title={t('playerDesign.kindAudio')}
        subtitle={folderCountLabel('audio')}
        trailing="chevron"
        onPress={() => setKind('audio')}
        testID="library-folder-audio"
      />
    </DsRowGroup>
  );

  return (
    <DsScreen scroll={false} testID="library-screen">
      {status !== 'ready' || kind == null ? header : null}
      {playlists.selecting ? (
        <LibrarySelectionBar count={playlists.selectedCount} onAdd={playlists.addSelected} onCancel={playlists.cancel} />
      ) : null}

      {infoSheet}
      {privateEntry.dialog}
      <EngineChoiceSheet
        visible={durationOpen}
        title={t(guideKey('f711'))}
        subtitle={t('libraryStats.durationSubtitle')}
        choices={DURATION_BUCKETS.map((value) => ({ value, label: t(DURATION_LABEL_KEYS[value]) }))}
        selected={durationBucket}
        onSelect={(bucket) => {
          onSelectDuration(bucket);
          setDurationOpen(false);
          if (bucket !== 'any') openVideos();
        }}
        onClose={() => setDurationOpen(false)}
        testID="library-duration-sheet"
      />

      <ActionSheetModal
        visible={folderSelectionSheetVisible}
        onClose={closeFolderSelection}
        title="Folders"
        subtitle="Show videos from one folder"
        actions={folderSelectionActions}
        testID="library-folder-selection"
      />

      <ActionSheetModal
        visible={actionSheetVisible}
        onClose={closeItemActions}
        title={actionTitle}
        subtitle={actionSubtitle}
        actions={completedActionsWithThumbnail}
        testID="library-completed-actions"
      />

      <ConfirmModal
        visible={deleteConfirmId != null}
        variant="delete"
        title={t('library.deleteTitle')}
        message={t('library.deleteMessage')}
        confirmLabel={t('library.deleteConfirm')}
        cancelLabel={t('library.deleteCancel')}
        onConfirm={() => {
          void confirmDeleteItem();
        }}
        onCancel={cancelDeleteItem}
        loading={deleteLoading}
        testID="library-delete-dialog"
      />
      <PrivateMoveDialog controller={privateMove} testID="library-private-move" />
      <AddToPlaylistSheet inputs={playlists.sheetInputs} onClose={playlists.closeSheet} onAdded={playlists.onAdded} />
      <LibraryFolderVisibilitySheet
        visible={folderVisibilityVisible}
        folders={folderList}
        excludedFolderIds={excludedFolderIds}
        onClose={closeFolderVisibility}
      />

      {status === 'loading' ? (
        <LibrarySkeleton />
      ) : kind == null && status !== 'error' ? (
        <ScrollView contentContainerStyle={{ paddingHorizontal: ds.space.screenX, paddingTop: 16, paddingBottom: 24, gap: 18 }}>
          {folders}
          {status === 'empty' ? (
            <DsText variant="body" align="center" testID="library-empty-hint">
              {t('library.emptyDescription')}
            </DsText>
          ) : null}
          <GuideGroups screen={18} bindings={bindings} />
          {seriesList}
          <GuideOther
            items={[
              { id: 'library-device-videos', label: t('playerDesign.rowDeviceVideos'), onPress: () => navigation.push(routePaths.deviceVideos) },
              ...(privateEntry.available ? [{ id: 'library-private', label: t('playerGuide.privateFolder'), onPress: privateEntry.open }] : []),
            ]}
          />
          {visibleItems.length > 0 ? <AdBanner /> : null}
        </ScrollView>
      ) : status === 'error' ? (
        <LibraryErrorState
          message={error ?? 'Something went wrong while loading your library.'}
          onRetry={handleRefresh}
          refreshing={refreshing}
        />
      ) : status === 'empty' ? (
        <LibraryEmptyState
          variant="default"
          onActionPress={openDownloads}
          refreshing={refreshing}
          onRefresh={handleRefresh}
        />
      ) : status === 'empty-search' ? (
        <LibraryEmptyState
          variant="search"
          refreshing={refreshing}
          onRefresh={handleRefresh}
        />
      ) : status === 'empty-filter' ? (
        filter === 'recently_watched' ? (
          <EmptyState
            icon="history"
            title={t('library.emptyRecentlyWatchedTitle')}
            description={t('library.emptyRecentlyWatchedDescription')}
          />
        ) : filter === 'favorites' ? (
          <EmptyState
            icon="heart-outline"
            title={t('library.emptyFavoritesTitle')}
            description={t('library.emptyFavoritesDescription')}
          />
        ) : filter === 'folder' ? (
          <EmptyState
            icon="folder-outline"
            title={t('library.emptyFolderTitle')}
            description={t('library.emptyFolderDescription')}
          />
        ) : (
          <LibraryEmptyState
            variant="filter"
            refreshing={refreshing}
            onRefresh={handleRefresh}
          />
        )
      ) : (
        <LibraryList
          items={shownItems}
          viewMode={viewMode}
          refreshing={refreshing}
          onRefresh={handleRefresh}
          onPressItem={playlists.selecting ? playlists.toggle : deleting ? requestDeleteItem : openPlayer}
          onLongPressItem={playlists.selecting ? playlists.toggle : openItemActions}
          selectedIds={playlists.selectedIds}
          listHeaderComponent={header}
          listFooterComponent={shownItems.length > 0 && !deleting && !playlists.selecting ? <AdBanner /> : null}
          listEmptyComponent={
            <EmptyState
              icon={kind === 'audio' ? 'music-note-outline' : 'video-outline'}
              title={kind === 'audio' ? t('playerDesign.emptyAudio') : t('library.emptyTitle')}
              description={kind === 'audio' ? t('playerDesign.emptyAudioHint') : undefined}
            />
          }
        />
      )}
    </DsScreen>
  );
});
