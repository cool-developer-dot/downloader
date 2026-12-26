import { memo, useCallback, useRef, useState } from 'react';
import { View } from 'react-native';

import { Icon } from '@/components/base/Icon';
import { Pressable } from '@/components/base/Pressable';
import { useTheme } from '@/hooks/use-theme';
import { useTranslation } from '@/localization';
import { BROWSER_TOUCH_TARGET } from '@/browser/constants';
import { primaryAlphas } from '@/theme';

import { BrowserMenu } from './BrowserMenu';
import type { BrowserOverflowAnchor } from './types';

export type BrowserOverflowControlsProps = {
  testID?: string;
};

/** The browser header's ⋮ button and the short menu that opens from it; "More tools" there leads to Page tools. */
export const BrowserOverflowControls = memo(function BrowserOverflowControls({
  testID = 'browser-overflow-controls',
}: BrowserOverflowControlsProps) {
  const theme = useTheme();
  const { t } = useTranslation();
  const primary = primaryAlphas(theme.colors.primary);

  const triggerRef = useRef<View>(null);
  const [anchor, setAnchor] = useState<BrowserOverflowAnchor | null>(null);
  const openMenu = useCallback(() => {
    triggerRef.current?.measureInWindow((x, y, width, height) => setAnchor({ x, y, width, height }));
  }, []);
  const closeMenu = useCallback(() => setAnchor(null), []);

  return (
    <View ref={triggerRef} collapsable={false}>
      <Pressable
        testID={`${testID}-trigger`}
        onPress={openMenu}
        accessibilityRole="button"
        accessibilityLabel={t('browser.openMenuA11y')}
        accessibilityState={{ expanded: anchor != null }}
        hitSlop={4}
        style={({ pressed }) => ({
          minWidth: BROWSER_TOUCH_TARGET,
          minHeight: BROWSER_TOUCH_TARGET,
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: theme.radius.md,
          backgroundColor: pressed ? primary.pressed : 'transparent',
        })}>
        {/* headerIcon (onBrandRed) — 'primary' is brand red and vanishes on the LOGO red header. */}
        <Icon name="dots-vertical" size="md" color="headerIcon" />
      </Pressable>
      {anchor ? <BrowserMenu anchor={anchor} onClose={closeMenu} testID={`${testID}-menu`} /> : null}
    </View>
  );
});
