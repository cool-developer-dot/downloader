import { memo, useCallback, useEffect, useMemo, useState } from 'react';

import { parseSiteList, serializeSiteList } from '@/browser/blocking/blocking-settings';
import { blockedCountForTab, blockedThisWeek } from '@/browser/blocking/content-blocking.service';
import { siteInfoRequests } from '@/browser/components/SiteInfo/site-info-requests';
import { cleartextAllowed } from '@/browser/privacy/privacy.service';
import { cookiePolicyAfter, cookieSwitches, normalizeCookiePolicy, parseJavaScriptExceptions, siteKey } from '@/browser/privacy/privacy-settings';
import type { SitePermissionKind } from '@/browser/site-permissions/site-permissions';
import { SitePermissionsSheet } from '@/browser/site-permissions/components/SitePermissionsSheet';
import { useBrowserStore } from '@/browser/stores';
import { GuideScreen, useGuideInfo, type GuideBindings } from '@/guide';
import { useTranslation, type TranslationKey } from '@/localization';
import { navigation } from '@/navigation';
import { SiteListSheet } from '@/screens/settings/browser-settings/BlockingSettingsSection';
import { JavaScriptSitesSheet, SiteDataSheet } from '@/screens/settings/browser-settings/PrivacySettingsSection';
import { useSettingsStore } from '@/store/settings';

type Sheet = 'allowed' | 'jsSites' | 'siteData' | null;
type Permissions = 'all' | readonly SitePermissionKind[] | null;

const BLOCKED_POLL_MS = 5_000;

/**
 * The card's number, refreshed every 5 s: ads and trackers blocked over the last 7 days (counted on the phone), or —
 * on a native build without the weekly count — the requests blocked on the page in front (B14's per-tab count).
 */
function useBlockedCount(): { count: number | null; week: boolean } {
  const tabId = useBrowserStore((s) => s.activeTabId);
  const [state, setState] = useState<{ count: number | null; week: boolean }>({ count: null, week: false });
  useEffect(() => {
    let cancelled = false;
    const read = () => {
      const week = blockedThisWeek();
      if (week != null) {
        setState({ count: week, week: true });
        return;
      }
      blockedCountForTab(tabId)
        .then((value) => {
          if (!cancelled) setState({ count: value, week: false });
        })
        .catch(() => undefined);
    };
    read();
    const timer = setInterval(read, BLOCKED_POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [tabId]);
  return state;
}

/** The page in front, when it is a website: what Certificate Info is about. */
function currentSite(): string | null {
  const { activeTabId, tabs } = useBrowserStore.getState();
  return siteKey(tabs.find((tab) => tab.id === activeTabId)?.url);
}

/** Guide screen 5 "Privacy", over B12 (privacy), B14 (blocking) and B13 (site permissions). */
export const BrowserPrivacyScreen = memo(function BrowserPrivacyScreen() {
  const { t, language } = useTranslation();
  const update = useSettingsStore((s) => s.updateSetting);
  const adBlocker = useSettingsStore((s) => s.adBlocker === true);
  const trackerBlocker = useSettingsStore((s) => s.trackerBlocker === true);
  const popupBlocker = useSettingsStore((s) => s.popupBlocker !== false);
  const insecureWarning = useSettingsStore((s) => s.insecurePageWarning !== false);
  const antiFingerprint = useSettingsStore((s) => s.antiFingerprint === true);
  const httpsOnly = useSettingsStore((s) => s.httpsOnly === true);
  const doNotTrack = useSettingsStore((s) => s.doNotTrack === true);
  const javaScript = useSettingsStore((s) => s.javaScript !== false);
  const cookies = cookieSwitches(normalizeCookiePolicy(useSettingsStore((s) => s.cookiePolicy)));
  const allowedRaw = useSettingsStore((s) => s.adAllowedSites);
  const allowed = useMemo(() => parseSiteList(allowedRaw), [allowedRaw]);
  const jsSitesRaw = useSettingsStore((s) => s.javaScriptExceptions);
  const jsSites = useMemo(() => parseJavaScriptExceptions(jsSitesRaw).length, [jsSitesRaw]);
  // A build that can't open plain http (release) is always HTTPS-only: no insecure page can open to warn about.
  const secureOnly = !cleartextAllowed();
  const { count: blocked, week } = useBlockedCount();
  const [sheet, setSheet] = useState<Sheet>(null);
  const [permissions, setPermissions] = useState<Permissions>(null);
  const close = useCallback(() => setSheet(null), []);
  const { info, sheet: infoSheet } = useGuideInfo();

  const certificate = () => {
    if (!currentSite()) {
      info('f125', 'guideInfo.certificate')();
      return;
    }
    navigation.returnToBrowser();
    siteInfoRequests.open();
  };

  const bindings: GuideBindings<5> = {
    f121: { value: adBlocker, onChange: (next) => update('adBlocker', next) },
    f114: { value: trackerBlocker, onChange: (next) => update('trackerBlocker', next) },
    f120: { value: popupBlocker, onChange: (next) => update('popupBlocker', next), note: t('guideNotes.popup') },
    f126: {
      value: secureOnly || insecureWarning,
      onChange: (next) => update('insecurePageWarning', next),
      disabled: secureOnly,
      note: secureOnly ? t('browserPrivacy.httpsOnlyAlways') : t('browserPrivacy.insecureWarningHint'),
    },
    xPhishingSafeBrowsing: { onPress: info('xPhishingSafeBrowsing', 'guideInfo.phishing'), value: t('guideInfo.phishingValue') },
    f124: {
      value: secureOnly || httpsOnly,
      onChange: (next) => update('httpsOnly', next),
      disabled: secureOnly,
      note: secureOnly ? t('browserPrivacy.httpsOnlyAlways') : t('browserPrivacy.httpsOnlyHint'),
    },
    f125: { onPress: certificate, value: currentSite() ?? undefined },
    f134: { onPress: info('f134', 'guideInfo.proxy'), value: t('guideNotes.phoneConnection') },
    f135: { value: !javaScript, onChange: (next) => update('javaScript', !next), note: t('browserPrivacy.javaScriptHint') },
    f112: { value: cookies.control, onChange: (next) => update('cookiePolicy', cookiePolicyAfter('control', next)), note: t('browserPrivacy.cookiesBlockAllHint') },
    f113: { value: cookies.thirdParty, onChange: (next) => update('cookiePolicy', cookiePolicyAfter('thirdParty', next)), note: t('browserPrivacy.cookiesBlockThirdPartyHint') },
    f115: { value: doNotTrack, onChange: (next) => update('doNotTrack', next) },
    xAntiFingerprinting: {
      onPress: () => update('antiFingerprint', !antiFingerprint),
      value: antiFingerprint ? t('common.on') : t('common.off'),
      note: t('lightPrivacy.fingerprintHint'),
    },
    f116: { onPress: () => setPermissions('all') },
    f117: { onPress: () => setPermissions(['location']) },
    f118: { onPress: () => setPermissions(['camera', 'microphone']) },
    f119: { onPress: () => setPermissions(['notifications']) },
    f130: { onPress: () => setSheet('siteData') },
  };

  const count: TranslationKey = week ? 'lightPrivacy.blockedWeek' : 'lightPrivacy.blocked';
  return (
    <GuideScreen
      screen={5}
      bindings={bindings}
      testID="browser-privacy-screen"
      subtitle={blocked == null ? undefined : `${blocked.toLocaleString(language === 'ur' ? 'ur-PK' : 'en-GB')} ${t(count)}`}
      other={[
        { id: 'browser-privacy-allowed-sites', label: t('browserBlocking.allowedSites'), value: String(allowed.length), onPress: () => setSheet('allowed') },
        { id: 'browser-privacy-js-sites', label: t('browserPrivacy.jsExceptions'), value: String(jsSites), onPress: () => setSheet('jsSites') },
      ]}>
      <SitePermissionsSheet site={permissions ? '' : null} kinds={permissions === 'all' ? undefined : permissions ?? undefined} onClose={() => setPermissions(null)} />
      <SiteDataSheet visible={sheet === 'siteData'} onClose={close} />
      <JavaScriptSitesSheet visible={sheet === 'jsSites'} onClose={close} />
      <SiteListSheet
        visible={sheet === 'allowed'}
        title={t('browserBlocking.allowedSites')}
        empty={t('browserBlocking.allowedSitesEmpty')}
        sites={allowed}
        onAdd={(site) => update('adAllowedSites', serializeSiteList([...allowed, site]))}
        onRemove={(site) => update('adAllowedSites', serializeSiteList(allowed.filter((s) => s !== site)))}
        onClose={close}
        testID="blocking-allowed-sheet"
      />
      {infoSheet}
    </GuideScreen>
  );
});
