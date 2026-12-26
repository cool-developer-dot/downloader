import { memo } from 'react';

import { Pressable } from '@/components/base/Pressable';
import { DsIcon, ds } from '@/design';
import { useTheme } from '@/hooks/use-theme';

/** The guide's round plus button at the bottom end corner — only for creating something. */
export const GuideFab = memo(function GuideFab({ label, hint, onPress, testID }: { label: string; hint?: string; onPress: () => void; testID?: string }) {
  const { colors } = useTheme();
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      style={({ pressed }) => ({
        position: 'absolute',
        bottom: 16,
        end: ds.space.screenX,
        width: 54,
        height: 54,
        borderRadius: 27,
        backgroundColor: pressed ? colors.primaryDark : colors.primary,
        alignItems: 'center',
        justifyContent: 'center',
        ...ds.shadow.fab,
        shadowColor: colors.primary,
      })}>
      <DsIcon name="plus" size={26} color="textOnPrimary" strokeWidth={2.4} />
    </Pressable>
  );
});
