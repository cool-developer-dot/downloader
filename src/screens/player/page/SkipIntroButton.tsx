import { memo } from 'react';
import { StyleSheet, View } from 'react-native';

import { DsButton } from '@/design';
import { useTranslation } from '@/localization';

/** #734: at the start of a video, "Skip intro" in the corner where the Next Episode card shows at its end. */
export const SkipIntroButton = memo(function SkipIntroButton({ visible, bottom, onPress }: { visible: boolean; bottom: number; onPress: () => void }) {
  const { t } = useTranslation();
  if (!visible) return null;
  return (
    <View style={[styles.place, { bottom }]}>
      <DsButton label={t('playerGuide.introSkip')} onPress={onPress} testID="player-skip-intro" />
    </View>
  );
});

const styles = StyleSheet.create({ place: { position: 'absolute', end: 12, zIndex: 6 } });
