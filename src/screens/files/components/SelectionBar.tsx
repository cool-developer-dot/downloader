import { memo, useCallback, useMemo, useState } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { ActionSheetItem } from '@/components/bottom-sheets/ActionSheet';
import { ActionSheetModal } from '@/components/bottom-sheets/ActionSheetModal';
import { Pressable } from '@/components/base/Pressable';
import { ds, DsIcon, DsText, type DsIconName } from '@/design';
import { confirmLibraryFileAction } from '@/downloads/safety/file-safety-dialog';
import { getV2Engine } from '@/downloads/v2/engine-port';
import { handOverLocalFiles, moveFilesTo, saveFilesTo, shareAnyFile } from '@/files/ops/file-ops';
import { isLocalFileId } from '@/files/local/local-files';
import { batchActionsFor, type BatchAction, type BatchItem } from '@/files/ui/batch-actions';
import { requestDelete } from '@/files/trash/useDeleteWithUndo';
import { isSystemDownloadId } from '@/files/system-downloads/system-downloads';
import { movedCountForms, moveFailedForms } from '@/files/ui/count-wordings';
import { fileLabel } from '@/files/ui/file-fields';
import { useFilesExtra } from '@/files/ui/files-extras';
import { isLibraryFileId, libraryFilesOnly } from '@/files/ui/library-files';
import { filesCapabilities, listFolder, moveFolder, type FileEntry, type FolderEntry } from '@/files/ui/files-source';
import { useTheme } from '@/hooks/use-theme';
import { translatePlural, useTranslation, type TranslationKey } from '@/localization';
import { canMoveToPrivate } from '@/private-vault/move-to-private.runtime';
import { AddToPlaylistSheet } from '@/screens/playlists/components/AddToPlaylistSheet';
import type { PlaylistItemInput } from '@/storage/repositories/playlists.repository';

import { announce, announceShare, stoppedByReadOnly } from '../announce';
import { NewFolderDialog } from './NewFolderDialog';
import { PrivateBatchMoveDialog } from './PrivateBatchMoveDialog';
import { SelectionMoreHost } from './SelectionMoreHost';

/** A selected row: a file or a folder. */
export type SelectedEntry = { kind: 'file'; file: FileEntry } | { kind: 'folder'; folder: FolderEntry };

/** What later packages put in More ⋮ (F5 Rename, F7 Tag, Color and Hide). `done` leaves selection mode and reloads. */
export type MoreAction = {
  id: string;
  label: string;
  /** Whether it can do anything with this selection; the menu leaves it out when not. */
  works: (entries: readonly SelectedEntry[]) => boolean;
  onPress: (entries: readonly SelectedEntry[], done: () => void) => void;
};

export type SelectionBarProps = {
  entries: readonly SelectedEntry[];
  /** After an action: leave selection mode and reload. */
  onDone: () => void;
  moreActions?: readonly MoreAction[];
  testID?: string;
};

/** What Read-only mode stops. */
const CHANGES: readonly BatchAction[] = ['move', 'delete', 'move-to-private'];

const BUTTONS: { action: BatchAction; icon: DsIconName; label: TranslationKey }[] = [
  { action: 'move', icon: 'folder-open', label: 'fileManager.batchMove' },
  { action: 'share', icon: 'share-2', label: 'common.share' },
  { action: 'delete', icon: 'trash-2', label: 'common.delete' },
  { action: 'add-to-playlist', icon: 'list', label: 'fileManager.batchPlaylist' },
  { action: 'move-to-private', icon: 'lock', label: 'fileManager.batchPrivate' },
  { action: 'more', icon: 'ellipsis-vertical', label: 'fileManager.batchMore' },
];

/**
 * Files F4: the bar at the bottom while selecting — Move to folder (with "New folder here"), Share (all the files in
 * one share sheet; hidden while a folder is selected), Delete (the app's delete; Confirm before delete applies; it
 * goes to the bin once F8 lands), Add to playlist (only when every item can play), Move to Private (one confirm, then
 * one file after another through the existing move), and More ⋮ when a later package fills it.
 */
export const SelectionBar = memo(function SelectionBar({ entries, onDone, moreActions = [], testID = 'files-selection-bar' }: SelectionBarProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { t, rtl, language } = useTranslation();
  const files = useMemo(() => entries.flatMap((entry) => (entry.kind === 'file' ? [entry.file] : [])), [entries]);
  const folders = useMemo(() => entries.flatMap((entry) => (entry.kind === 'folder' ? [entry.folder] : [])), [entries]);
  // Files the browser handed to Android's DownloadManager only delete here; moving, sharing in one sheet, playlists and
  // Private are for VidoraX's own library files.
  const libraryFiles = useMemo(() => libraryFilesOnly(files), [files]);
  const items = useMemo<BatchItem[]>(
    () =>
      entries.map((entry) =>
        entry.kind === 'folder'
          ? { kind: 'folder', id: entry.folder.id }
          : {
              kind: 'file',
              id: entry.file.id,
              type: entry.file.fileType,
              canMoveToPrivate: isLibraryFileId(entry.file.id) && canMoveToPrivate(entry.file.id),
              systemDownload: isSystemDownloadId(entry.file.id),
              localFile: isLocalFileId(entry.file.id),
            },
      ),
    [entries],
  );
  // F12: moving a folder only once nested folders are live.
  const states = batchActionsFor(items, { moreItems: moreActions.length, nestedFolders: filesCapabilities.nestedFolders });

  const [folderPicker, setFolderPicker] = useState<FolderEntry[] | null>(null);
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [playlistInputs, setPlaylistInputs] = useState<PlaylistItemInput[] | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const quickShareBar = useFilesExtra('quickShareBar');
  const [privateFiles, setPrivateFiles] = useState<readonly FileEntry[] | null>(null);

  const moveTo = useCallback(
    async (folderId: string | null, folderName: string) => {
      setFolderPicker(null);
      let moved = await moveFilesTo(files, folderId, folderName);
      // F12: the selected folders too, once nested folders are live (a folder can't go into itself or too deep).
      const movingFolders = filesCapabilities.nestedFolders ? folders : [];
      for (const folder of movingFolders) {
        try {
          await moveFolder(folder.id, folderId);
          moved += 1;
        } catch {
          // counted below
        }
      }
      const total = files.length + movingFolders.length;
      announce(translatePlural(moved, movedCountForms, { folder: folderName }, language));
      if (moved < total) announce(translatePlural(total - moved, moveFailedForms, undefined, language));
      onDone();
    },
    [files, folders, language, onDone],
  );

  const deleteNow = useCallback(() => {
    // F8: one door for every delete — F2's Confirm before delete, the bin, and the Undo bar.
    requestDelete({
      ids: files.map((file) => file.id),
      source: 'batch',
      name: files.length === 1 ? fileLabel(files[0]!) : undefined,
      onDone: () => {
        if (files.length < entries.length) announce(t('fileManager.foldersNotDeleted'));
        onDone();
      },
    });
  }, [entries.length, files, onDone, t]);

  const share = useCallback(async () => {
    if (files.length === 1) {
      const result = await shareAnyFile(files[0]!);
      announceShare(result, t);
      if (result === 'shared' || result === 'saved') onDone();
      return;
    }
    const engine = getV2Engine();
    const ids: string[] = [];
    for (const file of libraryFiles) {
      // P8 #461: the warning for a file that isn't what its name says, before it leaves the app.
      if (await confirmLibraryFileAction(file.id, 'share', fileLabel(file))) ids.push(file.id);
    }
    const made = files.filter((file) => isLocalFileId(file.id));
    if (ids.length + made.length === 0) return;
    try {
      if (ids.length > 0) {
        if (!engine) throw new Error('unavailable');
        await engine.share(ids);
      }
      // Files made in VidoraX go in a share sheet of their own (or to a folder, on a build that can't share them).
      if (made.length > 0 && !(await handOverLocalFiles(made, true)) && (await saveFilesTo(made, null)) !== false) announceShare('saved', t);
      onDone();
    } catch {
      announce(t('files.shareFailed'));
    }
  }, [files, libraryFiles, onDone, t]);

  const run = useCallback(
    (action: BatchAction) => {
      if (CHANGES.includes(action) && stoppedByReadOnly()) return;
      switch (action) {
        case 'move':
          // A folder being moved is never offered as where it goes.
          void listFolder(null).then((listing) => setFolderPicker(listing.folders.filter((folder) => !folders.some((moving) => moving.id === folder.id))));
          return;
        case 'share':
          void share();
          return;
        case 'delete':
          deleteNow();
          return;
        case 'add-to-playlist':
          setPlaylistInputs(libraryFiles.map((file) => ({ mediaId: file.id, title: file.displayName || fileLabel(file), fileName: file.fileName, durationSeconds: null })));
          return;
        case 'move-to-private':
          setPrivateFiles(libraryFiles);
          return;
        case 'more':
          setMoreOpen(true);
          return;
        default:
          return;
      }
    },
    [deleteNow, folders, libraryFiles, share],
  );

  const pickerActions = useMemo<ActionSheetItem[]>(
    () =>
      folderPicker
        ? [
            { id: 'none', label: t('fileManager.moveNoFolder'), onPress: () => void moveTo(null, t('fileManager.moveNoFolder')) },
            ...folderPicker.map((folder) => ({ id: folder.id, label: folder.name, onPress: () => void moveTo(folder.id, folder.name) })),
            {
              id: 'new-folder',
              label: t('fileManager.newFolderHere'),
              onPress: () => {
                setFolderPicker(null);
                setNewFolderOpen(true);
              },
            },
          ]
        : [],
    [folderPicker, moveTo, t],
  );

  const moreSheet = useMemo<ActionSheetItem[]>(
    () =>
      [
        // #975 off: Share stays one tap further, in here.
        ...(quickShareBar || !states.share.visible ? [] : [{ id: 'share', label: t('common.share'), onPress: () => void share() }]),
        ...moreActions.filter((more) => more.works(entries)).map((more) => ({ id: more.id, label: more.label, onPress: () => more.onPress(entries, onDone) })),
      ].map((item) => ({
        ...item,
        onPress: () => {
          setMoreOpen(false);
          item.onPress();
        },
      })),
    [entries, moreActions, onDone, quickShareBar, share, states.share.visible, t],
  );

  return (
    <>
      <View
        testID={testID}
        accessibilityLabel={t('fileManager.batchBar')}
        style={{
          flexDirection: rtl.rowDirection,
          justifyContent: 'space-around',
          paddingTop: 8,
          paddingBottom: Math.max(insets.bottom, 8),
          paddingHorizontal: ds.space.screenX,
          backgroundColor: theme.colors.card,
          borderTopWidth: 1,
          borderTopColor: theme.colors.cardBorder,
        }}>
        {BUTTONS.filter((button) => states[button.action].visible && (button.action !== 'share' || quickShareBar)).map((button) => {
          const enabled = states[button.action].enabled;
          return (
            <Pressable
              key={button.action}
              onPress={() => run(button.action)}
              disabled={!enabled}
              accessibilityRole="button"
              accessibilityLabel={t(button.label)}
              accessibilityState={{ disabled: !enabled }}
              testID={`${testID}-${button.action}`}
              style={{ alignItems: 'center', gap: 3, minWidth: 52, paddingVertical: 4, opacity: enabled ? 1 : 0.4 }}>
              <DsIcon name={button.icon} size={20} color={button.action === 'delete' ? 'primary' : 'textPrimary'} strokeWidth={1.8} />
              <DsText variant="rowSub" numberOfLines={1}>
                {t(button.label)}
              </DsText>
            </Pressable>
          );
        })}
      </View>

      <ActionSheetModal visible={folderPicker !== null} onClose={() => setFolderPicker(null)} title={t('downloads.moveToFolder')} actions={pickerActions} testID={`${testID}-move`} />
      <NewFolderDialog
        visible={newFolderOpen}
        onClose={() => setNewFolderOpen(false)}
        onCreated={(folder) => void moveTo(folder.id, folder.name)}
      />
      <AddToPlaylistSheet inputs={playlistInputs} onClose={() => setPlaylistInputs(null)} onAdded={onDone} />
      <ActionSheetModal visible={moreOpen} onClose={() => setMoreOpen(false)} actions={moreSheet} testID={`${testID}-more`} />
      <SelectionMoreHost />
      <PrivateBatchMoveDialog
        files={privateFiles}
        onClose={() => setPrivateFiles(null)}
        onDone={() => {
          setPrivateFiles(null);
          onDone();
        }}
      />
    </>
  );
});
