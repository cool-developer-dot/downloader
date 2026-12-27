import { useFocusEffect } from 'expo-router';
import { memo, useCallback, useState } from 'react';
import { Modal } from 'react-native';

import { SheetFrame } from '@/browser/startup/components/SheetFrame';
import { DsHeader, DsRow, DsRowGroup, DsScreen, DsText } from '@/design';
import type { FolderEntry } from '@/files/api';
import { lockFolder, removeFolderLock, useLockedFoldersStore } from '@/files/ui/locked-folders';
import { GuideScreen, useGuideInfo, useGuideSwitches, type GuideBindings } from '@/guide';
import { useTranslation } from '@/localization';
import { navigation, routePaths } from '@/navigation';
import { PrivatePinGate } from '@/screens/private/PrivatePinGate';
import { useAppLockStore } from '@/security/app-lock';
import { useBiometricSwitch } from '@/security/app-lock/use-biometric-switch';
import { cameraAllowed, turnOffWrongPinPhotos, useWrongPinPhotoPrefs } from '@/security/app-lock/wrong-pin-photos';

import { announce } from '../announce';
import { openPrivateFolder } from '../confirm-sensitive';
import { listAllFilesAndFolders } from '../hooks/use-files-data';
import { WrongPinPhotosView } from './WrongPinPhotosView';

/**
 * Guide screen 28 "Lock" (`/files/lock`): the ways to keep files from other people. Private (encrypted) opens with its
 * PIN; Folder Lock and Remove Lock list the folders; the PIN itself is App Lock's.
 */
export const FilesLockScreen = memo(function FilesLockScreen() {
  const { t } = useTranslation();
  const { info, sheet: infoSheet } = useGuideInfo();
  const appLock = useAppLockStore((state) => state.isEnabled);
  const locked = useLockedFoldersStore((state) => state.locked);
  const biometric = useBiometricSwitch();
  const [folders, setFolders] = useState<FolderEntry[]>([]);
  const [list, setList] = useState<'lock' | 'unlock' | null>(null);
  const [unlocking, setUnlocking] = useState<FolderEntry | null>(null);
  const selfie = useWrongPinPhotoPrefs((state) => state.enabled);
  // Behind the PIN: someone who typed it wrong must not find and delete their own photo.
  const [photos, setPhotos] = useState<'pin' | 'open' | null>(null);

  useFocusEffect(
    useCallback(() => {
      let live = true;
      void listAllFilesAndFolders()
        .then((all) => live && setFolders(all.folders))
        .catch(() => undefined);
      // Taken back in Android's settings: the row must not say On.
      void cameraAllowed().then((allowed) => !allowed && turnOffWrongPinPhotos());
      return () => {
        live = false;
      };
    }, []),
  );

  const setUp = () => navigation.push(routePaths.appLockSetup);
  const needsPin = (id: string) => info(id, 'filesGuide.lockNeedsPin', { label: 'privateVault.setUpAppLock', run: setUp });
  const switches = useGuideSwitches({
    f912: { value: biometric.on, onChange: biometric.change, text: t('appLock.biometricSettingHint') },
  });
  const lockedFolders = folders.filter((folder) => locked.includes(folder.id));
  const openFolders = folders.filter((folder) => !locked.includes(folder.id));

  const bindings: GuideBindings<28> = {
    f686: { onPress: () => void openPrivateFolder(), note: t('filesGuide.privatePlayerNote') },
    f908: { onPress: () => void openPrivateFolder(), note: t('filesGuide.vaultNote') },
    f910: { onPress: appLock ? () => setList('lock') : needsPin('f910'), value: lockedFolders.length > 0 ? String(lockedFolders.length) : undefined, note: t('filesGuide.lockFolderNote') },
    f912: appLock && biometric.offered ? switches.row('f912') : { onPress: appLock ? info('f912', 'filesGuide.biometricNone') : needsPin('f912'), value: t('common.off') },
    f913: { onPress: appLock ? () => setPhotos('pin') : needsPin('f913'), value: t(appLock && selfie ? 'common.on' : 'common.off'), note: t('filesGuide.selfieNote') },
    f984: { onPress: () => setList('unlock'), disabled: lockedFolders.length === 0, note: lockedFolders.length === 0 ? t('filesGuide.noneLocked') : undefined },
  };

  const shown = list === 'unlock' ? lockedFolders : openFolders;
  return (
    <GuideScreen screen={28} bindings={bindings} edges={['top', 'bottom']} testID="files-lock-screen">
      {switches.sheet}
      {infoSheet}
      <SheetFrame visible={list !== null} title={t(list === 'unlock' ? 'guide.f984' : 'guide.f910')} onClose={() => setList(null)} testID="files-lock-list">
        <DsText variant="body">{t(list === 'unlock' ? 'filesGuide.unlockPick' : 'filesGuide.lockPick')}</DsText>
        {shown.length > 0 ? (
          <DsRowGroup>
            {shown.map((folder) => (
              <DsRow
                key={folder.id}
                icon={list === 'unlock' ? 'lock' : 'folder'}
                title={folder.name}
                trailing="none"
                onPress={() => {
                  setList(null);
                  if (list === 'unlock') {
                    setUnlocking(folder);
                  } else {
                    lockFolder(folder.id);
                    announce(t('filesGuide.folderLocked', { name: folder.name }));
                  }
                }}
                testID={`files-lock-folder-${folder.id}`}
              />
            ))}
          </DsRowGroup>
        ) : (
          <DsText variant="body">{t('filesGuide.noFolders')}</DsText>
        )}
      </SheetFrame>
      <Modal visible={photos !== null} animationType="slide" onRequestClose={() => setPhotos(null)}>
        <DsScreen scroll={photos === 'open'} edges={['top', 'bottom']} testID="files-lock-photos" fixedHeader={<DsHeader title={t('guide.f913')} onBack={() => setPhotos(null)} />}>
          {photos === 'open' ? (
            <WrongPinPhotosView />
          ) : (
            <PrivatePinGate title={t('guide.f913')} subtitle={t('privateVault.pinTitle')} showDataLossNotice={false} onVerified={() => setPhotos('open')} />
          )}
        </DsScreen>
      </Modal>
      <Modal visible={unlocking !== null} animationType="slide" onRequestClose={() => setUnlocking(null)}>
        <DsScreen scroll={false} edges={['top', 'bottom']} testID="files-lock-remove" fixedHeader={<DsHeader title={t('guide.f984')} onBack={() => setUnlocking(null)} />}>
          {unlocking ? (
            <PrivatePinGate
              title={unlocking.name}
              subtitle={t('filesGuide.unlockEnter')}
              showDataLossNotice={false}
              onVerified={() => {
                removeFolderLock(unlocking.id);
                announce(t('filesGuide.folderUnlocked', { name: unlocking.name }));
                setUnlocking(null);
              }}
            />
          ) : null}
        </DsScreen>
      </Modal>
    </GuideScreen>
  );
});
