import { useFocusEffect } from 'expo-router';
import { memo, useCallback, useState } from 'react';
import { View } from 'react-native';

import { SectionSheet } from '@/browser/settings-screens/SectionSheet';
import type { ActionSheetItem } from '@/components/bottom-sheets/ActionSheet';
import { ActionSheetModal } from '@/components/bottom-sheets/ActionSheetModal';
import { ConfirmModal } from '@/components/modals/ConfirmModal';
import { DsCard, DsText } from '@/design';
import type { FileEntry } from '@/files/api';
import { createZip } from '@/files/archive/archive-runtime';
import { shareAnyFile } from '@/files/ops/file-ops';
import { logOperation } from '@/files/ops/history';
import { fileLabel } from '@/files/ui/file-fields';
import { isLibraryFileId } from '@/files/ui/library-files';
import { filesExtras, ROOT_FOLDER } from '@/files/ui/files-extras';
import { GuideScreen, useGuideInfo, useGuideSwitches, type GuideBindings, type GuideExtra } from '@/guide';
import { intlLocaleForLanguage, useTranslation } from '@/localization';
import { navigation, routePaths } from '@/navigation';
import { refreshFtp, useFtpStore } from '@/remote/ftp-server';
import { sendToComputer } from '@/remote/remote-control';
import { useQueueBackup } from '@/screens/download-history/useQueueBackup';
import { announce, announceShare } from '@/screens/files/announce';
import { pickFile, pickFolder } from '@/screens/files/ask';
import { listAllFiles } from '@/screens/files/hooks/use-files-data';
import type { TextExportResult } from '@/utils/text-file-export';
import type { SectionName } from '@/backup/backup-format';

import { CloudSettingsSection } from '../download-settings/CloudSettingsSection';
import { openRemoteControl } from '../feature-enable/open-remote-control';
import { backUpNow, backUpToCard, saveBackupParts, setBackupPlan, shareNewestBackup, useBackupPlan, useLastBackupStore } from './backup-now';
import { backupIsDue } from './backup-plan';
import { BackupPreviewModal } from './BackupPreviewModal';
import { lastBackupLabel } from './backup-screen-model';
import { useBrowserData } from './use-browser-data';
import { FtpSheet, SpeedSheet } from './TransferSheets';
import { useFullBackup } from './useFullBackup';
import { useSettingsBackupReset } from './useSettingsBackupReset';

const PLAYER_PARTS: readonly SectionName[] = ['preferences', 'playlists', 'videoBookmarks', 'playStats'];
const DAY = 24 * 60 * 60 * 1000;
const onComputer = (file: FileEntry) => isLibraryFileId(file.id);

/**
 * Guide screen 62 "Backup & sync": the Last backup card, then Backup, Download queue, Sync and Send / transfer. Every
 * backup is a file in a folder the user chooses and is read back by the same Restore, whichever part it holds; sending
 * goes through Android's own share sheet, VidoraX's page on the Wi-Fi (Remote control) or the phone's own FTP server.
 * Nothing goes to a server of ours.
 */
export const BackupScreen = memo(function BackupScreen() {
  const { t, language } = useTranslation();
  const backup = useFullBackup();
  const settings = useSettingsBackupReset();
  const browser = useBrowserData();
  const queue = useQueueBackup();
  const plan = useBackupPlan((state) => state);
  const last = useLastBackupStore((state) => state.last);
  const { info, sheet: infoSheet } = useGuideInfo();
  const [busy, setBusy] = useState(false);
  const [menu, setMenu] = useState<{ title: string; actions: ActionSheetItem[] } | null>(null);
  const [cloud, setCloud] = useState(false);
  const [transfer, setTransfer] = useState<'ftp' | 'speed' | null>(null);
  const ftpOn = useFtpStore((state) => state.status.running);
  useFocusEffect(useCallback(() => void refreshFtp(), []));
  // Android can take the folder back (a card taken out, a folder removed): say so instead of failing quietly every week.
  const [missed] = useState(() => backupIsDue(useBackupPlan.getState(), Date.now() - DAY));
  const lastLabel = lastBackupLabel(last, new Date(), intlLocaleForLanguage(language));
  const waiting = busy || backup.busy !== null || browser.busy !== null || queue.busy !== null || Boolean(settings.busy);

  const switches = useGuideSwitches({
    f933: {
      value: plan.onlyChanges,
      onChange: (onlyChanges) => setBackupPlan({ onlyChanges }),
      text: t('settingsGuide.incrementalText'),
    },
  });

  const run = (work: () => Promise<void>) => () => {
    if (waiting) return;
    setBusy(true);
    void work()
      .catch(() => announce(t('fileManager.backupFailed')))
      .finally(() => setBusy(false));
  };
  const backUp = async () => {
    const result = await backUpNow({ onlyChanges: plan.onlyChanges });
    if (result === 'saved') announce(t('fileManager.backupSaved'));
    else if (result === 'unchanged') announce(t('settingsGuide.backupUnchanged'));
    else if (result === 'failed') announce(t('fileManager.backupFailed'));
    return result;
  };
  const setWeekly = (on: boolean) => {
    if (!on || last?.folderUri) setBackupPlan({ weekly: on });
    // The weekly backup needs a folder to write to: the first backup asks for it.
    else run(async () => void ((await backUp()) === 'saved' && setBackupPlan({ weekly: true })))();
  };
  const toCard = async () => {
    const result = await backUpToCard();
    if (result === 'saved') announce(t('settingsGuide.cardSaved'));
    else if (result === 'phone') announce(t('settingsGuide.cardPhone'));
    else if (result === 'failed') announce(t('fileManager.backupFailed'));
  };
  const sendNewest = async () => {
    const result = await shareNewestBackup(t('fileManager.backupShareTitle'));
    if (result === 'too-large') announce(t('fileManager.backupTooBigToShare'));
    else if (result === 'shared-without-history') announce(t('settingsGuide.sentWithoutHistory'));
    else if (result === 'failed') announce(t('fileManager.backupFailed'));
  };

  const announceSaved = (result: TextExportResult) => {
    if (result === 'saved') announce(t('fileManager.backupSaved'));
    else if (result === 'shared') announce(t('privacyBackup.backupShared'));
    else if (result === 'failed') announce(t('fileManager.backupFailed'));
  };
  const saveOrRestore = (title: string, save: () => void, restore: () => void) => () => {
    const item = (id: string, label: string, work: () => void): ActionSheetItem => ({
      id,
      label,
      onPress: () => {
        setMenu(null);
        work();
      },
    });
    setMenu({ title, actions: [item('backup', t('fileManager.backupNow'), save), item('restore', t('fileManager.backupRestore'), restore)] });
  };
  const partOf = (title: string, names: readonly SectionName[], fileName: string) =>
    saveOrRestore(title, run(async () => announceSaved(await saveBackupParts(names, fileName, title))), backup.pickRestore);

  const withQueue = (work: () => void) => () => (queue.exportCount > 0 ? work() : announce(t('queueBackup.exportNothing')));

  /** Bluetooth, Wi-Fi Direct (Quick Share) and e-mail are choices of Android's share sheet. */
  const shareFile = (title: string) => async () => {
    const file = await pickFile({ title });
    if (!file) return;
    const result = await shareAnyFile(file);
    if (result === 'shared') logOperation('send', fileLabel(file));
    announceShare(result, t);
  };
  /** VidoraX's page on the Wi-Fi or the hotspot: the other device opens it and downloads the file. */
  const shareOnWifi = (title: string) => async () => {
    const file = await pickFile({ title, filter: onComputer });
    if (!file) return;
    if (!(await sendToComputer({ url: null, title: fileLabel(file), downloadId: file.id }))) return;
    logOperation('send', fileLabel(file));
    openRemoteControl();
  };
  const shareFolder = async () => {
    const folder = await pickFolder(t('guide.f893'));
    if (!folder) return;
    const all = await listAllFiles();
    const files = all.filter((file) => file.folderId === folder.id);
    if (files.length === 0) {
      announce(t('filesGuide.folderEmpty'));
      return;
    }
    const made = await createZip(files, { name: `${folder.name}.zip`, folderId: folder.id, taken: files.map(fileLabel), level: filesExtras().zipLevel });
    const zip = (await listAllFiles()).find((file) => file.id === made.id);
    if (!zip) return;
    const result = await shareAnyFile(zip);
    if (result === 'shared') logOperation('send', folder.name, files.length);
    announceShare(result, t);
  };
  const share = (id: 'f883' | 'f884' | 'f892') => ({ onPress: run(shareFile(t(`guide.${id}`))) });

  const guestNote = browser.guest ? t('browserProfiles.guestBannerHint') : undefined;
  const bindings: GuideBindings<62> = {
    f930: { onPress: run(async () => void (await backUp())), note: t('fileManager.backupIncludes') },
    f931: { value: plan.weekly, onChange: setWeekly, note: t(missed && plan.lastRun > 0 && plan.weekly ? 'settingsGuide.weeklyMissed' : 'settingsGuide.weekly') },
    f932: { onPress: backup.pickRestore, note: t('settingsGuide.restoreNote') },
    f933: switches.row('f933'),
    f934: { onPress: run(toCard), note: t('settingsGuide.cardNote') },
    f936: { onPress: partOf(t('fileManager.sectionTitle'), ['files'], 'file-manager'), note: t('settingsGuide.onlyFiles') },
    f471: { onPress: saveOrRestore(t('fileManager.backupSettings'), settings.exportSettings, settings.importSettings), note: t('settingsGuide.onlySettings') },
    f462: { onPress: withQueue(queue.backUpQueue), note: t('settingsGuide.queueNote') },
    f209: { onPress: saveOrRestore(t('guide.f209'), browser.backup, browser.pickRestore), note: guestNote ?? t('settingsGuide.onlyBrowser'), disabled: browser.guest },
    f210: { onPress: browser.exportData, note: guestNote ?? t('browserProfiles.exportDataHint', { name: browser.activeName }), disabled: browser.guest },
    f700: { onPress: partOf(t('settings.playerSection'), PLAYER_PARTS, 'player'), note: t('settingsGuide.onlyPlayer') },
    f502: { onPress: withQueue(queue.exportQueue), note: queue.exportCount > 0 ? t('queueBackup.exportHint', { count: queue.exportCount }) : t('queueBackup.exportNothing') },
    f503: { onPress: queue.importQueue, note: t('queueBackup.importHint') },
    f956: { onPress: () => navigation.push({ pathname: routePaths.filesTwoFolders, params: { sync: '1', left: ROOT_FOLDER } }), note: t('settingsGuide.folderSyncNote') },
    xCrossDeviceSync: { onPress: run(sendNewest), note: t('fileManager.backupSendSub') },
    xAutoUpload: { onPress: () => setCloud(true), note: t('settingsGuide.uploadNote') },
    f883: share('f883'),
    f884: share('f884'),
    f885: { onPress: info('f885', 'settingsGuide.hotspotText', { label: 'settingsGuide.pickAFile', run: run(shareOnWifi(t('guide.f885'))) }) },
    f886: { onPress: openRemoteControl },
    f887: { onPress: () => setTransfer('ftp'), selected: ftpOn },
    f888: { onPress: run(shareOnWifi(t('guide.f888'))) },
    f889: { onPress: () => setTransfer('speed') },
    f890: { onPress: () => navigation.push(routePaths.filesLog) },
    f892: share('f892'),
    f893: { onPress: run(shareFolder) },
    f894: { onPress: () => navigation.push(routePaths.addedFolders) },
  };
  const other: GuideExtra[] = [{ id: 'backup-export', icon: 'upload', label: t('fileManager.backupExport'), note: t('fileManager.backupExportSub'), control: 'button', onPress: backup.exportAll }];
  const summary = queue.summary;

  return (
    <GuideScreen
      screen={62}
      bindings={bindings}
      other={other}
      testID="backup-screen"
      before={
        <DsCard testID="backup-last">
          <View style={{ gap: 4 }}>
            <DsText variant="bodyStrong">{t('fileManager.backupLast')}</DsText>
            <DsText variant="rowSub">{t(lastLabel.key, lastLabel.params)}</DsText>
          </View>
        </DsCard>
      }>
      {switches.sheet}
      {infoSheet}
      {browser.sheet}
      <BackupPreviewModal preview={backup.pending?.preview ?? null} onChoose={backup.chooseMode} onCancel={backup.cancelRestore} testID="backup-preview" />
      <ActionSheetModal visible={menu != null} onClose={() => setMenu(null)} title={menu?.title} actions={menu?.actions ?? []} cancelLabel={t('common.cancel')} testID="backup-menu" />
      <SectionSheet visible={cloud} title={t('guide.xAutoUpload')} onClose={() => setCloud(false)} testID="backup-cloud-sheet">
        <CloudSettingsSection index={0} />
      </SectionSheet>
      <FtpSheet visible={transfer === 'ftp'} onClose={() => setTransfer(null)} />
      <SpeedSheet visible={transfer === 'speed'} onClose={() => setTransfer(null)} onFtp={() => setTransfer('ftp')} />
      <ConfirmModal
        visible={summary != null}
        variant={summary?.fileError ? 'error' : 'success'}
        title={summary?.fileError ? t('queueBackup.importFailedTitle') : t('queueBackup.summaryTitle')}
        message={
          summary?.fileError ??
          (summary ? t('queueBackup.summary', { added: summary.added.length, duplicates: summary.duplicates, refused: summary.refused, invalid: summary.invalid }) : '')
        }
        confirmLabel={t('common.ok')}
        cancelLabel={t('common.close')}
        onConfirm={() => {
          const restored = (summary?.added.length ?? 0) > 0;
          queue.dismissSummary();
          // The restored pages wait there to be opened again.
          if (restored) navigation.push(routePaths.downloadHistory);
        }}
        onCancel={queue.dismissSummary}
        testID="backup-queue-summary"
      />
    </GuideScreen>
  );
});
