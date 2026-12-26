import { memo, useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';

import { SectionSheet } from '@/browser/settings-screens/SectionSheet';
import { KeyboardShortcutsSheet, ShortcutListSheet } from '@/browser/startup/components/KeyboardShortcutsSheet';
import { Text } from '@/components/base/Text';
import { getAppIdentityMetadata } from '@/constants/app-identity';
import { DsButton, DsRowGroup, DsText } from '@/design';
import { FILES_SHORTCUTS, type FilesKeyAction } from '@/files/ui/files-keys';
import { GuideScreen, useGuideSwitches, type GuideBindings, type GuideExtra } from '@/guide';
import { GuideRow } from '@/guide/GuideRow';
import { useTranslation, type TranslationKey } from '@/localization';
import { navigation, routePaths } from '@/navigation';
import { setHeadsetKeySettings, useHeadsetKeySettings } from '@/player/engine/headset-keys';
import { PLAYER_SHORTCUTS, type PlayerKeyAction } from '@/player/engine/player-keys';
import { HowToUseSection } from '@/screens/settings/components/HowToUseSection';

import { AboutActionRow } from './about/AboutActionRow';
import { AboutCopyright } from './about/AboutCopyright';
import { AboutIdentityHeader } from './about/AboutIdentityHeader';
import { AboutSection } from './about/AboutSection';
import { useAboutStoreActions } from './about/use-about-store-actions';
import { useDebugLog } from './about/use-debug-log';

const PLAYER_LABELS: Record<PlayerKeyAction, TranslationKey> = {
  togglePlay: 'settingsGuide.keyPlay',
  seekBack: 'settingsGuide.keyBack',
  seekForward: 'settingsGuide.keyForward',
  volumeUp: 'settingsGuide.keyLouder',
  volumeDown: 'settingsGuide.keyQuieter',
  next: 'settingsGuide.keyNext',
  previous: 'settingsGuide.keyPrevious',
  toggleFullscreen: 'settingsGuide.keyFull',
  toggleMute: 'settingsGuide.keyMute',
  exitFullscreen: 'settingsGuide.keyExitFull',
};
const FILES_LABELS: Record<FilesKeyAction, TranslationKey> = {
  search: 'settingsGuide.keySearch',
  newFolder: 'guide.f786',
  newFile: 'guide.f787',
  selectAll: 'guide.f789',
  paste: 'guide.f783',
  home: 'filesTab.title',
  storage: 'settingsGuide.keyStorage',
  bin: 'settingsGuide.keyBin',
};

const MAX_DEBUG_ROWS = 200;
const clock = (at: number) => new Date(at).toTimeString().slice(0, 8);

/** Guide screen 65 "About & help": Help, Shortcuts and Info as the guide has them, then the app's version, rating and terms. */
export const AboutScreen = memo(function AboutScreen() {
  const { t } = useTranslation();
  const meta = useMemo(() => getAppIdentityMetadata(), []);
  const store = useAboutStoreActions();
  const debug = useDebugLog();
  const { remoteKeys } = useHeadsetKeySettings();
  const [open, setOpen] = useState<'help' | 'browser' | 'player' | 'files' | null>(null);
  const close = () => setOpen(null);
  const go = (route: Parameters<typeof navigation.push>[0]) => () => navigation.push(route);

  const switches = useGuideSwitches({
    f518: {
      value: debug.enabled,
      onChange: debug.setEnabled,
      text: t('downloadHistory.debugLogsHint'),
      extra: debug.enabled ? (
        <View style={{ gap: 10 }}>
          <DsButton label={t('downloadHistory.viewDebugLog')} variant="secondary" fullWidth onPress={debug.show} testID="about-debug-view" />
          <DsButton label={t('downloadHistory.shareDebugLog')} variant="secondary" fullWidth onPress={debug.share} testID="about-debug-share" />
          <DsButton label={t('downloadHistory.clearDebugLog')} variant="secondary" fullWidth onPress={debug.clear} testID="about-debug-clear" />
          {debug.entries ? (
            debug.entries.length === 0 ? (
              <DsText variant="rowSub">{t('downloadHistory.debugLogEmpty')}</DsText>
            ) : (
              <ScrollView style={{ maxHeight: 260 }} nestedScrollEnabled>
                {debug.entries.slice(-MAX_DEBUG_ROWS).map((entry, index) => (
                  // Entries are append-only snapshots; position plus time is stable for one snapshot.
                  <Text key={`${entry.at}-${index}`} variant="caption" color="textSecondary" style={{ fontFamily: 'monospace' }}>
                    {`${clock(entry.at)} [${entry.source}] ${entry.message}`}
                  </Text>
                ))}
              </ScrollView>
            )
          ) : null}
        </View>
      ) : null,
    },
  });

  const updateNote =
    !store.updateCheckEnabled || store.updateStatus === 'unavailable'
      ? t('about.updateUnavailableDescription')
      : store.updateStatus === 'checking'
        ? t('about.updateChecking')
        : store.updateStatus === 'opened_store'
          ? t('about.updateOpenedStore')
          : store.updateStatus === 'failed'
            ? t('about.updateFailed')
            : t('about.updateIdleDescription');

  const bindings: GuideBindings<65> = {
    xHelpTips: { onPress: () => setOpen('help'), note: t('settings.howToUseDescription') },
    xSendFeedback: { onPress: go(routePaths.support), note: t('about.helpSupportDescription') },
    xPrivacyPolicy: { onPress: go(routePaths.privacy), note: t('about.privacyDescription') },
    f246: { onPress: () => setOpen('browser'), note: t('nav.browser') },
    f702: { onPress: () => setOpen('player'), note: t('nav.library') },
    f963: { onPress: () => setOpen('files'), note: t('nav.files') },
    f504: { onPress: () => void store.checkForUpdates(), note: updateNote, disabled: !store.updateCheckEnabled || store.updateStatus === 'checking' },
    f518: switches.row('f518'),
  };
  const other: GuideExtra[] = [
    {
      id: 'about-rate',
      icon: 'star',
      label: t('about.rateVidoraX'),
      note: t(store.rateEnabled ? 'about.rateDescription' : 'about.rateUnavailableDescription'),
      onPress: () => void store.rateApp(),
      disabled: !store.rateEnabled,
    },
    { id: 'about-terms', icon: 'scroll-text', label: t('about.termsConditions'), note: t('about.termsDescription'), onPress: go(routePaths.terms) },
    { id: 'about-report', icon: 'bug', label: t('nav.reportProblem'), onPress: go(routePaths.reportProblem) },
  ];

  return (
    <GuideScreen
      screen={65}
      bindings={bindings}
      other={other}
      testID="about-screen"
      before={
        <View style={{ gap: 12 }}>
          <AboutIdentityHeader />
          <DsText variant="body" testID="about-product-description">
            {t('about.productDescription')}
          </DsText>
        </View>
      }>
      <AboutSection testID="about-app-information" title={t('about.appInformation')} icon="cellphone-information">
        <AboutActionRow title={t('about.version')} icon="tag-outline" value={meta.version} testID="about-info-version" showDivider />
        <AboutActionRow title={t('about.build')} icon="pound" value={meta.build} testID="about-info-build" showDivider />
        <AboutActionRow title={t('about.platform')} icon="cellphone" value={meta.platformLabel} testID="about-info-platform" showDivider={false} />
      </AboutSection>
      <AboutCopyright />

      <SectionSheet visible={open === 'help'} title={t('guide.xHelpTips')} onClose={close} testID="about-help-sheet">
        <HowToUseSection beforeTour={close} />
      </SectionSheet>
      <KeyboardShortcutsSheet visible={open === 'browser'} onClose={close} />
      <ShortcutListSheet
        visible={open === 'player'}
        title={t('guide.f702')}
        hint={t('playerGuide.remoteKeys')}
        above={
          <DsRowGroup>
            <GuideRow label={t('settingsGuide.keysOn')} control="toggle" binding={{ value: remoteKeys, onChange: (next) => setHeadsetKeySettings({ remoteKeys: next }) }} testID="about-player-keys" />
          </DsRowGroup>
        }
        lines={PLAYER_SHORTCUTS.map((shortcut) => ({ id: shortcut.action, action: t(PLAYER_LABELS[shortcut.action]), keys: shortcut.keys }))}
        onClose={close}
        testID="about-player-shortcuts"
      />
      <ShortcutListSheet
        visible={open === 'files'}
        title={t('guide.f963')}
        hint={t('settingsGuide.filesKeysHint')}
        lines={FILES_SHORTCUTS.map((shortcut) => ({ id: shortcut.action, action: t(FILES_LABELS[shortcut.action]), keys: shortcut.keys }))}
        onClose={close}
        testID="about-files-shortcuts"
      />
      {switches.sheet}
    </GuideScreen>
  );
});
