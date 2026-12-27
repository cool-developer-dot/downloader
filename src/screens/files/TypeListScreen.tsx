import { useLocalSearchParams } from 'expo-router';
import { memo, useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { ds, DsCard, DsHeader, DsScreen, DsText } from '@/design';
import { fileBytes } from '@/files/ui/file-fields';
import type { FileEntry } from '@/files/ui/files-source';
import { useFilesViewSettings } from '@/files/ui/files-view-settings';
import { inSelectionOrder } from '@/files/ui/selection';
import { useSelection } from '@/files/ui/use-selection';
import { useTheme } from '@/hooks/use-theme';
import { useTranslation } from '@/localization';
import { navigation } from '@/navigation';
import { listLocalPlaybackSummaries } from '@/playback/hooks';

import { FileEntriesList } from './components/FileEntriesList';
import { SelectionBar, type SelectedEntry } from './components/SelectionBar';
import { SelectionHeader } from './components/SelectionHeader';
import { useAllFiles } from './hooks/use-files-data';
import { useFilesSettingsAction } from './hooks/use-files-settings-action';
import { useOpenFile } from './hooks/use-open-file';
import { useSelectionMoreActions } from './hooks/use-selection-more';
import { FileActionsSheet } from './FileActionsSheet';
import { fileCountText, fileEntryOf, folderListEntries, formatFileBytes } from './utils/file-rows';
import { isTileType, tileLabelKey } from './utils/type-tiles';
import { recentFiles } from '@/files/ui/recent-files';
import { inCollection, isSmartCollection } from '@/files/ui/smart-collections';
import { useItemTagsStore } from '@/library/item-organize-store';
import { SMART_LABELS } from './browse/use-browse-guide';

function paramOf(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? '';
}

const noFolderMeta = () => '';
const noFolderPress = () => undefined;

/**
 * Files F1 · #753 Categories: one type tile's files (`/files/type/[type]`) — exactly the library files `fileTypeOf()`
 * gives that type, from every folder, in F2's order and view. A tap opens the file; ⋮ opens its menu; ⚙ opens File
 * manager settings.
 */
export const TypeListScreen = memo(function TypeListScreen() {
  const theme = useTheme();
  const { t } = useTranslation();
  const params = useLocalSearchParams<{ type?: string | string[]; highlight?: string | string[]; sort?: string | string[] }>();
  const type = paramOf(params.type);
  const highlightId = paramOf(params.highlight) || undefined;
  // F9: the Storage page opens a type's list biggest first (`?sort=size`).
  const bySize = paramOf(params.sort) === 'size';
  const { data: allFiles, status, refreshing, refresh, reload } = useAllFiles();
  const settings = useFilesViewSettings();
  const settingsAction = useFilesSettingsAction();
  const tagsById = useItemTagsStore((state) => state.tagsById);
  const [menuFile, setMenuFile] = useState<FileEntry | null>(null);

  const entries = useMemo(() => {
    if (type === 'recent') {
      // #752: the last 30 days, newest first (its own order, whatever the list settings sort by).
      return recentFiles(allFiles, Date.now()).map(fileEntryOf);
    }
    if (isSmartCollection(type)) {
      const now = Date.now();
      const watched = new Set(type === 'unwatched' ? listLocalPlaybackSummaries().filter((seen) => seen.completed).map((seen) => seen.mediaId) : []);
      const inIt = allFiles.filter((file) =>
        inCollection(type, file, { bytes: fileBytes(file), tagged: (tagsById[file.id]?.length ?? 0) > 0, watched: watched.has(file.id), now }),
      );
      return folderListEntries([], inIt, type === 'large' ? { ...settings, sortKey: 'size', sortDirection: 'desc' } : settings);
    }
    if (!isTileType(type) && type !== 'other') {
      return [];
    }
    const ofType = allFiles.filter((file) => file.fileType === type);
    return folderListEntries([], ofType, bySize ? { ...settings, sortKey: 'size', sortDirection: 'desc' } : settings);
  }, [allFiles, bySize, settings, tagsById, type]);
  const files = useMemo(() => entries.flatMap((entry) => (entry.kind === 'file' ? [entry.file] : [])), [entries]);
  // F4: a long press selects; the selection bar acts on the selected files.
  const keys = useMemo(() => entries.map((entry) => entry.key), [entries]);
  const selection = useSelection(keys);
  const selectedEntries = useMemo<SelectedEntry[]>(
    // In the order they were picked (F5's Number them follows it).
    () => inSelectionOrder(entries, selection.selected),
    [entries, selection.selected],
  );
  const { clear: clearSelection } = selection;
  const moreActions = useSelectionMoreActions();
  const afterBatch = useCallback(() => {
    clearSelection();
    void reload();
  }, [clearSelection, reload]);

  const openFile = useOpenFile(files);
  const onRefresh = useCallback(() => void refresh(), [refresh]);
  const closeMenu = useCallback(() => setMenuFile(null), []);
  const onChanged = useCallback(() => void reload(), [reload]);

  const totalBytes = files.reduce((sum, file) => sum + fileBytes(file), 0);
  const subtitle = [fileCountText(files.length, t), totalBytes > 0 ? formatFileBytes(totalBytes) : null].filter(Boolean).join(' · ');

  return (
    <DsScreen scroll={false} edges={['top', 'bottom']} testID="files-type-screen">
      <FileEntriesList
        entries={entries}
        header={
          <View style={{ paddingBottom: ds.space.stack }}>
            {selection.active ? (
              <SelectionHeader count={selection.count} onClose={selection.clear} onSelectAll={selection.selectAll} onInvert={selection.invert} />
            ) : (
              <DsHeader
                title={
                  isTileType(type)
                    ? t(tileLabelKey(type))
                    : type === 'other'
                      ? t('fileManager.otherTitle')
                      : type === 'recent'
                        ? t('fileManager.recentTitle')
                        : isSmartCollection(type)
                          ? t(SMART_LABELS[type])
                        : t('filesTab.title')
                }
                subtitle={status === 'ready' ? subtitle : undefined}
                onBack={() => navigation.back()}
                action={settingsAction}
              />
            )}
          </View>
        }
        empty={
          status === 'loading' ? (
            <View style={{ paddingVertical: 24, alignItems: 'center' }}>
              <ActivityIndicator color={theme.colors.primary} accessibilityLabel={t('common.loading')} />
            </View>
          ) : (
            <DsCard testID="files-type-empty">
              <View style={{ gap: 6, alignItems: 'center', paddingVertical: 8 }}>
                <DsText variant="bodyStrong" align="center">
                  {status === 'error' ? t('fileManager.loadFailed') : t('fileManager.typeEmpty')}
                </DsText>
                {status === 'error' ? null : (
                  <DsText variant="body" align="center">
                    {t('fileManager.typeEmptyHint')}
                  </DsText>
                )}
              </View>
            </DsCard>
          )
        }
        folderMeta={noFolderMeta}
        onPressFile={openFile}
        onMoreFile={setMenuFile}
        onPressFolder={noFolderPress}
        refreshing={refreshing}
        onRefresh={onRefresh}
        highlightId={highlightId}
        selection={selection}
        testID="files-type-list"
      />
      {selection.active ? <SelectionBar entries={selectedEntries} onDone={afterBatch} moreActions={moreActions} /> : null}
      <FileActionsSheet file={menuFile} onClose={closeMenu} onOpen={openFile} onChanged={onChanged} />
    </DsScreen>
  );
});
