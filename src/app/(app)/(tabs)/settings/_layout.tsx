import { Stack } from 'expo-router';
import { useMemo } from 'react';

import { useTheme } from '@/hooks/use-theme';
import { appStackScreenOptions, createContentStyleOptions } from '@/navigation';

/**
 * The Settings module's own stack, inside the Settings tab: App settings (index) and the guide's screens 61–65, with
 * the bottom tab bar still showing. App settings stays under a screen opened by a link.
 */
export const unstable_settings = { anchor: 'index' };

export default function SettingsStackLayout() {
  const theme = useTheme();
  const screenOptions = useMemo(
    () => ({ ...appStackScreenOptions, ...createContentStyleOptions(theme.colors.background) }),
    [theme.colors.background],
  );
  // Every screen here draws the app's own header.
  return <Stack screenOptions={screenOptions} />;
}
