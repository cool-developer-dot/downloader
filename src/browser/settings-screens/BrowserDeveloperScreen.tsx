import { memo, useState } from 'react';

import { ConfirmModal } from '@/components/modals/ConfirmModal';
import {
  isRemoteDebugging,
  openDevtoolsPanel,
  setRemoteDebugging,
  useDevtoolsVersion,
  useUserScripts,
} from '@/browser/devtools/devtools.service';
import { useBrowserStore } from '@/browser/stores';
import { GuideScreen, type GuideBindings } from '@/guide';
import { useTranslation } from '@/localization';
import { navigation } from '@/navigation';
import { UserScriptsSheet } from '@/screens/settings/browser-settings/DeveloperSettingsSection';
import { useSettingsStore } from '@/store/settings';

import { notify } from './not-available';

type PanelSection = 'console' | 'network' | 'inspect' | 'source' | 'storage' | 'performance' | 'security' | 'scripts' | 'device';

/**
 * Guide screen 8 "Developer": each entry opens B19's panel on the page in front at that tool. Off = nothing is injected
 * into pages, so opening a tool turns Developer tools on first (the user's consent).
 */
export const BrowserDeveloperScreen = memo(function BrowserDeveloperScreen() {
  'use no memo';
  const { t } = useTranslation();
  useDevtoolsVersion();
  const update = useSettingsStore((s) => s.updateSetting);
  const devTools = useSettingsStore((s) => s.devTools === true);
  const userScripts = useUserScripts();
  const remote = isRemoteDebugging();
  const [warn, setWarn] = useState(false);
  const [scripts, setScripts] = useState(false);

  const openTool = (section: PanelSection) => {
    const tabId = useBrowserStore.getState().activeTabId;
    if (!tabId) {
      notify(t('lightDeveloper.noTab'));
      return;
    }
    if (!devTools) update('devTools', true);
    openDevtoolsPanel(tabId, section);
    navigation.returnToBrowser();
  };

  const openScripts = () => {
    if (!devTools) update('devTools', true);
    setScripts(true);
  };

  const tool = (section: PanelSection) => ({ onPress: () => openTool(section) });
  const bindings: GuideBindings<8> = {
    f222: tool('inspect'),
    f223: tool('console'),
    f224: tool('network'),
    f225: tool('source'),
    f230: tool('storage'),
    f231: tool('security'),
    xPerformanceProfiler: tool('performance'),
    f199: { onPress: openScripts, value: String(userScripts.length), testID: 'browser-developer-scripts' },
    f226: tool('device'),
    f227: tool('device'),
    f228: {
      onPress: () => (remote ? void setRemoteDebugging(false) : setWarn(true)),
      value: remote ? t('common.on') : t('common.off'),
      hint: t('browserDevtools.remoteHint'),
      testID: 'browser-developer-remote',
    },
  };

  return (
    <GuideScreen
      screen={8}
      bindings={bindings}
      testID="browser-developer-screen"
      other={[
        {
          id: 'browser-developer-enable',
          label: t('browserDevtools.enable'),
          note: t('browserDevtools.enableHint'),
          value: devTools,
          onChange: (next) => update('devTools', next),
        },
      ]}>
      <ConfirmModal
        visible={warn}
        variant="warning"
        title={t('browserDevtools.remoteWarnTitle')}
        message={t('browserDevtools.remoteWarnMessage')}
        confirmLabel={t('browserDevtools.remoteTurnOn')}
        cancelLabel={t('common.cancel')}
        onConfirm={() => {
          setWarn(false);
          if (!devTools) update('devTools', true);
          void setRemoteDebugging(true);
        }}
        onCancel={() => setWarn(false)}
        testID="browser-developer-remote-warning"
      />
      <UserScriptsSheet visible={scripts} onClose={() => setScripts(false)} />
    </GuideScreen>
  );
});
