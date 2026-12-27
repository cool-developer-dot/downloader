import { memo, type ComponentType } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Clock3 from 'lucide-react-native/icons/clock-3';
import FolderOpen from 'lucide-react-native/icons/folder-open';
import Heart from 'lucide-react-native/icons/heart';
import Play from 'lucide-react-native/icons/play';
import Search from 'lucide-react-native/icons/search';
import Settings from 'lucide-react-native/icons/settings';
import Animated, { type SharedValue, useAnimatedStyle } from 'react-native-reanimated';

import { useTranslation, type TranslationKey } from '@/localization';
import { fontFamilies } from '@/theme/typography';

import { useOnboardingSurfaces } from '../../onboarding-surfaces-context';
import type { LibraryChipAnim } from '../animations/useLibrarySequence';
import { LIBRARY_LAYOUT, type LibraryFeature } from '../constants';

type ChipIconProps = {
  size?: number;
  color?: string;
  strokeWidth?: number;
};

const FEATURE_LABEL_KEYS: Record<LibraryFeature['id'], TranslationKey> = {
  favorites: 'onboarding.libraryFavorites',
  history: 'onboarding.libraryHistory',
  search: 'onboarding.librarySearch',
  player: 'onboarding.libraryPlayer',
  library: 'onboarding.libraryOrganized',
  settings: 'onboarding.librarySettings',
};

const FEATURE_ICONS: Record<LibraryFeature['id'], ComponentType<ChipIconProps>> = {
  favorites: Heart,
  history: Clock3,
  search: Search,
  player: Play,
  library: FolderOpen,
  settings: Settings,
};

type FeatureChipProps = {
  feature: LibraryFeature;
  anim: LibraryChipAnim;
  converge: SharedValue<number>;
  center: number;
  /** Its measured width; 0 until it is known (the first frame, while it is still invisible). */
  width: number;
  /** Its center in its row, from the canvas center, and the row's scale. */
  rowX: number;
  rowScale: number;
  onWidth: (id: LibraryFeature['id'], width: number) => void;
};

/**
 * Glass capability capsule — floats, then settles into the hub.
 */
export const FeatureChip = memo(function FeatureChip({
  feature,
  anim,
  converge,
  center,
  width,
  rowX,
  rowScale,
  onWidth,
}: FeatureChipProps) {
  const { t } = useTranslation();
  const surfaces = useOnboardingSurfaces();
  const label = t(FEATURE_LABEL_KEYS[feature.id]);
  const Icon = FEATURE_ICONS[feature.id];
  const halfW = width / 2;
  const halfH = LIBRARY_LAYOUT.chipHeight / 2;
  const rowY = LIBRARY_LAYOUT.chipRowY[feature.row];

  const style = useAnimatedStyle(() => {
    const y = feature.floatY + (rowY - feature.floatY) * converge.value;

    return {
      opacity: anim.opacity.value,
      transform: [
        { translateX: center + rowX - halfW },
        {
          translateY:
            center + y + anim.translateY.value + anim.floatY.value - halfH,
        },
        { scale: anim.scale.value * (1 - converge.value * (1 - rowScale)) },
      ],
    };
  });

  return (
    <Animated.View
      onLayout={(event) => onWidth(feature.id, event.nativeEvent.layout.width)}
      style={[
        styles.chip,
        {
          borderColor: surfaces.chipBorder,
          backgroundColor: surfaces.chipBg,
        },
        style,
      ]}
      accessibilityLabel={label}
      accessible
      accessibilityRole="text">
      <View style={styles.inner}>
        <Icon size={13} color={surfaces.chipIcon} strokeWidth={2} />
        <Text
          style={[
            styles.label,
            { fontFamily: fontFamilies.body, color: surfaces.chipText },
          ]}
          maxFontSizeMultiplier={LIBRARY_LAYOUT.maxFontMultiplier}
          numberOfLines={1}>
          {label}
        </Text>
      </View>
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  chip: {
    position: 'absolute',
    // From the corner: the animation adds the canvas center itself (centered by the parent too, it landed off screen).
    left: 0,
    top: 0,
    height: LIBRARY_LAYOUT.chipHeight,
    borderRadius: LIBRARY_LAYOUT.chipHeight / 2,
    borderWidth: StyleSheet.hairlineWidth + 0.5,
    paddingHorizontal: 12,
    justifyContent: 'center',
    zIndex: 4,
  },
  inner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  label: {
    fontSize: 11,
    letterSpacing: 0.15,
  },
});
