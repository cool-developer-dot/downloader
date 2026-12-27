import { memo, useCallback } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

import { DsToggle } from '@/design/DsToggle';

export type SwitchProps = {
  value: boolean;
  onValueChange: (value: boolean) => void;
  disabled?: boolean;
  accessibilityLabel: string;
  accessibilityHint?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
};

/** A setting's switch: the design's toggle, the same one every guide screen has. */
export const Switch = memo(function Switch({
  value,
  onValueChange,
  disabled = false,
  accessibilityLabel,
  accessibilityHint,
  style,
  testID,
}: SwitchProps) {
  const handleValueChange = useCallback(
    (next: boolean) => {
      if (!disabled && next !== value) {
        onValueChange(next);
      }
    },
    [disabled, onValueChange, value],
  );

  return (
    <View pointerEvents="box-none" style={[{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }, style]}>
      <DsToggle
        value={value}
        onValueChange={handleValueChange}
        disabled={disabled}
        accessibilityLabel={accessibilityLabel}
        accessibilityHint={accessibilityHint}
        testID={testID}
      />
    </View>
  );
});
