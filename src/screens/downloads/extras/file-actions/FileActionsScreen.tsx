import { useLocalSearchParams } from 'expo-router';
import { memo, useCallback, useState } from 'react';

import { AppModal } from '@/components/modals/AppModal';
import { canSaveCopyAs } from '@/downloads/cloud/cloud-port';
import { completedActionErrorMessageKey } from '@/downloads/completed-file/action-errors';
import { fileIntegrity } from '@/downloads/v2/file-integrity';
import { showInFolderTarget } from '@/downloads/v2/save-location';
import { useExternalCopiesStore } from '@/downloads/v2/save-location-store';
import { showItemInFolder } from '@/downloads/v2/show-in-folder';
import { GuideScreen, useGuideInfo, useGuideSwitches, type GuideBindings } from '@/guide';
import { useTranslation, type TranslationKey } from '@/localization';
import { navigation, openPlayer, routePaths } from '@/navigation';
import { canMoveToPrivate } from '@/private-vault/move-to-private.runtime';
import { isRemoteControlAvailable, sendToComputer, useRemoteStore } from '@/remote/remote-control';
import { DownloadCloudSaveAction } from '@/screens/downloads/components/DownloadCloudSaveAction';
import { DownloadDeleteDialog } from '@/screens/downloads/components/DownloadDeleteDialog';
import { requestDelete as requestFilesDelete } from '@/files/trash/useDeleteWithUndo';
import { downloadsDeleteRoute, wasDeleted } from '@/files/ui/delete-door';
import { isConfirmBeforeDeleteOn } from '@/files/ui/files-view-settings';
import { DownloadIntegritySection } from '@/screens/downloads/components/DownloadIntegritySection';
import { PrivateMoveDialog } from '@/screens/private/PrivateMoveDialog';
import { usePrivateMove } from '@/screens/private/usePrivateMove';
import { useDownloadsStore } from '@/store/downloads';
import { selectAfterDownloadAction, useSettingsStore } from '@/store/settings';

import { toast } from '../shared/toast';
import { useNotYet } from '../shared/use-not-yet';

import { RenameModal } from './RenameModal';
import { openRemoteControl } from '@/screens/settings/feature-enable/open-remote-control';

function resolveIdParam(raw: string | string[] | undefined): string {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (typeof value !== 'string' || !value.trim()) {
    return '';
  }
  try {
    return decodeURIComponent(value.trim());
  } catch {
    return value.trim();
  }
}

/**
 * Guide screen 45 "File actions" for one download (`?id=`): the "Show in folder" button of finished downloads (#398),
 * Extract archive (#407), checksum (H20 #409), Lock file (Private, #459), Open after download (#156), Share, Send to
 * device (#511) and Save to cloud (#512); then Play, open its folder, Rename and Delete.
 */
export const FileActionsScreen = memo(function FileActionsScreen() {
  const { t } = useTranslation();
  const notYet = useNotYet();
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const id = resolveIdParam(params.id);
  const item = useDownloadsStore((s) => (id ? (s.engineRowsById[id] ?? s.itemsById[id] ?? null) : null));
  const completed = item?.status === 'COMPLETED';
  const [checksumOpen, setChecksumOpen] = useState(false);
  const [cloudOpen, setCloudOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const onMoved = useCallback(() => navigation.back(), []);
  const privateMove = usePrivateMove(onMoved);

  const requireCompleted = useCallback((): boolean => {
    if (!item) {
      toast(t('lightFileActions.missing'));
      return false;
    }
    if (!completed) {
      toast(t('lightFileActions.notCompleted'));
      return false;
    }
    return true;
  }, [completed, item, t]);

  const play = useCallback(() => {
    if (requireCompleted()) {
      openPlayer(id);
    }
  }, [id, requireCompleted]);

  const showInFolder = useCallback(() => {
    if (!requireCompleted()) {
      return;
    }
    if (!showInFolderTarget(useExternalCopiesStore.getState().records[id])) {
      toast(t('lightFileActions.noFolderCopy'));
      return;
    }
    void showItemInFolder(id);
  }, [id, requireCompleted, t]);

  const share = useCallback(async () => {
    if (!requireCompleted()) {
      return;
    }
    try {
      const { shareCompletedFile } = await import('@/downloads/completed-file/action-service');
      const result = await shareCompletedFile(id);
      if (!result.ok) {
        toast(t(completedActionErrorMessageKey(result.error.code) as TranslationKey));
      }
    } catch {
      toast(t('files.unavailable'));
    }
  }, [id, requireCompleted, t]);

  const lock = useCallback(() => {
    if (!requireCompleted()) {
      return;
    }
    if (!canMoveToPrivate(id)) {
      toast(t('lightDetails.privateEngineOnly'));
      return;
    }
    void privateMove.request(id);
  }, [id, privateMove, requireCompleted, t]);

  const verify = useCallback(() => {
    if (!requireCompleted()) {
      return;
    }
    if (!fileIntegrity()) {
      toast(t('fileIntegrity.unavailable'));
      return;
    }
    setChecksumOpen(true);
  }, [requireCompleted, t]);

  const confirmDelete = useCallback(async () => {
    setDeleting(true);
    try {
      const ok = await useDownloadsStore.getState().remove(id);
      setDeleteOpen(false);
      if (ok) {
        navigation.back();
      }
    } catch {
      setDeleteOpen(false);
    } finally {
      setDeleting(false);
    }
  }, [id]);

  const requestDelete = useCallback(() => {
    if (!item) {
      toast(t('lightFileActions.missing'));
      return;
    }
    // Files F8 (Faran, 2026-11-28): a finished download's file goes through the door into the Recycle bin, with F2's
    // Confirm before delete and Undo, like every other delete.
    if (downloadsDeleteRoute(item.status) === 'door') {
      requestFilesDelete({
        ids: [id],
        source: 'downloads',
        name: item.title || item.fileName || undefined,
        onDone: (result) => {
          if (wasDeleted(result, id)) navigation.back();
        },
      });
      return;
    }
    // Files F2 #800: with Confirm before delete off, no "Delete from VidoraX?".
    if (!isConfirmBeforeDeleteOn()) {
      void confirmDelete();
      return;
    }
    setDeleteOpen(true);
  }, [confirmDelete, id, item, t]);

  // P6 #511: the video (and its page) to "Sent from phone" in the Web UI on the computer.
  const sendToDevice = useCallback(() => {
    if (!requireCompleted()) {
      return;
    }
    if (!isRemoteControlAvailable()) {
      notYet();
      return;
    }
    void sendToComputer({ url: item?.sourceUrl ?? null, title: item?.title || item?.fileName || id, downloadId: id }).then((sent) => {
      // Queued, but Remote control is off: open the screen where it is turned on (feature-enable).
      if (sent && !useRemoteStore.getState().status.running) openRemoteControl();
    });
  }, [id, item?.fileName, item?.sourceUrl, item?.title, notYet, requireCompleted]);

  // #512: Android's save screen, where the user's cloud apps appear.
  const openCloud = useCallback(() => {
    if (!requireCompleted()) {
      return;
    }
    if (!canSaveCopyAs()) {
      notYet();
      return;
    }
    setCloudOpen(true);
  }, [notYet, requireCompleted]);

  const subtitle = item?.fileName?.trim() || item?.title?.trim() || undefined;

  const update = useSettingsStore.getState().updateSetting;
  const folderButton = useSettingsStore((state) => state.showInFolderButton);
  const afterDownload = useSettingsStore(selectAfterDownloadAction);
  const { info, sheet: infoSheet } = useGuideInfo();
  const switches = useGuideSwitches({
    f156: {
      value: afterDownload === 'play',
      onChange: (value) => update('afterDownloadAction', value ? 'play' : 'none'),
      text: t('afterDownload.playHint'),
    },
  });
  const missing = () => toast(t('lightFileActions.missing'));

  const bindings: GuideBindings<45> = {
    f398: { value: folderButton, onChange: (value) => update('showInFolderButton', value), note: t('guideNotes.showInFolder'), testID: 'file-actions-folder-button' },
    f407: {
      onPress: info('f407', 'guideInfo.extractArchive', { label: 'guideNotes.openArchives', run: () => navigation.push(routePaths.filesArchives) }),
      testID: 'file-actions-archive',
    },
    f409: { onPress: verify, value: t('lightFileActions.sha256'), testID: 'file-actions-checksum' },
    f413: { onPress: lock, note: t('guideNotes.lockFile'), testID: 'file-actions-lock' },
    f156: { ...switches.row('f156'), testID: 'file-actions-open-after' },
    xShare: { onPress: () => void share(), testID: 'file-actions-share' },
    xSendToDevice: { onPress: sendToDevice, note: t('remoteControl.sendToComputer'), testID: 'file-actions-device' },
    xSaveToCloud: { onPress: openCloud, testID: 'file-actions-cloud' },
  };

  return (
    <GuideScreen
      screen={45}
      bindings={bindings}
      subtitle={subtitle}
      testID="file-actions-screen"
      other={[
        { id: 'file-actions-play', label: t('common.play'), onPress: play },
        { id: 'file-actions-folder', label: t('guideNotes.openFolderNow'), onPress: showInFolder },
        { id: 'file-actions-rename', label: t('common.rename'), onPress: () => (item ? setRenameOpen(true) : missing()) },
        { id: 'file-actions-delete', label: t('common.delete'), onPress: requestDelete },
      ]}>
      <AppModal visible={cloudOpen} onClose={() => setCloudOpen(false)} title={t('lightFileActions.saveToCloud')} testID="file-actions-cloud-modal">
        <DownloadCloudSaveAction id={id} />
      </AppModal>
      <AppModal visible={checksumOpen} onClose={() => setChecksumOpen(false)} title={t('fileIntegrity.checksumTitle')} testID="file-actions-checksum-modal">
        <DownloadIntegritySection id={id} status="COMPLETED" />
      </AppModal>
      <RenameModal visible={renameOpen} id={id} onClose={() => setRenameOpen(false)} />
      <DownloadDeleteDialog
        visible={deleteOpen}
        loading={deleting}
        mode={completed ? 'remove' : 'delete'}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setDeleteOpen(false)}
        testID="file-actions-delete-dialog"
      />
      <PrivateMoveDialog controller={privateMove} testID="file-actions-private-move" />
      {switches.sheet}
      {infoSheet}
    </GuideScreen>
  );
});
