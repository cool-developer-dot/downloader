import { memo, useCallback, useEffect, useState } from 'react';

import { GuideScreen, useGuideInfo, useGuideSwitches, type GuideBindings } from '@/guide';
import { ensureNetworkHeadersHydrated, useNetworkOptionsStore } from '@/downloads/v2/network-options-store';
import { multiNetworkForEngine } from '@/downloads/v2/sources';
import { useTranslation } from '@/localization';
import { isRemoteControlAvailable, refreshRemoteState, setAllowOtherApps, useRemoteStore } from '@/remote/remote-control';
import { openRemoteControl } from '@/screens/settings/feature-enable/open-remote-control';
import { selectMultiNetwork, selectWifiOnly, useSettingsStore } from '@/store/settings';

import { useNotYet } from '../shared/use-not-yet';

import { toast } from '../shared/toast';

import { HeadersModal } from './HeadersModal';
import { UserAgentModal } from './UserAgentModal';

/**
 * Guide screen 44 "Network & remote": the request options (H15: user agent, headers, Referer), Wi-Fi and mobile data
 * together (#446), Remote control & Web UI, the extension bridge and the automation API (P6). Certificates are always
 * checked, IPv6 is used whenever the network has it and VidoraX has no proxy of its own: those rows say so.
 */
export const NetworkScreen = memo(function NetworkScreen() {
  const { t } = useTranslation();
  const notYet = useNotYet();
  const [headersFor, setHeadersFor] = useState<'headers' | 'referer' | null>(null);
  const userAgentMode = useNetworkOptionsStore((s) => s.userAgentMode);
  const headers = useNetworkOptionsStore((s) => s.headers);
  const [agentOpen, setAgentOpen] = useState(false);
  const multiNetwork = useSettingsStore(selectMultiNetwork);
  const wifiOnly = useSettingsStore(selectWifiOnly);
  const remoteAvailable = isRemoteControlAvailable();
  const remoteStatus = useRemoteStore((state) => state.status);
  const allowOtherApps = useRemoteStore((state) => state.allowOtherApps);

  useEffect(() => {
    void ensureNetworkHeadersHydrated();
    if (remoteAvailable) void refreshRemoteState().catch(() => undefined);
  }, [remoteAvailable]);

  const openRemote = useCallback(() => (remoteAvailable ? openRemoteControl() : notYet()), [notYet, remoteAvailable]);

  const { info, sheet: infoSheet } = useGuideInfo();
  const switches = useGuideSwitches({
    xMultiNetworkDownload: {
      value: multiNetworkForEngine(multiNetwork, wifiOnly),
      onChange: (value) => useSettingsStore.getState().updateSetting('multiNetwork', value),
      text: wifiOnly ? t('downloadSources.multiNetworkWifiOnly') : t('downloadSources.multiNetworkHint'),
      disabled: wifiOnly,
    },
    f499: {
      value: allowOtherApps,
      onChange: (value) => void setAllowOtherApps(value),
      text: t('remoteControl.allowAppsHint'),
    },
  });
  const hasReferer = headers.some((header) => header.name.toLowerCase() === 'referer');
  const remoteLine = remoteStatus.running && remoteStatus.url ? remoteStatus.url : t('common.off');

  const bindings: GuideBindings<44> = {
    f441: { onPress: info('f441', 'lightNetwork.proxyReason'), testID: 'network-proxy' },
    f442: { onPress: info('f442', 'lightNetwork.proxyReason'), testID: 'network-socks' },
    f443: {
      onPress: () => setAgentOpen(true),
      value: userAgentMode === 'custom' ? t('networkOptions.custom') : t('networkOptions.automatic'),
      testID: 'network-user-agent',
    },
    f444: { onPress: () => setHeadersFor('headers'), value: headers.length > 0 ? String(headers.length) : t('guideNotes.noneSet'), testID: 'network-headers' },
    f301: { onPress: () => setHeadersFor('referer'), value: hasReferer ? t('networkOptions.custom') : t('networkOptions.automatic'), testID: 'network-referer' },
    f445: { onPress: info('f445', 'lightNetwork.sslAlwaysOn'), value: t('common.on'), testID: 'network-ssl' },
    f447: { onPress: info('f447', 'lightNetwork.ipv6AlwaysOn'), value: t('common.on'), testID: 'network-ipv6' },
    f499: remoteAvailable ? { ...switches.row('f499'), testID: 'network-api' } : { onPress: notYet, testID: 'network-api' },
    xMultiNetworkDownload: { ...switches.row('xMultiNetworkDownload'), testID: 'network-multi' },
    xRemoteControlWebUi: { onPress: openRemote, value: remoteLine, testID: 'network-remote' },
    xExtensionBridge: { onPress: openRemote, note: t('lightNetwork.extensionBridgeSub'), testID: 'network-extension' },
    xCli: { onPress: info('xCli', 'guideInfo.cli', { label: 'guide.xRemoteControlWebUi', run: openRemote }), testID: 'network-cli' },
  };

  return (
    <GuideScreen
      screen={44}
      bindings={bindings}
      testID="network-screen"
      other={[
        {
          id: 'network-reset',
          label: t('networkOptions.reset'),
          control: 'button',
          onPress: () => {
            useNetworkOptionsStore.getState().reset();
            toast(t('networkOptions.resetDone'));
          },
        },
      ]}>
      <HeadersModal visible={headersFor != null} initialName={headersFor === 'referer' && !hasReferer ? 'Referer' : ''} onClose={() => setHeadersFor(null)} />
      <UserAgentModal visible={agentOpen} onClose={() => setAgentOpen(false)} />
      {switches.sheet}
      {infoSheet}
    </GuideScreen>
  );
});
