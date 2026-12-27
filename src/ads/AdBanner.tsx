import { useFocusEffect } from 'expo-router';
import { memo, useCallback, useRef, useState } from 'react';
import { useWindowDimensions, View, type StyleProp, type ViewStyle } from 'react-native';
import { BannerAd, BannerAdSize } from 'react-native-google-mobile-ads';

import { ds, DsText } from '@/design';
import { useKidsMode } from '@/kids/kids-mode';
import { useTranslation } from '@/localization';

import { bannerUnit } from './ads';
import { useAdFreeLeft, useAdsRuntime } from './ads-store';

/** Going to another tab and back within this time keeps the same ad instead of asking for a new one. */
const KEEP_AFTER_LEAVING_MS = 45_000;
const MAX_WIDTH = 600;
const MAX_HEIGHT = 100;

/**
 * One small banner after the last item of a list, where nothing is left to tap: never between items, never over
 * content or next to buttons, and marked as an ad. Takes no room until an ad is there. Put it only where the user's own
 * content is listed, not on empty pages, menus, the browser, the player or anything private, and never on a screen with
 * the round + button: that floats over the end of the list, and Google allows nothing on top of an ad.
 */
export const AdBanner = memo(function AdBanner({ style }: { style?: StyleProp<ViewStyle> }) {
  const ready = useAdsRuntime((state) => state.ready);
  const kids = useKidsMode((state) => state.on);
  const adFree = useAdFreeLeft() > 0;
  const [near, setNear] = useState(false);
  const leaving = useRef<ReturnType<typeof setTimeout> | null>(null);

  useFocusEffect(
    useCallback(() => {
      if (leaving.current) clearTimeout(leaving.current);
      leaving.current = null;
      setNear(true);
      return () => {
        leaving.current = setTimeout(() => setNear(false), KEEP_AFTER_LEAVING_MS);
      };
    }, []),
  );

  const unit = ready ? bannerUnit() : null;
  return unit && near && !kids && !adFree ? <Banner unit={unit} style={style} /> : null;
});

function Banner({ unit, style }: { unit: string; style?: StyleProp<ViewStyle> }) {
  const { t } = useTranslation();
  const { width } = useWindowDimensions();
  const [loaded, setLoaded] = useState(false);
  return (
    <View style={[{ alignItems: 'center' }, loaded ? { marginTop: 28, marginBottom: 12, gap: 6 } : null, style]} testID="ad-banner">
      {loaded ? <DsText variant="rowSub">{t('ads.label')}</DsText> : null}
      <BannerAd
        unitId={unit}
        size={BannerAdSize.INLINE_ADAPTIVE_BANNER}
        width={Math.floor(Math.min(MAX_WIDTH, width - 2 * ds.space.screenX))}
        maxHeight={MAX_HEIGHT}
        onAdLoaded={() => setLoaded(true)}
        // A failed refresh leaves the ad that is showing; a failed first load leaves no gap.
        onAdFailedToLoad={() => undefined}
      />
    </View>
  );
}
