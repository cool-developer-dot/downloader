import { memo, useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { readDefaultBrowserState, requestDefaultBrowser, type DefaultBrowserState } from '@/browser/services/default-browser';
import { push, routePaths } from '@/navigation';
import { useTranslation } from '@/localization';

import { SettingsRow } from './SettingsRow';
import { SettingsSection } from './SettingsSection';

/** Main Settings entry for Browser settings (B5 onward), like Downloads → Download Settings, and Android's default browser. */
export const BrowserSection = memo(function BrowserSection({ testID = 'settings-browser' }: { testID?: string }) {
  const { t } = useTranslation();
  const open = useCallback(() => {
    push(routePaths.browserSettings);
  }, []);

  const [browserState, setBrowserState] = useState<DefaultBrowserState>(() => readDefaultBrowserState());
  // The user grants this in the system dialog, so the state is re-read whenever they come back to the app.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (status) => {
      if (status === 'active') setBrowserState(readDefaultBrowserState());
    });
    return () => subscription.remove();
  }, []);
  const askDefault = async () => {
    await requestDefaultBrowser();
    setBrowserState(readDefaultBrowserState());
  };

  return (
    <SettingsSection
      testID={testID}
      title={t('browserSettings.settingsSection')}
      description={t('browserSettings.settingsSectionDescription')}
      icon="web">
      <SettingsRow
        title={t('browserSettings.settingsRow')}
        description={t('browserSettings.settingsRowHint')}
        icon="web"
        onPress={open}
        accessibilityHint={t('browserSettings.settingsRowHint')}
        testID={`${testID}-open`}
      />
      <SettingsRow
        title={t('settings.defaultBrowser')}
        description={t(browserState.isDefault ? 'settings.defaultBrowserHintOn' : 'settings.defaultBrowserHintOff')}
        icon="star-outline"
        value={t(browserState.isDefault ? 'settings.defaultBrowserValueOn' : browserState.canRequest ? 'settings.defaultBrowserValueOff' : 'settings.defaultBrowserUnavailable')}
        onPress={browserState.isDefault || !browserState.canRequest ? undefined : () => void askDefault()}
        showDivider={false}
        testID={`${testID}-default-browser`}
      />
    </SettingsSection>
  );
});
