import { memo, useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { AppModal } from '@/components/modals/AppModal';
import { DsButton, DsText } from '@/design';
import { moveFailedForms } from '@/files/ui/count-wordings';
import { fileBytes, fileLabel } from '@/files/ui/file-fields';
import type { FileEntry } from '@/files/ui/files-index';
import { formatFileSize } from '@/media-detection/utils/format';
import { translatePlural, useTranslation } from '@/localization';
import { navigation, routePaths } from '@/navigation';
import { galleryRemovalSummaryKey, removeGalleryCopyAfterMove, type GalleryRemovalOutcome } from '@/private-vault/gallery-copy';
import { moveLibraryItemToPrivate, removableGalleryCopies } from '@/private-vault/move-to-private.runtime';
import { vaultSealedLength } from '@/private-vault/vault-format';
import { usePrivateVaultPrefs } from '@/private-vault/vault-prefs-store';
import { useAppLockStore } from '@/security/app-lock';
import { PrivateCheckbox } from '@/screens/private/PrivateCheckbox';

import { announce, stoppedByReadOnly } from '../announce';

export type PrivateBatchMoveDialogProps = {
  /** The files to move; null when closed. */
  files: readonly FileEntry[] | null;
  onClose: () => void;
  /** After the moves. */
  onDone: () => void;
};

/**
 * Files F4: Move to Private for a selection — one confirm for the batch (the very first move still needs "I
 * understand"), then each file through the existing move (`moveLibraryItemToPrivate`: encrypt, remove the original
 * through the app's delete path, forget its history), one after another. Without App Lock it offers the setup.
 */
export const PrivateBatchMoveDialog = memo(function PrivateBatchMoveDialog({ files, onClose, onDone }: PrivateBatchMoveDialogProps) {
  const { t, language } = useTranslation();
  const acknowledged = usePrivateVaultPrefs((s) => s.dataLossAcknowledged);
  const appLockEnabled = useAppLockStore((s) => s.isEnabled);
  const [understood, setUnderstood] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [gallery, setGallery] = useState<Record<string, string>>({});
  const [removeGallery, setRemoveGallery] = useState(false);
  const count = files?.length ?? 0;
  const galleryCount = Object.keys(gallery).length;
  const space = formatFileSize((files ?? []).reduce((sum, file) => sum + vaultSealedLength(fileBytes(file)), 0)) ?? '';

  // Which of them the phone's Gallery shows too: Private can't hide those copies, so removing them is offered.
  useEffect(() => {
    if (!files) return undefined;
    let live = true;
    void removableGalleryCopies(files.map((file) => file.id)).then((copies) => {
      if (live) setGallery(copies);
    });
    return () => {
      live = false;
      setGallery({});
      setRemoveGallery(false);
    };
  }, [files]);

  const close = useCallback(() => {
    if (progress) return;
    setUnderstood(false);
    onClose();
  }, [onClose, progress]);

  const move = useCallback(async () => {
    if (!files || stoppedByReadOnly()) return;
    const prefs = usePrivateVaultPrefs.getState();
    if (!prefs.dataLossAcknowledged) {
      if (!understood) return;
      prefs.acknowledgeDataLoss();
    }
    let moved = 0;
    const copies: GalleryRemovalOutcome[] = [];
    for (let index = 0; index < files.length; index += 1) {
      setProgress({ done: index + 1, total: files.length });
      const result = await moveLibraryItemToPrivate(files[index]!.id).catch(() => ({ ok: false as const }));
      if (!result.ok) continue;
      moved += 1;
      const copy = removeGallery ? gallery[files[index]!.id] : undefined;
      if (copy) copies.push(await removeGalleryCopyAfterMove(copy));
    }
    setProgress(null);
    setUnderstood(false);
    if (moved > 0) announce(t('privateVault.moved'));
    if (moved < files.length) announce(translatePlural(files.length - moved, moveFailedForms, undefined, language));
    const copiesNote = galleryRemovalSummaryKey(copies);
    if (copiesNote) announce(t(copiesNote));
    onDone();
  }, [files, gallery, language, onDone, removeGallery, t, understood]);

  return (
    <AppModal visible={files !== null} onClose={close} title={count > 1 ? t('fileManager.addFilesConfirmTitle', { count }) : t('privateVault.moveTitle')} showCloseButton={!progress} testID="files-private-batch">
      {!appLockEnabled ? (
        <View style={{ gap: 12 }}>
          <DsText variant="body">{t('privateVault.needsAppLockMessage')}</DsText>
          <DsButton
            label={t('privateVault.setUpAppLock')}
            onPress={() => {
              close();
              navigation.push(routePaths.appLockSetup);
            }}
            fullWidth
          />
        </View>
      ) : progress ? (
        <View style={{ alignItems: 'center', gap: 10, paddingVertical: 8 }}>
          <ActivityIndicator />
          <DsText variant="body" accessibilityLiveRegion="polite">
            {t('fileManager.privateQueue', { count: progress.total - progress.done + 1 })}
          </DsText>
        </View>
      ) : (
        <View style={{ gap: 12 }}>
          <DsText variant="body">
            {files?.length === 1
              ? t('privateVault.moveMessage', { title: fileLabel(files[0]!), size: space })
              : t('fileManager.addFilesConfirmMessage', { size: space })}
          </DsText>
          {galleryCount > 0 ? (
            <View style={{ gap: 10 }}>
              <DsText variant="body">{t(galleryCount === 1 ? 'privateVault.moveGalleryNote' : 'privateVault.moveGalleryNoteMany')}</DsText>
              <PrivateCheckbox
                checked={removeGallery}
                onToggle={() => setRemoveGallery((value) => !value)}
                label={t(galleryCount === 1 ? 'privateVault.removeGalleryCopy' : 'privateVault.removeGalleryCopyMany')}
                testID="files-private-batch-remove-gallery"
              />
            </View>
          ) : null}
          <DsText variant="body">{t('privateVault.dataLossCompact')}</DsText>
          {acknowledged ? null : (
            <PrivateCheckbox checked={understood} onToggle={() => setUnderstood((value) => !value)} label={t('privateVault.dataLossAcknowledge')} />
          )}
          {/* One above the other: side by side "Move to Private" was cut off. */}
          <View style={{ gap: 8 }}>
            <DsButton label={t('privateVault.moveConfirm')} onPress={() => void move()} disabled={!acknowledged && !understood} fullWidth testID="files-private-batch-move" />
            <DsButton label={t('common.cancel')} variant="secondary" onPress={close} fullWidth />
          </View>
        </View>
      )}
    </AppModal>
  );
});
