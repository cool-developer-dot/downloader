import { Stack } from 'expo-router';
import { useMemo } from 'react';

import { useTheme } from '@/hooks/use-theme';
import { appStackScreenOptions, createContentStyleOptions } from '@/navigation';

/**
 * The Player module's own stack, inside the Player tab: the library (index) and the guide's Player screens (gestures,
 * subtitles, audio, music, tools, playlists…). They open over the library with the bottom tab bar still showing, and
 * the library stays under a screen opened by a link.
 */
export const unstable_settings = { anchor: 'index' };

export default function LibraryStackLayout() {
  const theme = useTheme();
  const screenOptions = useMemo(
    () => ({ ...appStackScreenOptions, ...createContentStyleOptions(theme.colors.background) }),
    [theme.colors.background],
  );
  return <Stack screenOptions={screenOptions} />;
}
