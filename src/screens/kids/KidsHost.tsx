import { usePathname } from 'expo-router';
import { memo, useEffect } from 'react';

import { kidsMayOpen, useKidsMode } from '@/kids/kids-mode';
import { navigation, routePaths } from '@/navigation';

/** While Kids mode is on, any other screen (a link, a notification, the app's start) goes back to it. */
export const KidsHost = memo(function KidsHost() {
  const on = useKidsMode((state) => state.on);
  const pathname = usePathname();
  useEffect(() => {
    if (on && !kidsMayOpen(pathname)) navigation.navigate(routePaths.kids);
  }, [on, pathname]);
  return null;
});
