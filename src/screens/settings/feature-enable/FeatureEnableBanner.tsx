import { useLocalSearchParams } from 'expo-router';
import { memo, useEffect } from 'react';
import { AccessibilityInfo, View } from 'react-native';

import { DsButton, DsCard, DsText } from '@/design';
import { useTranslation } from '@/localization';
import { navigation } from '@/navigation';
import { useSettingsStore } from '@/store/settings';

import { ENABLE_FEATURES, enableParam, type EnableFeature } from './feature-enable';

/**
 * The top of a settings screen opened to turn a feature on (`?enable=<feature>`, see `feature-enable.ts`): names the
 * feature, says it is off and turns it on right here; once on, says it works and goes back to it. Nothing shows when
 * the screen was opened any other way. `on` / `onTurnOn` are for a feature that is not a plain setting (Remote
 * control starts a server): the screen passes its own state.
 */
export const FeatureEnableBanner = memo(function FeatureEnableBanner({
  only,
  on: onOverride,
  onTurnOn,
}: {
  /** The features this screen turns on; another `enable` value shows nothing here. */
  only: readonly EnableFeature[];
  on?: boolean;
  onTurnOn?: () => void;
}) {
  const { t } = useTranslation();
  const params = useLocalSearchParams<{ enable?: string | string[] }>();
  const feature = enableParam(params.enable);
  const spec = feature && only.includes(feature) ? ENABLE_FEATURES[feature] : null;
  const settingOn = useSettingsStore((state) => (spec?.setting ? state[spec.setting] === true : false));
  const on = onOverride ?? settingOn;
  const name = spec ? t(spec.title) : '';

  useEffect(() => {
    if (spec) {
      AccessibilityInfo.announceForAccessibility(
        on ? t('featureEnable.onTitle', { feature: name }) : `${t('featureEnable.offTitle', { feature: name })}. ${t('featureEnable.offMessage')}`,
      );
    }
  }, [name, on, spec, t]);

  if (!spec || !feature) {
    return null;
  }
  const turnOn = () => {
    if (onTurnOn) {
      onTurnOn();
    } else if (spec.setting) {
      useSettingsStore.getState().updateSetting(spec.setting, true);
    }
  };
  const message = on
    ? t('featureEnable.onMessage')
    : feature === 'remoteControl'
      ? t('featureEnable.remoteMessage')
      : t('featureEnable.offMessage');
  return (
    <DsCard testID={`feature-enable-${feature}`}>
      <View style={{ gap: 6 }}>
        <DsText variant="cardTitle" color={on ? 'success' : 'textPrimary'}>
          {on ? t('featureEnable.onTitle', { feature: name }) : t('featureEnable.offTitle', { feature: name })}
        </DsText>
        <DsText variant="body">{message}</DsText>
        {on ? (
          <DsButton label={t('featureEnable.goBack')} variant="secondary" onPress={() => navigation.back()} testID="feature-enable-back" />
        ) : spec.setting || onTurnOn ? (
          <DsButton label={t('featureEnable.turnOn')} onPress={turnOn} testID="feature-enable-turn-on" />
        ) : null}
      </View>
    </DsCard>
  );
});
