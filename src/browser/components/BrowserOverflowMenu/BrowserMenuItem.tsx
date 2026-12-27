import { memo } from 'react';
import { View } from 'react-native';

import { Box } from '@/components/base/Box';
import { Icon } from '@/components/base/Icon';
import { Pressable } from '@/components/base/Pressable';
import { Text } from '@/components/base/Text';
import { Switch } from '@/components/inputs/Switch';
import { useTheme } from '@/hooks/use-theme';
import { useRtl } from '@/localization';
import { BROWSER_TOUCH_TARGET } from '@/browser/constants';
import { primaryAlphas } from '@/theme';

import type { BrowserPopupItem } from './types';

export type BrowserMenuItemProps = {
  item: BrowserPopupItem;
  onPress: (id: BrowserPopupItem['id']) => void;
  onToggle?: (id: BrowserPopupItem['id'], enabled: boolean) => void;
  testID?: string;
};

export const BrowserMenuItem = memo(function BrowserMenuItem({
  item,
  onPress,
  onToggle,
  testID,
}: BrowserMenuItemProps) {
  const theme = useTheme();
  const rtl = useRtl();
  const primary = primaryAlphas(theme.colors.primary);
  const isToggle = item.kind === 'toggle';

  const iconSlot = (
    <View
      style={{
        width: 32,
        height: 32,
        borderRadius: theme.radius.sm,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: item.enabled ? primary.subtle : 'transparent',
      }}
      accessibilityElementsHidden
      importantForAccessibility="no">
      <Icon name={item.icon} size="sm" color={item.enabled ? 'primary' : 'disabled'} />
    </View>
  );

  const labelSlot = (
    <Box flex={1}>
      <Text variant="body" numberOfLines={1} style={{ color: theme.colors.textPrimary, textAlign: rtl.textAlign }}>
        {item.label}
      </Text>
    </Box>
  );

  if (isToggle) {
    return (
      // The whole row turns it on or off, not only the small switch at its end.
      <Pressable
        testID={testID}
        onPress={() => onToggle?.(item.id, !item.toggled)}
        disabled={!item.enabled}
        accessibilityRole="switch"
        accessibilityLabel={item.accessibilityLabel}
        accessibilityState={{ checked: Boolean(item.toggled), disabled: !item.enabled }}
        style={({ pressed }) => ({
          minHeight: BROWSER_TOUCH_TARGET,
          paddingHorizontal: 14,
          paddingVertical: 6,
          flexDirection: rtl.rowDirection,
          alignItems: 'center',
          gap: 12,
          opacity: item.enabled ? 1 : 0.45,
          backgroundColor: pressed && item.enabled ? primary.pressed : 'transparent',
        })}>
        {iconSlot}
        {labelSlot}
        <View pointerEvents="none" importantForAccessibility="no-hide-descendants">
          <Switch
            value={Boolean(item.toggled)}
            onValueChange={(next) => onToggle?.(item.id, next)}
            disabled={!item.enabled}
            accessibilityLabel={item.accessibilityLabel}
          />
        </View>
      </Pressable>
    );
  }

  return (
        <Pressable
          testID={testID}
          onPress={() => {
            if (item.enabled) {
              onPress(item.id);
            }
          }}
          disabled={!item.enabled}
          accessibilityRole="menuitem"
          accessibilityLabel={item.accessibilityLabel}
          accessibilityState={{ disabled: !item.enabled }}
      style={({ pressed }) => ({
        minHeight: BROWSER_TOUCH_TARGET,
        paddingHorizontal: 14,
        paddingVertical: 6,
        flexDirection: rtl.rowDirection,
        alignItems: 'center',
        gap: 12,
        opacity: item.enabled ? 1 : 0.45,
        backgroundColor: pressed && item.enabled ? primary.pressed : 'transparent',
      })}>
      {iconSlot}
      {labelSlot}
    </Pressable>
  );
});
