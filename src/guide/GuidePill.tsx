import { memo } from 'react';
import { View } from 'react-native';

import { Pressable } from '@/components/base/Pressable';
import { DsIcon, DsText, ds } from '@/design';
import { useTheme } from '@/hooks/use-theme';
import { useRtl } from '@/localization';
import { withAlpha } from '@/theme';

export type GuidePillProps = {
  label: string;
  onPress: () => void;
  selected?: boolean;
  /** A pill that is a switch: TalkBack reads it as one. */
  toggle?: boolean;
  disabled?: boolean;
  value?: string;
  hint?: string;
  testID?: string;
};

/** The app's chip (`DsChip`) for a feature of the guide: it wraps a long name, and one that is on carries a tick too. */
export const GuidePill = memo(function GuidePill({ label, onPress, selected = false, toggle = false, disabled = false, value, hint, testID }: GuidePillProps) {
  const { colors } = useTheme();
  const rtl = useRtl();
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole={toggle ? 'switch' : 'button'}
      accessibilityLabel={value ? `${label}, ${value}` : label}
      accessibilityHint={hint}
      accessibilityState={toggle ? { checked: selected, disabled } : { selected, disabled }}
      hitSlop={{ top: 6, bottom: 6, left: 2, right: 2 }}
      style={({ pressed }) => ({
        minHeight: ds.size.chipHeight,
        maxWidth: '100%',
        paddingHorizontal: ds.size.chipPadX,
        paddingVertical: 4,
        borderRadius: ds.radius.chip,
        borderWidth: 1,
        borderColor: selected ? withAlpha(colors.primary, 0.3) : colors.cardBorder,
        backgroundColor: selected ? colors.accentSoft : pressed ? colors.surfacePressed : colors.card,
        justifyContent: 'center',
        opacity: disabled ? 0.5 : 1,
      })}>
      <View style={{ flexDirection: rtl.rowDirection, alignItems: 'center', gap: 5 }}>
        {selected ? <DsIcon name="check" size={13} color="primary" strokeWidth={2.6} /> : null}
        <DsText variant={selected ? 'chipSelected' : 'chip'} style={{ flexShrink: 1 }}>
          {label}
        </DsText>
      </View>
    </Pressable>
  );
});
