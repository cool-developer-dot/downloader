import { memo, useMemo, useState } from 'react';
import { View } from 'react-native';

import { normalizeStartupOption, STARTUP_OPTIONS, type StartupOption } from '@/browser/startup/startup-settings';
import { notify } from '@/browser/settings-screens/not-available';
import type { ActionSheetItem } from '@/components/bottom-sheets/ActionSheet';
import { ActionSheetModal } from '@/components/bottom-sheets/ActionSheetModal';
import { SafeAreaScreen } from '@/components/common/SafeAreaScreen';
import { showAppDialog } from '@/components/modals/app-dialog';
import { ConfirmModal } from '@/components/modals/ConfirmModal';
import { resetFilesViewSettings } from '@/files/ui/files-view-settings';
import { languageNameKey, useTranslation, type TranslationKey } from '@/localization';
import { navigation, routePaths } from '@/navigation';
import { DEFAULT_TABS, type DefaultTab } from '@/navigation/helpers/default-tab';
import { FileManagerSection } from '@/screens/settings/files-settings/FileManagerSection';
import { useAppLockStore } from '@/security/app-lock';
import { selectNotifications, useSettingsStore } from '@/store/settings';

import { useSettingsBackupReset } from './backup-reset/useSettingsBackupReset';
import { ChoiceSheet } from './browser-settings/ChoiceSheet';
import { resetBrowserSettings } from './browser-settings/reset-browser-settings';
import {
  AdsSection,
  AppearanceSection,
  BrowserSection,
  DownloadsSection,
  PlayerSection,
  SettingsFeedbackBanner,
  SettingsHeader,
  SettingsRow,
  SettingsSection,
  SettingsStaggerItem,
  StorageSection,
} from './components';
import { GuideSettingsSection } from './components/GuideSettingsSection';
import { useSettingsScreen } from './hooks';
import { useSettingsTokens } from './theme/settings-tokens';

const TAB_LABELS: Record<DefaultTab, TranslationKey> = {
  browser: 'settingsBackup.tabBrowser',
  downloads: 'settingsBackup.tabDownloads',
  player: 'settingsBackup.tabPlayer',
};
const STARTUP_LABELS: Record<StartupOption, TranslationKey> = {
  continue: 'browserStartup.startupContinue',
  startPage: 'browserStartup.startupStartPage',
  homepage: 'browserStartup.startupHomepage',
};

const to = (route: Parameters<typeof navigation.push>[0]) => () => navigation.push(route);

/**
 * Guide screen 30 "App settings", the Settings tab: Appearance, Startup, Security & alerts, Data and Reset as the guide
 * has them, then the way to each module's own settings. Everything about help and the app itself is on About & help.
 */
export const SettingsScreen = memo(function SettingsScreen() {
  const settingsTokens = useSettingsTokens();
  const { t, language } = useTranslation();
  const { saving, feedback, themeMode, setTheme } = useSettingsScreen();
  const reset = useSettingsBackupReset();
  const startup = normalizeStartupOption(useSettingsStore((s) => s.startupOption));
  const notifications = useSettingsStore(selectNotifications);
  const appLock = useAppLockStore((s) => s.isEnabled);
  const [startupOpen, setStartupOpen] = useState(false);

  const { defaultTab, setDefaultTab } = reset;
  const tabActions = useMemo<ActionSheetItem[]>(
    () => DEFAULT_TABS.map((tab) => ({ id: tab, label: t(TAB_LABELS[tab]), selected: defaultTab === tab, onPress: () => setDefaultTab(tab) })),
    [defaultTab, setDefaultTab, t],
  );

  const resetBrowser = async () => {
    const sure = await showAppDialog({
      title: t('lightBrowserSettings.resetTitle'),
      message: t('lightBrowserSettings.resetMessage'),
      confirmLabel: t('common.reset'),
      cancelLabel: t('common.cancel'),
      variant: 'warning',
    });
    if (!sure) return;
    resetBrowserSettings();
    notify(t('lightBrowserSettings.resetDone'));
  };
  const resetFiles = async () => {
    const sure = await showAppDialog({
      title: t('fileManager.resetConfirmTitle'),
      message: t('fileManager.resetConfirmMessage'),
      confirmLabel: t('common.reset'),
      cancelLabel: t('common.cancel'),
      variant: 'warning',
    });
    if (!sure) return;
    resetFilesViewSettings();
    notify(t('fileManager.resetDone'));
  };

  const onOff = (on: boolean) => t(on ? 'common.on' : 'common.off');

  return (
    <SafeAreaScreen
      testID="settings-screen"
      scrollable
      padded={false}
      edges={['top', 'bottom', 'left', 'right']}
      style={{ backgroundColor: settingsTokens.background }}
      contentContainerStyle={{
        flexGrow: 1,
        paddingHorizontal: settingsTokens.spacing.screenX,
        paddingBottom: 40,
        backgroundColor: settingsTokens.background,
      }}>
      <View accessible={false} accessibilityState={{ busy: saving }} importantForAccessibility="yes">
        <SettingsStaggerItem index={0} hero>
          <SettingsHeader />
        </SettingsStaggerItem>

        <SettingsFeedbackBanner
          visible={Boolean(feedback)}
          tone={feedback?.tone}
          title={feedback ? t(feedback.titleKey) : ''}
          message={feedback ? t(feedback.messageKey) : ''}
        />

        <View style={{ gap: settingsTokens.spacing.sectionGap }}>
          <SettingsStaggerItem index={1}>
            <AppearanceSection themeMode={themeMode} onThemeChange={setTheme} disabled={saving}>
              <SettingsRow
                title={t('guide.xLanguage')}
                description={t('settings.languageHint')}
                icon="translate"
                value={t(languageNameKey(language))}
                onPress={to(routePaths.language)}
                showDivider={false}
                testID="guide-30-xLanguage"
              />
            </AppearanceSection>
          </SettingsStaggerItem>

          <SettingsStaggerItem index={2}>
            <GuideSettingsSection
              head="hStartup"
              icon="power"
              rows={{
                f233: { icon: 'rocket-launch-outline', onPress: () => setStartupOpen(true), value: t(STARTUP_LABELS[startup]), note: t('settingsGuide.startupNote') },
                f474: { icon: 'tab', onPress: reset.openTabSheet, value: t(TAB_LABELS[defaultTab] ?? TAB_LABELS.browser), note: t('settingsBackup.defaultTabHint') },
              }}
            />
          </SettingsStaggerItem>

          <SettingsStaggerItem index={3}>
            <GuideSettingsSection
              head="hSecurity"
              icon="shield-lock-outline"
              rows={{
                xAppLock: { icon: 'lock-outline', onPress: to(routePaths.security), value: onOff(appLock), note: t('settingsGuide.securityNote') },
                xNotifications: { icon: 'bell-outline', onPress: to(routePaths.downloadsNotifications), value: onOff(notifications), note: t('settingsGuide.notificationsNote') },
              }}
            />
          </SettingsStaggerItem>

          <SettingsStaggerItem index={3}>
            <GuideSettingsSection
              head="hData"
              icon="cog-sync-outline"
              rows={{ xBackupRestore: { icon: 'database-export-outline', onPress: to(routePaths.backup), note: t('settingsGuide.backupNote') } }}
            />
          </SettingsStaggerItem>

          <SettingsStaggerItem index={3}>
            <GuideSettingsSection
              head="hReset"
              icon="restore"
              rows={{
                f241: { icon: 'web', onPress: () => void resetBrowser(), note: t('settingsGuide.resetBrowserNote') },
                f470: { icon: 'cog-refresh-outline', onPress: reset.requestReset, note: t('settingsGuide.resetAllNote') },
                f950: { icon: 'folder-refresh-outline', onPress: () => void resetFiles(), note: t('settingsGuide.resetFilesNote') },
              }}
            />
          </SettingsStaggerItem>

          {/* Each module's own settings, and the pages about the app: what the guide leaves on their own screens. */}
          <SettingsStaggerItem index={4}>
            <BrowserSection />
          </SettingsStaggerItem>
          <SettingsStaggerItem index={5}>
            <DownloadsSection />
          </SettingsStaggerItem>
          <SettingsStaggerItem index={6}>
            <PlayerSection disabled={saving} />
          </SettingsStaggerItem>
          <SettingsStaggerItem index={7}>
            <FileManagerSection disabled={saving} />
          </SettingsStaggerItem>
          <SettingsStaggerItem index={8}>
            <StorageSection />
          </SettingsStaggerItem>
          <SettingsStaggerItem index={9}>
            <AdsSection />
          </SettingsStaggerItem>
          <SettingsStaggerItem index={9}>
            <SettingsSection title={t('guideUi.other')} icon="dots-horizontal" testID="settings-more">
              <SettingsRow
                title={t('guide.s61')}
                description={t('settingsGuide.profilesNote')}
                icon="account-multiple-outline"
                onPress={to(routePaths.profiles)}
                testID="settings-more-profiles"
              />
              <SettingsRow
                title={t('guide.s65')}
                description={t('settingsGuide.aboutNote')}
                icon="information-outline"
                onPress={to(routePaths.about)}
                showDivider={false}
                testID="settings-more-about"
              />
            </SettingsSection>
          </SettingsStaggerItem>
        </View>
      </View>

      <ChoiceSheet
        visible={startupOpen}
        title={t('browserStartup.startup')}
        options={STARTUP_OPTIONS.map((value) => ({ value, label: t(STARTUP_LABELS[value]) }))}
        value={startup}
        onSelect={(next) => useSettingsStore.getState().updateSetting('startupOption', next)}
        onClose={() => setStartupOpen(false)}
        testID="settings-startup-sheet"
      />
      <ActionSheetModal visible={reset.tabSheetVisible} onClose={reset.closeTabSheet} title={t('settingsBackup.defaultTab')} actions={tabActions} testID="settings-default-tab-sheet" />
      <ConfirmModal
        visible={reset.resetConfirmVisible}
        variant="warning"
        title={t('settingsBackup.resetConfirmTitle')}
        message={t('settingsBackup.resetConfirmMessage')}
        confirmLabel={t('settingsBackup.reset')}
        cancelLabel={t('common.cancel')}
        onConfirm={reset.confirmReset}
        onCancel={reset.cancelReset}
        testID="settings-reset-confirm"
      />
    </SafeAreaScreen>
  );
});
