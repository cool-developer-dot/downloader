import { Stack } from 'expo-router';
import { useMemo } from 'react';

import { useTheme } from '@/hooks/use-theme';
import { appStackScreenOptions, createContentStyleOptions } from '@/navigation';

/**
 * The Files module’s own stack, inside the Files tab: Browse (index) and the guide’s Files screens (settings, vault,
 * storage, archives, viewers…). They open over Browse with the bottom tab bar still showing, and Browse stays under a
 * screen opened by a link.
 */
export const unstable_settings = { anchor: 'index' };

export default function FilesStackLayout() {
  const theme = useTheme();
  const screenOptions = useMemo(
    () => ({ ...appStackScreenOptions, ...createContentStyleOptions(theme.colors.background) }),
    [theme.colors.background],
  );
  return <Stack screenOptions={screenOptions} />;
}
