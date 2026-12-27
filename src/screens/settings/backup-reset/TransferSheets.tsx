import * as Clipboard from 'expo-clipboard';
import { memo, useEffect, useState } from 'react';
import { View } from 'react-native';

import type { FtpStatus } from '@modules/vidorax-media/src/VidoraRemote.types';

import { SheetFrame } from '@/browser/startup/components/SheetFrame';
import { Switch } from '@/components/inputs/Switch';
import { DsButton, DsText } from '@/design';
import { useTranslation, type TranslationKey } from '@/localization';
import { refreshFtp, startFtp, stopFtp, useFtpStore } from '@/remote/ftp-server';
import { announce } from '@/screens/files/announce';
import { formatBytesLabel } from '@/storage-manager/utils/format-bytes';

const LOOK_MS = 1000;
const STOPPED: Partial<Record<NonNullable<FtpStatus['stopReason']>, TranslationKey>> = {
  idle: 'settingsGuide.ftpStoppedIdle',
  wifi_lost: 'settingsGuide.ftpStoppedWifi',
  background: 'settingsGuide.ftpStoppedAway',
};

/** The status, looked at every second while the sheet is open. */
function useFtp(visible: boolean): FtpStatus {
  useEffect(() => {
    if (!visible) return;
    void refreshFtp();
    const timer = setInterval(() => void refreshFtp(), LOOK_MS);
    return () => clearInterval(timer);
  }, [visible]);
  return useFtpStore((state) => state.status);
}

const Line = memo(function Line({ label, value, testID }: { label: string; value: string; testID: string }) {
  return (
    <View style={{ gap: 2 }}>
      <DsText variant="rowSub">{label}</DsText>
      <DsText variant="bodyStrong" selectable style={{ writingDirection: 'ltr' }} testID={testID}>
        {value}
      </DsText>
    </View>
  );
});

/** #887 FTP Server: the switch, then the address, name and password to type on the computer. */
export const FtpSheet = memo(function FtpSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const status = useFtp(visible);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<TranslationKey | null>(null);
  const stopped = !status.running && status.stopReason ? STOPPED[status.stopReason] : undefined;

  const toggle = (on: boolean) => {
    setBusy(true);
    setProblem(null);
    void (on ? startFtp() : stopFtp())
      .catch((error: unknown) =>
        setProblem((error as { code?: string } | null)?.code === 'ERR_NO_WIFI' ? 'settingsGuide.ftpNoWifi' : 'settingsGuide.ftpFailed'),
      )
      .finally(() => setBusy(false));
  };
  const copy = async () => {
    if (!status.url) return;
    await Clipboard.setStringAsync(status.url);
    announce(t('remoteControl.addressCopied'));
  };

  return (
    <SheetFrame visible={visible} title={t('guide.f887')} onClose={onClose} testID="ftp-sheet">
      <View style={{ gap: 14 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <DsText variant="body" style={{ flex: 1 }}>
            {t('settingsGuide.ftpText')}
          </DsText>
          <Switch value={status.running} onValueChange={toggle} disabled={busy} accessibilityLabel={t('guide.f887')} testID="ftp-switch" />
        </View>
        {problem || stopped ? (
          <DsText variant="rowSub" color={problem ? 'danger' : undefined} testID="ftp-problem">
            {t((problem ?? stopped)!)}
          </DsText>
        ) : null}
        {status.running && status.url ? (
          <>
            <Line label={t('settingsGuide.ftpAddress')} value={status.url} testID="ftp-address" />
            <View style={{ flexDirection: 'row', gap: 32 }}>
              <Line label={t('settingsGuide.ftpName')} value={status.user ?? ''} testID="ftp-user" />
              <Line label={t('settingsGuide.ftpPassword')} value={status.password ?? ''} testID="ftp-password" />
            </View>
            <DsButton label={t('remoteControl.copyAddress')} variant="secondary" onPress={() => void copy()} testID="ftp-copy" />
            <DsText variant="rowSub" testID="ftp-state">
              {t('settingsGuide.ftpState', { files: status.files, computers: status.computers })}
            </DsText>
            <Sending status={status} />
            <DsText variant="rowSub">{t('settingsGuide.ftpHow')}</DsText>
          </>
        ) : null}
        <DsText variant="rowSub">{t('settingsGuide.ftpSafe')}</DsText>
      </View>
    </SheetFrame>
  );
});

/** What is being sent now, each file with how much of it is done, and how fast. */
const Sending = memo(function Sending({ status }: { status: FtpStatus }) {
  const { t } = useTranslation();
  const size = (bytes: number) => formatBytesLabel(bytes) ?? '0 B';
  if (status.sending.length === 0) return null;
  return (
    <View style={{ gap: 8 }} testID="transfer-sending">
      <DsText variant="title" testID="transfer-speed">
        {t('settingsGuide.speedNow', { speed: size(status.speedBps) })}
      </DsText>
      {status.sending.map((item, index) => (
        <View key={`${index}-${item.name}`} style={{ gap: 2 }}>
          <DsText variant="body" numberOfLines={1}>
            {item.name}
          </DsText>
          <DsText variant="rowSub">
            {t('settingsGuide.speedFile', {
              sent: size(item.sent),
              size: size(item.size),
              percent: item.size > 0 ? Math.min(100, Math.floor((item.sent / item.size) * 100)) : 100,
            })}
          </DsText>
        </View>
      ))}
    </View>
  );
});

/** #889 Transfer Speed: how fast files leave this phone, over the FTP server or VidoraX's page on the Wi-Fi. */
export const SpeedSheet = memo(function SpeedSheet({ visible, onClose, onFtp }: { visible: boolean; onClose: () => void; onFtp: () => void }) {
  const { t } = useTranslation();
  const status = useFtp(visible);
  return (
    <SheetFrame visible={visible} title={t('guide.f889')} onClose={onClose} testID="speed-sheet">
      <View style={{ gap: 14 }}>
        {status.sending.length > 0 ? <Sending status={status} /> : <DsText variant="body">{t('settingsGuide.speedNone')}</DsText>}
        {status.bytesSent > 0 ? (
          <DsText variant="rowSub" testID="speed-total">
            {t('settingsGuide.speedTotal', { size: formatBytesLabel(status.bytesSent) ?? '0 B', count: status.filesSent })}
          </DsText>
        ) : null}
        <DsText variant="rowSub">{t('settingsGuide.speedWhere')}</DsText>
        {status.running ? null : <DsButton label={t('guide.f887')} variant="secondary" onPress={onFtp} testID="speed-ftp" />}
      </View>
    </SheetFrame>
  );
});
