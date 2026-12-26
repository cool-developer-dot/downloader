import { router, useLocalSearchParams } from 'expo-router';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';

import { ds, DsCard, DsChip, DsChipRow, DsHeader, DsIconButton, DsRow, DsRowGroup, DsScreen, DsText } from '@/design';
import { moveFilesTo } from '@/files/ops/file-ops';
import { movedCountForms, moveFailedForms } from '@/files/ui/count-wordings';
import { ROOT_FOLDER, useFilesExtra } from '@/files/ui/files-extras';
import { folderVisited } from '@/files/ui/folder-places';
import type { FileEntry, FolderEntry } from '@/files/ui/files-index';
import { useFolderLook } from '@/files/ui/folder-look';
import { folderLookupOf } from '@/files/ui/folder-tree';
import { inSelectionOrder } from '@/files/ui/selection';
import { useSelection } from '@/files/ui/use-selection';
import { applyCustomOrder, moveInOrder } from '@/files/organize/custom-order';
import { useCustomOrderStore } from '@/files/organize/organize-stores';
import { GuideFab, GuideGroups, GuideMenuButton } from '@/guide';
import { useTheme } from '@/hooks/use-theme';
import { translatePlural, useTranslation } from '@/localization';
import { navigation, routePaths } from '@/navigation';
import { useFoldersStore } from '@/store/organization/folders';
import { useAndroidBackHandler } from '@/navigation/hooks';

import { announce, stoppedByReadOnly } from './announce';
import { useBrowseGuide, type SelectMode } from './browse/use-browse-guide';
import { Breadcrumbs } from './components/Breadcrumbs';
import { FileEntriesList } from './components/FileEntriesList';
import { SelectionBar, type SelectedEntry } from './components/SelectionBar';
import { SelectionHeader } from './components/SelectionHeader';
import { useFolderView } from './hooks/use-files-data';
import { useOpenFile } from './hooks/use-open-file';
import { useSelectionMoreActions } from './hooks/use-selection-more';
import { FileActionsSheet } from './FileActionsSheet';
import { backTarget, buildBreadcrumbs, upTarget } from './utils/breadcrumbs';
import { folderListEntries, folderMetaLine, itemCountText } from './utils/file-rows';

function paramOf(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? '';
}

/**
 * Files F1 · #741 Open folder, #742 Back, #743 Up one level (`/files/folder/[id]`): a VidoraX folder's subfolders and
 * files in F2's order and view, under a tappable breadcrumb. One screen walks the whole tree by changing its `id`: a
 * subfolder, a crumb and "Up to {parent}" set it, and header back / Android back go one level up until the Files tab —
 * so C → B → A → Files holds however C was reached. `root` is the top level itself, with the files in no folder. Under
 * the list are the guide's Navigate, Selecting and + menu chips (screen 26), acting on this folder. A folder deleted while open hands the screen to the nearest folder
 * of its path that still exists.
 */
export const FolderScreen = memo(function FolderScreen() {
  const theme = useTheme();
  const { t, rtl, language } = useTranslation();
  const folderNames = useFoldersStore((state) => state.itemsById);
  const params = useLocalSearchParams<{ id?: string | string[]; highlight?: string | string[]; select?: string | string[] }>();
  const folderId = paramOf(params.id);
  const highlightId = paramOf(params.highlight) || undefined;
  const { data, status, refreshing, refresh, reload } = useFolderView(folderId);
  const settings = useFolderLook(folderId);
  const breadcrumbs = useFilesExtra('breadcrumbs');
  const tabs = useFilesExtra('tabs');
  const dragMove = useFilesExtra('dragMove');
  const swipe = useFilesExtra('swipe');
  const plusButton = useFilesExtra('plusButton');
  const itemCount = useFilesExtra('itemCount');
  const folderSize = useFilesExtra('folderSize');
  const [menuFile, setMenuFile] = useState<FileEntry | null>(null);

  const lookup = useMemo(() => folderLookupOf(data.path), [data.path]);
  const crumbs = useMemo(() => buildBreadcrumbs(folderId, lookup, t('filesTab.title')), [folderId, lookup, t]);
  const up = upTarget(folderId, lookup);
  const folder = data.folder;

  // F7 #954: this folder's Custom order (on or off, and its saved order).
  const customOrder = useCustomOrderStore((state) => state.byFolder[folderId]);
  const customOn = customOrder?.enabled === true;
  const entries = useMemo(() => {
    if (!data.listing) {
      return [];
    }
    const folderSizes: Record<string, number> = {};
    for (const [id, stats] of Object.entries(data.statsById)) {
      folderSizes[id] = stats.totalBytes;
    }
    const sorted = folderListEntries(data.listing.folders, data.listing.files, { ...settings, folderSizes });
    if (!customOn) {
      return sorted;
    }
    // Folders stay first in the chosen sort; files follow the saved order, new ones last.
    const files = sorted.filter((entry) => entry.kind === 'file');
    const byId = new Map(files.map((entry) => [entry.kind === 'file' ? entry.file.id : '', entry] as const));
    const order = applyCustomOrder(customOrder?.ids ?? [], [...byId.keys()]);
    return [...sorted.filter((entry) => entry.kind === 'folder'), ...order.map((id) => byId.get(id)!)];
  }, [customOn, customOrder?.ids, data.listing, data.statsById, settings]);
  const shownFiles = useMemo(() => entries.flatMap((entry) => (entry.kind === 'file' ? [entry.file] : [])), [entries]);
  // F4: a long press selects (folders too); the selection bar acts on the selection.
  const keys = useMemo(() => entries.map((entry) => entry.key), [entries]);
  const selection = useSelection(keys);
  const selectedEntries = useMemo<SelectedEntry[]>(
    // In the order they were picked (F5's Number them follows it).
    () => inSelectionOrder(entries, selection.selected),
    [entries, selection.selected],
  );
  const { clear: clearSelection, start: startSelecting, selectAll, invert } = selection;
  const select = useCallback(
    (mode: SelectMode) => {
      if (mode === 'all') selectAll();
      else if (mode === 'invert') invert();
      else startSelecting();
      if (mode === 'drag') announce(t('filesGuide.dragSelectHow'));
    },
    [invert, selectAll, startSelecting, t],
  );
  // A selection button of the Files tab opens this list already selecting, once.
  const wantedSelect = paramOf(params.select) as SelectMode | '';
  const listed = data.listing !== null;
  useEffect(() => {
    if (!wantedSelect || !listed) return;
    router.setParams({ select: '' });
    select(wantedSelect);
  }, [listed, select, wantedSelect]);
  const moreActions = useSelectionMoreActions();
  const openFile = useOpenFile(shownFiles);

  /** Shows another folder in this screen; `null` leaves for the Files tab. */
  const goTo = useCallback((id: string | null) => {
    if (id) {
      router.setParams({ id });
    } else {
      navigation.back();
    }
  }, []);

  const goUp = useCallback(() => goTo(backTarget(folderId, lookup)), [folderId, goTo, lookup]);
  const isRoot = folderId === ROOT_FOLDER;
  const title = isRoot ? t('guide.f746') : (folder?.name ?? crumbs[crumbs.length - 1]!.label);
  const browse = useBrowseGuide({
    folderId,
    folderName: title,
    parent: isRoot ? { id: null } : folder ? { id: folder.parentId ?? ROOT_FOLDER } : null,
    open: goTo,
    select,
    selecting: selection.active,
  });
  const found = isRoot || folder !== null;
  useEffect(() => {
    if (found) folderVisited(folderId);
  }, [folderId, found]);

  // #759 Swipe navigation: between the open tabs; without tabs, a swipe to the right goes up one level.
  const step = useCallback(
    (by: 1 | -1) => {
      const at = tabs.indexOf(folderId);
      const next = at < 0 ? undefined : tabs[at + by];
      if (next) goTo(next);
      else if (by === -1 && at <= 0) goUp();
    },
    [folderId, goTo, goUp, tabs],
  );
  const swiping = useMemo(
    () =>
      Gesture.Pan()
        .enabled(swipe && !selection.active)
        .activeOffsetX([-45, 45])
        .failOffsetY([-18, 18])
        .runOnJS(true)
        .onEnd((event) => {
          if (Math.abs(event.translationX) > 90 && Math.abs(event.translationX) > Math.abs(event.translationY) * 2) step(event.translationX > 0 ? -1 : 1);
        }),
    [selection.active, step, swipe],
  );

  useAndroidBackHandler({
    onBackPress: () => {
      goUp();
      return true;
    },
  });

  // Deleted while open: the nearest folder of its path that still exists, or the Files tab.
  const gone = data.gone;
  useEffect(() => {
    if (gone) {
      announce(t('fileManager.folderGone'));
      goTo(gone.fallbackId);
    }
  }, [gone, goTo, t]);

  const openFolder = useCallback((target: FolderEntry) => goTo(target.id), [goTo]);
  const folderMeta = useCallback((target: FolderEntry) => folderMetaLine(data.statsById[target.id], t, { count: itemCount, size: folderSize }), [data.statsById, folderSize, itemCount, t]);
  const onRefresh = useCallback(() => void refresh(), [refresh]);
  const closeMenu = useCallback(() => setMenuFile(null), []);
  const onChanged = useCallback(() => void reload(), [reload]);
  const fileOrder = useMemo(() => entries.flatMap((entry) => (entry.kind === 'file' ? [entry.file.id] : [])), [entries]);
  // #792 Drag and drop: a file dropped on a folder's row moves there. In a Custom order folder any other drop reorders.
  const dropFile = useCallback(
    (fileId: string, steps: number) => {
      const from = entries.findIndex((entry) => entry.kind === 'file' && entry.file.id === fileId);
      const target = entries[Math.max(0, Math.min(entries.length - 1, from + steps))];
      const moved = entries[from];
      if (dragMove && target?.kind === 'folder' && moved?.kind === 'file') {
        if (stoppedByReadOnly()) return;
        void moveFilesTo([moved.file], target.folder.id, target.folder.name).then((count) => {
          announce(count > 0 ? translatePlural(count, movedCountForms, { folder: target.folder.name }, language) : translatePlural(1, moveFailedForms, undefined, language));
          void reload();
        });
      } else if (customOn) {
        useCustomOrderStore.getState().setOrder(folderId, moveInOrder(fileOrder, fileId, fileOrder.indexOf(fileId) + steps));
      }
    },
    [customOn, dragMove, entries, fileOrder, folderId, language, reload],
  );
  const reorder = useMemo(() => (customOn || dragMove ? { onMoveBy: dropFile } : undefined), [customOn, dragMove, dropFile]);
  const afterBatch = useCallback(() => {
    clearSelection();
    void reload();
  }, [clearSelection, reload]);

  const header = (
    <View style={{ gap: ds.space.stack, paddingBottom: ds.space.stack }}>
      {selection.active ? (
        <SelectionHeader count={selection.count} onClose={selection.clear} onSelectAll={selection.selectAll} onInvert={selection.invert} />
      ) : (
        <DsHeader
          title={title}
          subtitle={data.listing ? itemCountText(entries.length, t) : undefined}
          onBack={goUp}
          action={
            <View style={{ flexDirection: rtl.rowDirection, gap: 8 }}>
              <DsIconButton
                icon="settings"
                accessibilityLabel={t('fileManager.settingsTitle')}
                onPress={() => navigation.push(`${routePaths.filesSettings}?folder=${encodeURIComponent(folderId)}`)}
                testID="files-open-settings"
              />
              <GuideMenuButton screen={26} />
            </View>
          }
        />
      )}
      {tabs.length > 0 ? (
        <DsChipRow>
          {tabs.map((id) => (
            <DsChip key={id} label={id === ROOT_FOLDER ? t('guide.f746') : (folderNames[id]?.name ?? '…')} selected={id === folderId} onPress={() => goTo(id)} testID={`files-tab-${id}`} />
          ))}
        </DsChipRow>
      ) : null}
      {breadcrumbs && !isRoot ? <Breadcrumbs crumbs={crumbs} onPressCrumb={goTo} /> : null}
      {/* F7 #954: this folder keeps its own order (Drag reorder in the settings); a tap goes back to sorting. */}
      {customOn ? (
        <DsChipRow scroll={false}>
          <DsChip label={t('fileManager.customOrder')} selected onPress={() => useCustomOrderStore.getState().setEnabled(folderId, false)} testID="files-folder-custom-order" />
        </DsChipRow>
      ) : null}
      {up ? (
        <DsRowGroup>
          <DsRow
            icon={rtl.isRtl ? 'corner-right-up' : 'corner-left-up'}
            title={t('fileManager.upTo', { name: up.name })}
            accessibilityLabel={t('fileManager.upToA11y', { name: up.name })}
            onPress={() => goTo(up.id)}
            trailing="none"
            testID="files-folder-up"
          />
        </DsRowGroup>
      ) : null}
    </View>
  );

  const empty =
    status === 'error' ? (
      <DsCard testID="files-folder-error">
        <DsText variant="bodyStrong" align="center">
          {t('fileManager.loadFailed')}
        </DsText>
      </DsCard>
    ) : status === 'loading' || !data.listing ? (
      <View style={{ paddingVertical: 24, alignItems: 'center' }}>
        <ActivityIndicator color={theme.colors.primary} accessibilityLabel={t('common.loading')} />
      </View>
    ) : (
      <DsCard testID="files-folder-empty">
        <View style={{ gap: 6, alignItems: 'center', paddingVertical: 8 }}>
          <DsText variant="bodyStrong" align="center">
            {t('fileManager.folderEmpty')}
          </DsText>
          <DsText variant="body" align="center">
            {t('fileManager.folderEmptyHint')}
          </DsText>
        </View>
      </DsCard>
    );

  return (
    <DsScreen scroll={false} edges={['top', 'bottom']} testID="files-folder-screen">
      <GestureDetector gesture={swiping}>
        <View style={{ flex: 1 }} collapsable={false}>
          <FileEntriesList
            entries={entries}
            header={header}
            look={settings}
            footer={
              selection.active ? null : (
                <View style={{ gap: 18, marginTop: 18, paddingBottom: plusButton ? 64 : 0 }}>
                  <GuideGroups screen={26} bindings={browse.bindings} only={['hNavigate', 'hSelectingFiles', 'hPlusMenu']} />
                </View>
              )
            }
            empty={empty}
            folderMeta={folderMeta}
            onPressFile={openFile}
            onMoreFile={setMenuFile}
            onPressFolder={openFolder}
            refreshing={refreshing}
            onRefresh={onRefresh}
            highlightId={highlightId}
            selection={selection}
            reorder={selection.active ? undefined : reorder}
            testID="files-folder-list"
          />
        </View>
      </GestureDetector>
      {plusButton && !selection.active ? <GuideFab label={t('guide.hPlusMenu')} onPress={browse.openPlus} testID="files-plus" /> : null}
      {browse.sheets}
      {selection.active ? <SelectionBar entries={selectedEntries} onDone={afterBatch} moreActions={moreActions} /> : null}
      <FileActionsSheet file={menuFile} onClose={closeMenu} onOpen={openFile} onChanged={onChanged} />
    </DsScreen>
  );
});
