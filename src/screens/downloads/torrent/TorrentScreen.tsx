import { memo, useCallback } from 'react';
import { ToastAndroid, View } from 'react-native';

import { DsCard, DsChip, DsChipRow, DsHeader, DsIcon, DsProgressBar, DsRow, DsRowGroup, DsScreen, DsText } from '@/design';
import { useTranslation } from '@/localization';
import { navigation, routePaths } from '@/navigation';

/**
 * Design 14 "Torrent". VidoraX has no torrent engine (left out of the Google Play build, see the 1.2.0 status sheet):
 * the screen says so first, then the frame's card, chips and rows as drawn, every value "—" and every control saying
 * it is not available.
 */
export const TorrentScreen = memo(function TorrentScreen() {
  const { t, rtl } = useTranslation();
  // Owner decision (1.2.0 status sheet): no torrent engine in the Google Play build. Every control says so.
  const notYet = useCallback(() => ToastAndroid.show(t('lightTorrent.notInPlayBuild'), ToastAndroid.LONG), [t]);
  const goBack = useCallback(() => navigation.back(), []);
  const openSettings = useCallback(() => navigation.push(routePaths.downloadSettings), []);
  const noop = useCallback(() => notYet(), [notYet]);

  return (
    <DsScreen testID="downloads-torrent-screen">
      <DsHeader
        title={t('lightTorrent.title')}
        subtitle={t('lightTorrent.noTorrent')}
        onBack={goBack}
        action={{ icon: 'settings', accessibilityLabel: t('lightDetails.settingsA11y'), onPress: openSettings }}
      />
      {/* Torrents are left out of the Google Play build on purpose: said plainly, before the drawn layout. */}
      <DsText variant="body" accessibilityLiveRegion="polite" testID="downloads-torrent-notice">
        {t('lightTorrent.notInPlayBuild')}
      </DsText>
      <DsCard testID="downloads-torrent-card">
        <DsProgressBar progress={0} accessibilityLabel={t('lightTorrent.progressA11y')} />
        <View style={{ flexDirection: rtl.rowDirection, alignItems: 'center', justifyContent: 'space-between', marginTop: 12 }}>
          <View style={{ flexDirection: rtl.rowDirection, alignItems: 'center', gap: 6 }}>
            <DsIcon name="download" size={16} color="textSecondary" accessibilityLabel={t('lightTorrent.downA11y')} />
            <DsText variant="rowSub">{t('lightTorrent.none')}</DsText>
          </View>
          <View style={{ flexDirection: rtl.rowDirection, alignItems: 'center', gap: 6 }}>
            <DsIcon name="upload" size={16} color="textSecondary" accessibilityLabel={t('lightTorrent.upA11y')} />
            <DsText variant="rowSub">{`${t('lightTorrent.none')} · ${t('lightTorrent.ratio', { ratio: t('lightTorrent.none') })}`}</DsText>
          </View>
        </View>
      </DsCard>
      <DsChipRow>
        <DsChip label={t('lightTorrent.files')} onPress={notYet} />
        <DsChip label={t('lightTorrent.peers')} selected onPress={notYet} />
        <DsChip label={t('lightTorrent.trackers')} onPress={notYet} />
        <DsChip label={t('lightTorrent.info')} onPress={notYet} />
      </DsChipRow>
      <DsRowGroup>
        <DsRow icon="users" title={t('lightTorrent.seedsLeechers')} subtitle={t('lightTorrent.seedsValue')} onPress={notYet} testID="downloads-torrent-seeds" />
        <DsRow icon="globe" title={t('lightTorrent.dhtPortIpFilter')} onPress={notYet} testID="downloads-torrent-dht" />
        <DsRow icon="lock" title={t('lightTorrent.protocolEncryption')} toggle={{ value: false, onValueChange: noop }} testID="downloads-torrent-encryption" />
        <DsRow icon="shield" title={t('lightTorrent.bindToVpn')} toggle={{ value: false, onValueChange: noop }} testID="downloads-torrent-vpn" />
        <DsRow icon="link" title={t('lightTorrent.sequentialDownload')} toggle={{ value: false, onValueChange: noop }} testID="downloads-torrent-sequential" />
        <DsRow icon="upload" title={t('lightTorrent.uploadLimit')} onPress={notYet} testID="downloads-torrent-upload" />
      </DsRowGroup>
    </DsScreen>
  );
});
