import { File } from 'expo-file-system';
import { Image } from 'expo-image';
import { memo, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { DsButton, DsChip, DsChipRow, DsSectionLabel } from '@/design';
import { useTheme } from '@/hooks/use-theme';
import { useTranslation, type TranslationKey } from '@/localization';
import { WATERMARK_MAX_TEXT, WATERMARK_PLACES, WATERMARK_SIZES, cleanWatermark, type WatermarkChoice } from '@/media-edit/watermark-plan';
import { withExpectedSystemScreen } from '@/security/app-lock/expected-system-screen';

import { PlayerSheetFrame } from './PlayerSheetFrame';

const PLACE_LABELS: Record<WatermarkChoice['place'], TranslationKey> = {
  topLeft: 'videoPlayer.watermarkTopLeft',
  topRight: 'videoPlayer.watermarkTopRight',
  center: 'videoPlayer.watermarkCenter',
  bottomLeft: 'videoPlayer.watermarkBottomLeft',
  bottomRight: 'videoPlayer.watermarkBottomRight',
};
const SIZE_LABELS: Record<WatermarkChoice['size'], TranslationKey> = {
  small: 'videoPlayer.watermarkSmall',
  medium: 'videoPlayer.watermarkMedium',
  large: 'videoPlayer.watermarkLarge',
};

export type WatermarkSheetProps = {
  source: { width: number | null; height: number | null };
  onSave: (choice: WatermarkChoice) => void;
  onClose: () => void;
};

/** #683 Watermark: the words or a logo, where it stands and how big, with a small picture of the result. Rendered only while open. */
export const WatermarkSheet = memo(function WatermarkSheet({ source, onSave, onClose }: WatermarkSheetProps) {
  const { t, rtl } = useTranslation();
  const { colors } = useTheme();
  const [choice, setChoice] = useState<WatermarkChoice>({ text: '', image: null, place: 'bottomRight', size: 'medium' });
  const [kind, setKind] = useState<'text' | 'logo'>('text');
  const chosen = { ...choice, image: kind === 'logo' ? choice.image : null };
  const ready = kind === 'logo' ? choice.image != null : cleanWatermark(choice.text) !== '';
  const pickLogo = async () => {
    const picked = await withExpectedSystemScreen(() => File.pickFileAsync({ mimeTypes: ['image/*'] })).catch(() => null);
    const image = picked && !picked.canceled ? picked.result?.uri : null;
    if (image) setChoice((now) => ({ ...now, image }));
  };
  return (
    <PlayerSheetFrame visible title={t('videoPlayer.watermark')} subtitle={t('videoPlayer.watermarkSubtitle')} onClose={onClose} testID="player-watermark-sheet">
      <DsChipRow scroll={false}>
        <DsChip label={t('videoPlayer.watermarkText')} selected={kind === 'text'} onPress={() => setKind('text')} testID="player-watermark-kind-text" />
        <DsChip label={t('videoPlayer.watermarkLogo')} selected={kind === 'logo'} onPress={() => setKind('logo')} testID="player-watermark-kind-logo" />
      </DsChipRow>
      {kind === 'logo' ? (
        <DsButton
          label={t(choice.image ? 'videoPlayer.watermarkLogoChange' : 'videoPlayer.watermarkLogoPick')}
          icon="image"
          variant="secondary"
          onPress={() => void pickLogo()}
          fullWidth
          testID="player-watermark-pick"
        />
      ) : (
        <TextInput
          value={choice.text}
          onChangeText={(text) => setChoice((now) => ({ ...now, text }))}
          maxLength={WATERMARK_MAX_TEXT}
          placeholder={t('videoPlayer.watermarkPlaceholder')}
          placeholderTextColor={colors.textSecondary}
          accessibilityLabel={t('videoPlayer.watermarkText')}
          style={[styles.input, { color: colors.textPrimary, borderColor: colors.border, textAlign: rtl.textAlign }]}
          testID="player-watermark-text"
        />
      )}
      <WatermarkPreview choice={chosen} logo={kind === 'logo'} source={source} />
      <View style={{ gap: 8 }}>
        <DsSectionLabel>{t('videoPlayer.watermarkPlace')}</DsSectionLabel>
        <DsChipRow scroll={false}>
          {WATERMARK_PLACES.map((place) => (
            <DsChip key={place} label={t(PLACE_LABELS[place])} selected={place === choice.place} onPress={() => setChoice((now) => ({ ...now, place }))} testID={`player-watermark-${place}`} />
          ))}
        </DsChipRow>
        <DsSectionLabel>{t('videoPlayer.watermarkSize')}</DsSectionLabel>
        <DsChipRow scroll={false}>
          {WATERMARK_SIZES.map((size) => (
            <DsChip key={size} label={t(SIZE_LABELS[size])} selected={size === choice.size} onPress={() => setChoice((now) => ({ ...now, size }))} testID={`player-watermark-${size}`} />
          ))}
        </DsChipRow>
      </View>
      <DsButton label={t('videoPlayer.watermarkSave')} icon="type" onPress={() => onSave(chosen)} disabled={!ready} fullWidth testID="player-watermark-save" />
    </PlayerSheetFrame>
  );
});

const PREVIEW_HEIGHT = 130;
/** The letters' height as a part of the short side, as WatermarkPlan.kt has it. */
const PARTS: Record<WatermarkChoice['size'], number> = { small: 0.035, medium: 0.055, large: 0.09 };

const LOGO_PARTS: Record<WatermarkChoice['size'], number> = { small: 0.14, medium: 0.22, large: 0.36 };

/** A frame of the video's shape with the words or the logo where they will stand. */
function WatermarkPreview({ choice, logo, source }: { choice: WatermarkChoice; logo: boolean; source: WatermarkSheetProps['source'] }) {
  const { t } = useTranslation();
  const ratio = source.width && source.height ? Math.min(2.4, Math.max(0.5, source.width / source.height)) : 16 / 9;
  const width = PREVIEW_HEIGHT * ratio;
  const { place } = choice;
  const side = Math.min(width, PREVIEW_HEIGHT) * LOGO_PARTS[choice.size];
  return (
    <View
      style={[
        styles.preview,
        {
          width,
          padding: width * 0.03,
          justifyContent: place === 'center' ? 'center' : place.startsWith('top') ? 'flex-start' : 'flex-end',
          alignItems: place === 'center' ? 'center' : place.endsWith('Left') ? 'flex-start' : 'flex-end',
        },
      ]}
      testID="player-watermark-preview">
      {choice.image ? (
        <Image source={{ uri: choice.image }} contentFit="contain" style={{ width: side, height: side }} />
      ) : (
        <Text style={[styles.words, { fontSize: Math.max(6, Math.min(width, PREVIEW_HEIGHT) * PARTS[choice.size] * 1.1) }]} allowFontScaling={false}>
          {logo ? t('videoPlayer.watermarkLogo') : cleanWatermark(choice.text) || t('videoPlayer.watermarkText')}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, minHeight: 48, fontSize: 15 },
  // The picture's own left and right, in every language.
  preview: { height: PREVIEW_HEIGHT, alignSelf: 'center', borderRadius: 8, backgroundColor: '#39424E', direction: 'ltr', overflow: 'hidden' },
  words: { color: '#FFFFFF', opacity: 0.85, fontWeight: '700', textShadowColor: 'rgba(0,0,0,0.8)', textShadowRadius: 2 },
});
