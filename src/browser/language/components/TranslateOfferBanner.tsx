import { memo, useState } from 'react';
import { View } from 'react-native';

import { Icon } from '@/components/base/Icon';
import { Pressable } from '@/components/base/Pressable';
import { Text } from '@/components/base/Text';
import { ActionSheetModal } from '@/components/bottom-sheets/ActionSheetModal';
import { Button } from '@/components/buttons/Button';
import { useTheme } from '@/hooks/use-theme';
import { useTranslation } from '@/localization';

import {
  acceptTranslateOffer,
  dismissTranslateOffer,
  languageName,
  neverForLanguage,
  neverForSite,
  useTranslateOffer,
} from '../translate-offer.service';

/** B23 #263 — "Translate this page?" over the bottom of the page of the tab in front, above the download bar. */
export const TranslateOfferBanner = memo(function TranslateOfferBanner({ bottom }: { bottom: number }) {
  const theme = useTheme();
  const { t, rtl } = useTranslation();
  const offer = useTranslateOffer();
  const [asking, setAsking] = useState(false);
  if (!offer) return null;
  const language = languageName(offer.language, t('browserAnnotate.langNames'), t('browserAnnotate.langUnknown'));
  return (
    <View
      testID="translate-offer"
      accessibilityLiveRegion="polite"
      style={{
        position: 'absolute',
        left: 8,
        right: 8,
        bottom,
        paddingHorizontal: 12,
        paddingTop: 4,
        paddingBottom: 12,
        gap: 4,
        borderRadius: theme.radius.lg,
        backgroundColor: theme.colors.card,
        borderWidth: 1,
        borderColor: theme.colors.border,
        elevation: 6,
      }}>
      <View style={{ flexDirection: rtl.rowDirection, alignItems: 'center', gap: 8 }}>
        <Icon name="translate" size={20} color="primary" />
        <View style={{ flex: 1 }}>
          <Text variant="label" style={{ textAlign: rtl.textAlign }}>
            {t('browserAnnotate.translateOffer')}
          </Text>
          <Text variant="caption" color="textSecondary" style={{ textAlign: rtl.textAlign }}>
            {t('browserAnnotate.translateOfferDetail', { language })}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('browserAnnotate.translateDismissA11y')}
          onPress={dismissTranslateOffer}
          style={{ minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="close" size={20} color="secondary" />
        </Pressable>
      </View>
      <View style={{ flexDirection: rtl.rowDirection, gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Button title={t('browserAnnotate.translateAction')} size="small" fullWidth onPress={acceptTranslateOffer} testID="translate-offer-accept" />
        </View>
        <View style={{ flex: 1 }}>
          <Button title={t('browserAnnotate.translateNever')} size="small" variant="outline" fullWidth onPress={() => setAsking(true)} testID="translate-offer-never" />
        </View>
      </View>
      <ActionSheetModal
        visible={asking}
        title={t('browserAnnotate.translateOffer')}
        onClose={() => setAsking(false)}
        actions={[
          { id: 'language', icon: 'translate', label: t('browserAnnotate.translateNeverLanguage'), note: language, onPress: neverForLanguage },
          { id: 'site', icon: 'earth-off', label: t('browserAnnotate.translateNeverSite'), note: offer.host, onPress: neverForSite },
        ]}
      />
    </View>
  );
});
