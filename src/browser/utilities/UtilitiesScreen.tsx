import { memo, useCallback, useState } from 'react';
import { AccessibilityInfo, Platform, ToastAndroid } from 'react-native';

import { addToHomeScreen } from '@/browser/bookmarks/bookmarks.service';
import { announceMenuNotice } from '@/browser/highlights/menu-notice';
import { PageAlertsSettings } from '@/browser/page-alerts/PageAlertsSettings';
import { watchPage, type WatchOutcome } from '@/browser/page-alerts/page-alerts.service';
import { MAX_WATCHES } from '@/browser/page-alerts/page-alerts-core';
import { savePageNote } from '@/browser/notes/notes.service';
import { requestAddressBarFocus } from '@/browser/services/address-bar-focus';
import { ImageTextSheet } from '@/browser/image-text/ImageTextSheet';
import { pickPictureToRead } from '@/browser/image-text/image-text.service';
import type { PictureToRead } from '@/browser/image-text/image-text.store';
import { openQrSheet } from '@/browser/share-qr/share-qr.service';
import { selectActiveTab, selectCurrentUrl, selectPageTitle, useBrowserStore } from '@/browser/stores';
import { isValidBrowserPageUrl } from '@/browser/utils';
import { DsButton } from '@/design';
import { GuideScreen, type GuideBindings } from '@/guide';
import { useTranslation, type TranslationKey } from '@/localization';
import { navigation, routePaths } from '@/navigation';
import { useVoiceSearch } from '@/browser/voice/use-voice-search';
import { SectionSheet } from '@/browser/settings-screens/SectionSheet';
import { parseNeverSites, serializeNeverSites } from '@/browser/open-in-app/open-in-app';
import { TextListSheet } from '@/screens/settings/browser-settings/ShareSettingsSection';
import { useSettingsStore } from '@/store/settings';

const WATCH_KEYS: Record<WatchOutcome, TranslationKey> = {
  watching: 'browserAnnotate.watching',
  already: 'browserAnnotate.alreadyWatching',
  cannotWatch: 'browserAnnotate.cannotWatch',
  failed: 'browserAnnotate.watchFailed',
  limit: 'browserAnnotate.watchLimit',
  incognito: 'browserAnnotate.watchIncognito',
};

function notify(message: string): void {
  if (Platform.OS === 'android') ToastAndroid.show(message, ToastAndroid.SHORT);
  AccessibilityInfo.announceForAccessibility(message);
}

/**
 * Guide screen 38 "Utilities": the address bar's calculator and converter, QR codes and notes of the page in front,
 * Open in app, page alerts, Install web app and voice commands. Tools that work on a page say so when none is open.
 * The calendar, the prayer times and the QR scanner are on Home (guide screen 1).
 */
export const UtilitiesScreen = memo(function UtilitiesScreen() {
  const { t } = useTranslation();
  const update = useSettingsStore((state) => state.updateSetting);
  const openInApp = useSettingsStore((state) => state.openInAppPrompt !== false);
  const never = parseNeverSites(useSettingsStore((state) => state.openInAppNever));
  const [sheet, setSheet] = useState<'alerts' | 'never' | null>(null);
  const close = useCallback(() => setSheet(null), []);
  const currentUrl = useBrowserStore(selectCurrentUrl);
  const pageTitle = useBrowserStore(selectPageTitle);
  const hasPage = isValidBrowserPageUrl(currentUrl);

  const needsPage = useCallback(() => notify(t('lightUtilities.needsPage')), [t]);
  // #282: say a site or a search; it opens like typed words (Android's voice input screen, #31).
  const voiceSearch = useVoiceSearch();

  // B4 #268: the calculator is the address bar — open it with the keyboard up and say how to use it.
  const calculator = useCallback(() => {
    requestAddressBarFocus();
    notify(t('lightUtilities.calculatorHint'));
    navigation.back();
  }, [t]);

  // #267: the converter lives in the address bar too (`5 km in mi`, `100 f to c`).
  const converter = useCallback(() => {
    requestAddressBarFocus();
    notify(t('lightUtilities.converterHint'));
    navigation.back();
  }, [t]);

  // B22 #249: the QR sheet is hosted by the browser screen, so go back to it once it is asked for.
  const createQr = useCallback(() => {
    if (!hasPage) return needsPage();
    openQrSheet(currentUrl, pageTitle);
    navigation.back();
  }, [currentUrl, hasPage, needsPage, pageTitle]);

  // B22 #252
  const saveToNotes = useCallback(() => {
    if (!hasPage) return needsPage();
    void savePageNote();
  }, [hasPage, needsPage]);

  // B9 #87: the launcher's own "add shortcut" dialog for the page in front.
  const installWebApp = useCallback(() => {
    if (!hasPage) return needsPage();
    void addToHomeScreen(currentUrl, pageTitle);
  }, [currentUrl, hasPage, needsPage, pageTitle]);

  // B23 #289
  const pageAlert = useCallback(() => {
    const tab = selectActiveTab(useBrowserStore.getState());
    if (!tab || !isValidBrowserPageUrl(tab.url)) return needsPage();
    void watchPage(tab.id, tab.url, tab.title).then((outcome) => {
      announceMenuNotice(t(WATCH_KEYS[outcome], { max: MAX_WATCHES }));
    });
  }, [needsPage, t]);

  // #281: a picture from the phone; one on a page is read from the Page menu or a long press.
  const [picture, setPicture] = useState<PictureToRead | null>(null);
  const readPicture = useCallback(async () => {
    const picked = await pickPictureToRead();
    if (picked) setPicture(picked);
  }, []);

  const bindings: GuideBindings<38> = {
    f268: { onPress: calculator, testID: 'browser-utilities-calculator' },
    f249: { onPress: createQr, testID: 'browser-utilities-create-qr' },
    f252: { onPress: saveToNotes, testID: 'browser-utilities-notes' },
    f273: { onPress: () => update('openInAppPrompt', !openInApp), selected: openInApp, hint: t('browserShare.openInAppSettingHint'), testID: 'browser-utilities-open-in-app' },
    f289: { onPress: () => setSheet('alerts'), testID: 'browser-utilities-page-alert' },
    xQuickConverter: { onPress: converter, testID: 'browser-utilities-converter' },
    xInstallWebApp: { onPress: installWebApp, testID: 'browser-utilities-install' },
    xVoiceCommands: { onPress: voiceSearch, hint: t('voiceSearch.commandsHint'), testID: 'browser-utilities-voice' },
    xCopyTextFromImage: { onPress: () => void readPicture(), hint: t('imageText.pickHint'), testID: 'browser-utilities-image-text' },
  };

  return (
    <GuideScreen
      screen={38}
      bindings={bindings}
      testID="browser-utilities-screen"
      other={[
        { id: 'browser-utilities-saved-notes', label: t('browserShare.notes'), onPress: () => navigation.push(routePaths.notes) },
        { id: 'browser-utilities-open-in-app-never', label: t('browserShare.openInAppNeverSites'), value: String(never.length), onPress: () => setSheet('never') },
      ]}>
      <SectionSheet visible={sheet === 'alerts'} title={t('browserAnnotate.alertsSection')} onClose={close} testID="browser-utilities-alerts-sheet">
        <DsButton
          fullWidth
          variant="primary"
          label={t('browserAnnotate.watch')}
          onPress={() => {
            close();
            pageAlert();
          }}
          testID="browser-utilities-watch-page"
        />
        <PageAlertsSettings />
      </SectionSheet>
      <TextListSheet
        visible={sheet === 'never'}
        title={t('browserShare.openInAppNeverSites')}
        empty={t('browserShare.openInAppNeverEmpty')}
        items={never}
        onRemove={(site) => update('openInAppNever', serializeNeverSites(never.filter((s) => s !== site)))}
        onClose={close}
        testID="open-in-app-never-sheet"
      />
      {picture ? <ImageTextSheet key={picture.uri} picture={picture} onClose={() => setPicture(null)} onAnother={() => void readPicture()} /> : null}
    </GuideScreen>
  );
});
