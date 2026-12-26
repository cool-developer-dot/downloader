import { memo } from 'react';

import { DsCard, DsText } from '@/design';
import { GuideScreen, useGuideInfo, type GuideBindings } from '@/guide';
import { useTranslation } from '@/localization';

/**
 * Guide screen 14 "Torrent". VidoraX has no torrent engine in the Google Play build (owner decision, 1.2.0 status
 * sheet): the screen says so first, and every control of the guide opens that same explanation.
 */
export const TorrentScreen = memo(function TorrentScreen() {
  const { t } = useTranslation();
  const { info, sheet } = useGuideInfo();
  const why = (id: string) => ({ onPress: info(id, 'lightTorrent.notInPlayBuild') });
  const bindings: GuideBindings<14> = {
    xFiles: why('xFiles'),
    xPeers: why('xPeers'),
    xTrackers: why('xTrackers'),
    xInfo: why('xInfo'),
    xSeedsLeechers: why('xSeedsLeechers'),
    xShareRatio: why('xShareRatio'),
    xSequentialDownload: why('xSequentialDownload'),
    xDht: why('xDht'),
    xPort: why('xPort'),
    xIpFilter: why('xIpFilter'),
    xProtocolEncryption: why('xProtocolEncryption'),
    xBindToVpn: why('xBindToVpn'),
    xUploadLimit: why('xUploadLimit'),
  };
  return (
    <GuideScreen
      screen={14}
      bindings={bindings}
      testID="downloads-torrent-screen"
      before={
        <DsCard testID="downloads-torrent-notice">
          <DsText variant="body" color="textPrimary">
            {t('lightTorrent.notInPlayBuild')}
          </DsText>
        </DsCard>
      }>
      {sheet}
    </GuideScreen>
  );
});
