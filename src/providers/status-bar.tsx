import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { AppState, Platform, StatusBar as NativeStatusBar } from 'react-native';
import * as SystemUI from 'expo-system-ui';
import { requireOptionalNativeModule } from 'expo';

import { useTheme } from '@/hooks/use-theme';
import { isDarkThemeMode } from '@/theme/theme-preference';

/** After a theme change Android may re-apply the window theme (night mode switch, activity config change). */
const REAPPLY_AFTER_MS = [250, 1200] as const;

type NativeNavigationBar = { setStyle?: (style: 'light' | 'dark') => Promise<void> };
const nativeNavigationBar =
  Platform.OS === 'android' ? requireOptionalNativeModule<NativeNavigationBar>('ExpoNavigationBar') : null;

/** `light`: light buttons on a dark bar. */
function applyNavigationBar(style: 'light' | 'dark'): void {
  void nativeNavigationBar?.setStyle?.(style)?.catch(() => {
    // No activity (bundle reload): applied again when the app is back in front.
  });
}

/**
 * Status bar + Android root view background sync.
 * Uses Expo APIs only — no custom native Android code.
 *
 * The bar's icons follow the theme, not the system: light on Dark, Midnight and the Red theme's band, dark on Light,
 * Cream and Blush. Android can put its own window default back after the declarative style was applied (a night mode
 * switch recreates the window decor; the Red theme is a light night mode with a dark band), so the style is applied
 * again shortly after each theme change and whenever the app comes back to the foreground.
 *
 * Android's own button bar (Back, Home, Recents) follows the theme too. Android draws a contrast scrim behind the
 * buttons, light or dark by the window's "light navigation bar" flag — which stays the phone's own when only the app is
 * dark, a white bar under a black screen. The native call is made here rather than through `NavigationBar.setStyle`:
 * that one drops its promise, and a bundle reload (no activity) then surfaces as an unhandled rejection.
 */
export function AppStatusBar() {
  const theme = useTheme();
  const { statusBarStyle, background } = theme.colors;
  // The Red theme's band makes its status bar dark; its lower edge, by the button bar, is light.
  const buttonBarStyle = isDarkThemeMode(theme.mode) ? 'light' : 'dark';

  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(background).catch(() => {
      // Non-fatal preference surface.
    });
  }, [background]);

  useEffect(() => {
    if (Platform.OS !== 'android') {
      return undefined;
    }
    const barStyle = statusBarStyle === 'light' ? 'light-content' : 'dark-content';
    const apply = () => {
      try {
        NativeStatusBar.setBarStyle(barStyle, false);
      } catch {
        // No activity (bundle reload): the declarative bar applies it once one exists.
      }
      applyNavigationBar(buttonBarStyle);
    };
    applyNavigationBar(buttonBarStyle);
    const timers = REAPPLY_AFTER_MS.map((ms) => setTimeout(apply, ms));
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') apply();
    });
    return () => {
      timers.forEach(clearTimeout);
      subscription.remove();
    };
  }, [buttonBarStyle, statusBarStyle]);

  return <StatusBar style={statusBarStyle} />;
}
