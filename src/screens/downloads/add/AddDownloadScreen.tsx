import * as Clipboard from 'expo-clipboard';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';

import { DsButton, DsButtonRow, DsSearchField, DsText, ds } from '@/design';
import { GuideScreen, useGuideInfo, type GuideBindings } from '@/guide';
import { useTranslation } from '@/localization';
import { formatFileSize } from '@/media-detection/utils';
import { navigation, routePaths } from '@/navigation';
import { batchAddPrefill, pickLinksFile } from '@/screens/batch-add';
import { HeadersModal } from '@/screens/downloads/extras/network/HeadersModal';
import { readSavedLogins, useSavedLogins } from '@/downloads/v2/saved-logins';
import { registerQualitySelectionDownloadListener, useQualitySelectionContext } from '@/screens/downloads/quality';
import { selectClipboardMonitor, selectConfirmBeforeStart, useSettingsStore } from '@/store/settings';

import { announce, scanLinkFromQr } from './add-download-actions';
import { SavedLoginsSheet } from './SavedLoginsSheet';

/**
 * Guide screen 11 "Add": one link (checked, then offered in the Video detected sheet), the other ways to add a
 * download (several links, a file of links, magnet, torrent, FTP), sign-in, and how a download starts.
 */
export const AddDownloadScreen = memo(function AddDownloadScreen() {
  const { t } = useTranslation();
  const quality = useQualitySelectionContext();
  const confirmBeforeStart = useSettingsStore(selectConfirmBeforeStart);
  const clipboardMonitor = useSettingsStore(selectClipboardMonitor);
  const [link, setLink] = useState('');
  const [headersOpen, setHeadersOpen] = useState(false);
  const [loginsOpen, setLoginsOpen] = useState(false);
  const logins = useSavedLogins((state) => state.logins.length);
  useEffect(() => void readSavedLogins(), []);
  const { info, sheet } = useGuideInfo();

  // Its download has started (or is already there): the field is ready for the next link.
  useEffect(() => registerQualitySelectionDownloadListener(() => setLink('')), []);

  // The quality selection context checks the link and shows the sheet.
  const submit = useCallback(() => {
    const trimmed = link.trim();
    if (!trimmed) {
      announce(t('lightAddDownload.missingLink'));
      return;
    }
    if (/^magnet:/i.test(trimmed)) {
      announce(t('lightTorrent.notInPlayBuild'));
      return;
    }
    void quality.openWithUrl(trimmed);
  }, [link, quality, t]);

  const paste = useCallback(async () => {
    const text = (await Clipboard.getStringAsync().catch(() => '')).trim();
    if (text) {
      setLink(text);
    } else {
      announce(t('lightAddDownload.clipboardEmpty'));
    }
  }, [t]);

  const scan = useCallback(async () => {
    const text = await scanLinkFromQr();
    if (text) {
      setLink(text);
    }
  }, []);

  const openBatch = useCallback(() => {
    batchAddPrefill.set(link.trim());
    navigation.push(routePaths.batchAdd);
  }, [link]);

  const importLinks = useCallback(async () => {
    const file = await pickLinksFile();
    if (!file) return;
    if ('error' in file) {
      announce(t(file.error === 'too-large' ? 'linkIntake.fileTooLarge' : 'linkIntake.fileUnreadable'));
      return;
    }
    batchAddPrefill.set(file.text);
    navigation.push(routePaths.batchAdd);
  }, [t]);

  const openPlaylist = useCallback(() => {
    batchAddPrefill.set(link.trim());
    navigation.push(routePaths.downloadsPlaylist);
  }, [link]);

  // "~ 23.5 MB" once this link was checked: the size of the quality the sheet selected for it.
  const estimate = useMemo(() => {
    const trimmed = link.trim();
    if (!trimmed || quality.url.trim() !== trimmed) {
      return null;
    }
    const option = quality.selectedOption;
    return formatFileSize(option?.estimatedFileSize ?? (option?.fileSize ? Number(option.fileSize) : null));
  }, [link, quality.selectedOption, quality.url]);

  const bindings: GuideBindings<11> = {
    f292: { onPress: openBatch, hint: t('linkIntake.batchRowHint'), testID: 'add-download-batch' },
    f293: { onPress: () => void importLinks(), testID: 'add-download-import' },
    xMagnet: { onPress: info('xMagnet', 'lightTorrent.notInPlayBuild'), testID: 'add-download-magnet' },
    xTorrent: { onPress: info('xTorrent', 'lightTorrent.notInPlayBuild'), testID: 'add-download-torrent' },
    xFtp: {
      onPress: info('xFtp', 'guideInfo.ftpLinks', { label: 'lightAddDownload.paste', run: () => void paste() }),
      testID: 'add-download-ftp',
    },
    f299: { onPress: () => setHeadersOpen(true), note: t('lightAddDownload.authSub'), testID: 'add-download-auth' },
    f487: { onPress: () => setLoginsOpen(true), value: logins > 0 ? String(logins) : undefined, note: t('downloadSignIn.savedNote'), testID: 'add-download-logins' },
    f515: { onPress: info('f515', 'guideInfo.quickAdd'), testID: 'add-download-quick-add' },
    f479: {
      value: confirmBeforeStart,
      onChange: (value) => useSettingsStore.getState().updateSetting('confirmBeforeStart', value),
      note: t(confirmBeforeStart ? 'lightAddDownload.qualityAskHint' : 'lightAddDownload.qualityBestHint'),
      testID: 'add-download-confirm',
    },
  };

  return (
    <GuideScreen
      screen={11}
      bindings={bindings}
      testID="add-download-screen"
      before={
        <View style={{ gap: ds.space.grid }}>
          <DsSearchField
            icon={null}
            value={link}
            onChangeText={setLink}
            placeholder={t('lightAddDownload.linkPlaceholder')}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            returnKeyType="go"
            onSubmitEditing={submit}
            accessibilityLabel={t('lightAddDownload.linkA11y')}
            actions={link ? [{ icon: 'x', accessibilityLabel: t('common.clearInput'), onPress: () => setLink('') }] : undefined}
            testID="add-download-link"
          />
          <DsButtonRow>
            <DsButton
              label={t('lightAddDownload.paste')}
              variant="secondary"
              icon="clipboard"
              flex
              onPress={() => void paste()}
              accessibilityHint={t('lightAddDownload.pasteHint')}
              testID="add-download-paste"
            />
            <DsButton
              label={t('lightAddDownload.scanQr')}
              variant="secondary"
              icon="qr-code"
              flex
              onPress={() => void scan()}
              accessibilityHint={t('lightAddDownload.scanQrHint')}
              testID="add-download-scan"
            />
          </DsButtonRow>
          <DsButton
            label={t('lightAddDownload.download')}
            icon="download"
            fullWidth
            onPress={submit}
            accessibilityHint={t('lightAddDownload.downloadHint')}
            testID="add-download-submit"
          />
          {estimate ? (
            <DsText variant="rowSub" align="center" testID="add-download-estimate">
              {`${t('lightAddDownload.dataEstimate')}: ${t('lightAddDownload.estimateValue', { size: estimate })}`}
            </DsText>
          ) : null}
        </View>
      }
      other={[
        { id: 'add-download-playlist', label: t('lightAddDownload.chipPlaylist'), note: t('guideNotes.playlistRow'), onPress: openPlaylist },
        {
          id: 'add-download-clipboard-monitor',
          label: t('linkIntake.clipboardSetting'),
          value: clipboardMonitor,
          onChange: (value) => useSettingsStore.getState().updateSetting('clipboardMonitor', value),
        },
      ]}>
      <HeadersModal visible={headersOpen} initialName="Authorization" onClose={() => setHeadersOpen(false)} />
      <SavedLoginsSheet visible={loginsOpen} onClose={() => setLoginsOpen(false)} />
      {sheet}
    </GuideScreen>
  );
});
