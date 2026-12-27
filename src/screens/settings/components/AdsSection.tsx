import { useFocusEffect } from 'expo-router';
import { memo, useCallback, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { AD_FREE_MS, canEarnAdFree } from '@/ads/ad-policy';
import { adsSupported, openAdPrivacyChoices, videoOffered, watchVideoForAdFreeTime } from '@/ads/ads';
import { useAdFreeLeft, useAdsRuntime, useAdsStore } from '@/ads/ads-store';
import { notify } from '@/browser/settings-screens/not-available';
import { showAppDialog } from '@/components/modals/app-dialog';
import { useTranslation } from '@/localization';

import { SettingsRow } from './SettingsRow';
import { SettingsSection } from './SettingsSection';

const HOURS = AD_FREE_MS / 3_600_000;

/** Settings › Ads: the video a user may choose to watch for time without ads, and the ad privacy form where it applies. */
export const AdsSection = memo(function AdsSection() {
  const { t } = useTranslation();
  const left = useAdFreeLeft();
  const privacyOptions = useAdsRuntime((state) => state.privacyOptions);
  const [loading, setLoading] = useState(false);
  const inFront = useRef(false);
  useFocusEffect(
    useCallback(() => {
      inFront.current = true;
      return () => {
        inFront.current = false;
      };
    }, []),
  );

  const watch = async () => {
    if (loading) return;
    if (!canEarnAdFree(useAdsStore.getState(), Date.now())) {
      notify(t('ads.full'));
      return;
    }
    const sure = await showAppDialog({
      title: t('ads.askTitle'),
      message: t('ads.askMessage', { hours: HOURS }),
      confirmLabel: t('ads.watch'),
      cancelLabel: t('common.cancel'),
    });
    if (!sure) return;
    setLoading(true);
    const result = await watchVideoForAdFreeTime(() => inFront.current && AppState.currentState === 'active');
    setLoading(false);
    if (result === 'earned') notify(t('ads.earned', { hours: HOURS }));
    if (result === 'closed_early') notify(t('ads.closedEarly'));
    if (result === 'unavailable') notify(t('ads.unavailable'));
  };

  const choices = async () => {
    if (!(await openAdPrivacyChoices())) notify(t('ads.privacyFailed'));
  };

  if (!adsSupported || (!videoOffered && !privacyOptions)) return null;
  const minutes = Math.ceil(left / 60_000);
  return (
    <SettingsSection title={t('ads.section')} icon="bullhorn-outline" testID="settings-ads">
      {videoOffered ? (
        <SettingsRow
          title={t('ads.watchTitle')}
          description={
            left > 0
              ? t('ads.freeLeft', { hours: Math.floor(minutes / 60), minutes: minutes % 60 })
              : t('ads.watchNote', { hours: HOURS })
          }
          icon="play-circle-outline"
          value={loading ? t('ads.loading') : undefined}
          onPress={() => void watch()}
          showDivider={privacyOptions}
          testID="settings-ads-watch"
        />
      ) : null}
      {privacyOptions ? (
        <SettingsRow
          title={t('ads.privacyTitle')}
          description={t('ads.privacyNote')}
          icon="shield-account-outline"
          onPress={() => void choices()}
          showDivider={false}
          testID="settings-ads-privacy"
        />
      ) : null}
    </SettingsSection>
  );
});
