import { memo, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo, ToastAndroid, View } from 'react-native';

import { ConfirmModal } from '@/components/modals/ConfirmModal';
import { DsButton, DsCard, DsText } from '@/design';
import { GuideScreen, type GuideBindings } from '@/guide';
import { useTranslation } from '@/localization';
import { SiteListSheet } from '@/screens/settings/browser-settings/BlockingSettingsSection';
import { useSettingsStore } from '@/store/settings';

import { normalizeAutoplay, parseAutoplaySites, serializeAutoplaySites, withAutoplayForSite } from '../blocking-settings';
import { isFocusActive, normalizeFocusMinutesChoice } from '../site-limits';
import { endFocus, startFocus, useSiteClock, useSiteLimits } from '../site-blocking.service';
import { BlockedSitesSheet, FocusEditSheet, TimeLimitsSheet } from './FocusSheets';
import { AUTOPLAY_LABELS } from './SiteBlockingControls';

type Sheet = 'blocked' | 'limits' | 'edit' | 'confirmEnd' | 'autoplaySites' | null;

function toast(message: string): void {
  ToastAndroid.show(message, ToastAndroid.SHORT);
  AccessibilityInfo.announceForAccessibility(message);
}

const pad = (n: number) => (n < 10 ? `0${n}` : String(n));

/** "25:00" — minutes (not capped at 59) and seconds. */
export function formatFocusClock(totalSeconds: number): string {
  const seconds = Math.max(0, Math.ceil(totalSeconds));
  return `${Math.floor(seconds / 60)}:${pad(seconds % 60)}`;
}

function subscribeEverySecond(listener: () => void): () => void {
  const timer = setInterval(listener, 1_000);
  return () => clearInterval(timer);
}
function subscribeNever(): () => void {
  return () => undefined;
}
const wholeSecondsNow = () => Math.floor(Date.now() / 1_000);

/** The time now (ms), refreshed every second while `running` (the focus countdown); the service's clock otherwise. */
function useCountdownClock(running: boolean): number {
  'use no memo';
  const serviceNow = useSiteClock();
  const seconds = useSyncExternalStore(running ? subscribeEverySecond : subscribeNever, wholeSecondsNow, wholeSecondsNow);
  return running ? Math.max(seconds * 1_000, serviceNow) : serviceNow;
}

/**
 * Guide screen 37 "Focus & site blocker": the focus timer (B14 #278) as a card, then the guide's Focus and Media rows.
 * The two autoplay switches are one choice: Block Autoplay stops everything, Autoplay Control only what has sound.
 */
export const FocusScreen = memo(function FocusScreen() {
  const { t } = useTranslation();
  const limits = useSiteLimits();
  const update = useSettingsStore((s) => s.updateSetting);
  const chosen = normalizeFocusMinutesChoice(useSettingsStore((s) => s.focusMinutes));
  const autoplay = normalizeAutoplay(useSettingsStore((s) => s.autoplay));
  const autoplaySites = parseAutoplaySites(useSettingsStore((s) => s.autoplaySites));
  // H16's silent mode: download notifications keep coming, without sound or vibration.
  const quietDownloads = useSettingsStore((s) => s.notificationSilent);
  const serviceNow = useSiteClock();
  const focusOn = isFocusActive(limits, serviceNow);
  const now = useCountdownClock(focusOn);
  const remaining = focusOn && limits.focusEndsAt != null ? (limits.focusEndsAt - now) / 1000 : Number(chosen) * 60;
  const clock = formatFocusClock(remaining);

  const [sheet, setSheet] = useState<Sheet>(null);
  const close = () => setSheet(null);

  const start = () => {
    if (limits.focusSites.length === 0) {
      toast(t('browserBlocking.focusNeedsSites'));
      setSheet('edit');
      return;
    }
    void startFocus(Number(chosen));
  };

  const blockedCount = limits.focusSites.length;
  const summary = blockedCount === 1 ? t('lightFocus.sessionOne') : t('lightFocus.sessionMany', { count: blockedCount });

  const limitSites = Object.keys(limits.timeLimits);
  const leastMinutes = limitSites.reduce((least, site) => Math.min(least, limits.timeLimits[site]), Number.POSITIVE_INFINITY);
  const limitSubtitle =
    limitSites.length === 0
      ? t('lightFocus.none')
      : limitSites.length === 1
        ? t('lightFocus.limitPerDay', { minutes: leastMinutes })
        : t('lightFocus.limitSites', { minutes: leastMinutes, count: limitSites.length });

  const bindings: GuideBindings<37> = {
    f278: { onPress: () => setSheet('edit'), value: focusOn ? clock : t('browserBlocking.focusOff'), testID: 'focus-edit' },
    f276: { onPress: () => setSheet('blocked'), value: String(limits.blockedSites.length), note: limits.blockedSites.join(', ') || undefined, testID: 'focus-site-blocker' },
    f277: { onPress: () => setSheet('limits'), note: limitSubtitle, testID: 'focus-time-limit' },
    f187: { value: autoplay === 'all', onChange: (next) => update('autoplay', next ? 'all' : 'sound'), note: t('browserBlocking.autoplayAllHint'), testID: 'focus-block-autoplay' },
    f218: { value: autoplay !== 'allow', onChange: (next) => update('autoplay', next ? 'sound' : 'allow'), note: t('browserBlocking.autoplaySoundHint'), testID: 'focus-autoplay-control' },
  };

  return (
    <GuideScreen
      screen={37}
      bindings={bindings}
      testID="focus-screen"
      before={
        <DsCard testID="focus-timer-card">
          <View style={{ alignItems: 'center', gap: 4, paddingBottom: 12 }}>
            <DsText variant="hero" align="center" accessibilityLiveRegion="polite" accessibilityLabel={t('lightFocus.timerA11y', { time: clock })} testID="focus-clock">
              {clock}
            </DsText>
            <DsText variant="body" align="center" testID="focus-summary">
              {summary}
            </DsText>
          </View>
          <DsButton
            fullWidth
            variant="primary"
            label={focusOn ? t('lightFocus.stopFocus') : t('lightFocus.startFocus')}
            onPress={focusOn ? () => setSheet('confirmEnd') : start}
            testID="focus-start"
          />
        </DsCard>
      }
      other={[
        { id: 'focus-autoplay-sites', label: t('browserBlocking.autoplaySites'), value: String(Object.keys(autoplaySites).length), onPress: () => setSheet('autoplaySites') },
        { id: 'focus-quiet-downloads', label: t('lightFocus.quietDownloads'), note: t('lightFocus.quietDownloadsSub'), value: quietDownloads, onChange: (next) => update('notificationSilent', next) },
      ]}>
      <SiteListSheet
        visible={sheet === 'autoplaySites'}
        title={t('browserBlocking.autoplaySites')}
        empty={t('browserBlocking.autoplaySitesEmpty')}
        sites={Object.keys(autoplaySites)}
        detail={(site) => t(AUTOPLAY_LABELS[autoplaySites[site]])}
        onRemove={(site) => update('autoplaySites', serializeAutoplaySites(withAutoplayForSite(autoplaySites, site, null)))}
        onClose={close}
        testID="blocking-autoplay-sites-sheet"
      />
      <BlockedSitesSheet visible={sheet === 'blocked'} onClose={close} />
      <TimeLimitsSheet visible={sheet === 'limits'} onClose={close} />
      <FocusEditSheet visible={sheet === 'edit'} onClose={close} />
      <ConfirmModal
        visible={sheet === 'confirmEnd'}
        variant="warning"
        title={t('browserBlocking.focusEndTitle')}
        message={t('browserBlocking.focusEndMessage')}
        confirmLabel={t('lightFocus.stopFocus')}
        cancelLabel={t('common.cancel')}
        onConfirm={() => {
          close();
          void endFocus();
        }}
        onCancel={close}
        testID="focus-end-confirm"
      />
    </GuideScreen>
  );
});
