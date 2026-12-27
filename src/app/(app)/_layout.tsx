import { Stack, useSegments } from 'expo-router';
import { useEffect, useMemo } from 'react';

import { AdsHost } from '@/ads';
import { useTheme } from '@/hooks/use-theme';
import { useTranslation } from '@/localization';
import {
  appStackRouteNames,
  appStackScreenOptions,
  createContentStyleOptions,
  createHiddenHeaderOptions,
  createStackHeaderOptions,
  ProtectedRouteGuard,
  routeGroups,
} from '@/navigation';
import { setTabsInFront } from '@/navigation/helpers/tabs-in-front';
import { IncomingMediaHost } from '@/player/IncomingMediaHost';
import { MusicAlarmHost } from '@/player/extras/MusicAlarmHost';
import { PlayerSessionHost } from '@/player/session-host';
import { DownloadSignInHost } from '@/screens/downloads/components/DownloadSignInHost';
import { ReviewPromptHost } from '@/review';
import { OrganizeHosts } from '@/screens/downloads/components/OrganizeHosts';
import { MiniPlayerOverlay } from '@/screens/player/mini';
import { ClipboardLinkBanner } from '@/browser/components/ClipboardLinkBanner';
import { AppLockGate } from '@/security/app-lock';
import { KidsHost } from '@/screens/kids/KidsHost';
import { SecurityHost } from '@/screens/settings/security/SecurityHost';
import { DeleteUndoHost } from '@/screens/files/components/DeleteUndoHost';
import { FilesHost } from '@/screens/files/components/JobsHost';
import { TourAccessibilityScope, TourHost } from '@/tour';
// Files F2 / F7 (Faran's F17): the File Manager's own settings keys join every backup.
import '@/files/ui/files-backup-keys';

export default function AppLayout() {
  const theme = useTheme();
  const { t } = useTranslation();

  const screenOptions = useMemo(
    () => ({
      ...appStackScreenOptions,
      ...createContentStyleOptions(theme.colors.background),
    }),
    [theme.colors.background],
  );

  const appLockSetupHeaderOptions = useMemo(
    () => createStackHeaderOptions(t('nav.appLockSetup'), theme),
    [t, theme],
  );
  const appLockDisableHeaderOptions = useMemo(
    () => createStackHeaderOptions(t('nav.appLockDisable'), theme),
    [t, theme],
  );
  const appLockChangePinHeaderOptions = useMemo(
    () => createStackHeaderOptions(t('nav.appLockChangePin'), theme),
    [t, theme],
  );
  const appLockRotateRecoveryHeaderOptions = useMemo(
    () => createStackHeaderOptions(t('nav.appLockRotateRecovery'), theme),
    [t, theme],
  );

  // Screens over the tabs open a tab's screen in the tabs below them (see `opensInTabsBelow`).
  const segments: readonly string[] = useSegments();
  const overTabs = segments.length > 1 && segments[1] !== routeGroups.tabs;
  useEffect(() => setTabsInFront(!overTabs), [overTabs]);

  return (
    <ProtectedRouteGuard>
      <AppLockGate>
        <TourAccessibilityScope>
          {/* #299: "Sign in to download" for a server that asks for a user name and password. */}
          <DownloadSignInHost />
          <ReviewPromptHost />
          <AdsHost />
          {/* The one player session, shared by the Player screen and the mini player (outlives the Player screen). */}
          <PlayerSessionHost />
          <IncomingMediaHost />
          <MusicAlarmHost />
          {/* Files F10: Block screenshots for the whole app, and locked folders lock again with the app. */}
          <SecurityHost />
          <KidsHost />
          <Stack screenOptions={screenOptions}>
            <Stack.Screen
              name={appStackRouteNames.tabs}
              options={createHiddenHeaderOptions()}
            />
            <Stack.Screen
              name={appStackRouteNames.watchHistory}
              options={createHiddenHeaderOptions()}
            />
            <Stack.Screen
              name={appStackRouteNames.appLockSetup}
              options={appLockSetupHeaderOptions}
            />
            <Stack.Screen
              name={appStackRouteNames.appLockDisable}
              options={appLockDisableHeaderOptions}
            />
            <Stack.Screen
              name={appStackRouteNames.appLockChangePin}
              options={appLockChangePinHeaderOptions}
            />
            <Stack.Screen
              name={appStackRouteNames.appLockRotateRecovery}
              options={appLockRotateRecoveryHeaderOptions}
            />
            {/* Guide 64: Kids mode can't be swiped away. */}
            <Stack.Screen name={appStackRouteNames.kids} options={{ headerShown: false, gestureEnabled: false, animation: 'fade' }} />
            <Stack.Screen
              name={appStackRouteNames.player}
              options={{
                ...createHiddenHeaderOptions(),
                ...createContentStyleOptions(theme.colors.black),
                animation: 'fade',
              }}
            />
          </Stack>
          {/* Files F8: every delete's Confirm before delete and its "… · Undo" bar (outlives the screen it came from). */}
          <FilesHost />
          <DeleteUndoHost />
          <OrganizeHosts />
          <MiniPlayerOverlay />
          <ClipboardLinkBanner />
        </TourAccessibilityScope>
        {/* The first-launch Browser tour, drawn over everything in the app window (tabs included). */}
        <TourHost />
      </AppLockGate>
    </ProtectedRouteGuard>
  );
}
