import { usePathname } from 'expo-router';
import { memo, useEffect } from 'react';

import { kidsMayOpen, useKidsMode } from '@/kids/kids-mode';
import { navigation, routePaths } from '@/navigation';
import { closePlayerSession } from '@/player/session-host';
import { useMiniPlayerVisible } from '@/screens/player/mini';

/**
 * While Kids mode is on, any other screen (a link, a notification, the app's start) goes back to it, and leaving a video
 * stops it: a mini player there would cover the parents' button.
 */
export const KidsHost = memo(function KidsHost() {
  const on = useKidsMode((state) => state.on);
  const pathname = usePathname();
  useEffect(() => {
    if (on && !kidsMayOpen(pathname)) navigation.navigate(routePaths.kids);
  }, [on, pathname]);
  const mini = useMiniPlayerVisible();
  useEffect(() => {
    if (on && mini) closePlayerSession();
  }, [mini, on]);
  return null;
});
