import { memo, useCallback, useEffect } from 'react';
import { useFocusEffect, useNavigation } from 'expo-router';
import type { PanGesture } from 'react-native-gesture-handler';

import { Box } from '@/components/base/Box';
import { EmptyState } from '@/components/common/EmptyState';
import { SafeAreaScreen } from '@/components/common/SafeAreaScreen';
import { environment } from '@/constants/environment';
import { useTheme } from '@/hooks/use-theme';
import {
  registerBrowserLoadUrl,
  useQualitySelectionContext,
} from '@/screens/downloads/quality';

import {
  BrowserContainer,
  BrowserHeader,
  BrowserOverflowControls,
  BrowserProgressBar,
  BrowserTabBadge,
  BrowserToolbar,
} from '@/browser/components';
import { AutoHideHeader } from '@/browser/components/BrowserHeader/AutoHideHeader';
import { normalizeAddressBarPosition } from '@/browser/address-bar/address-bar-settings';
import { addressBarVisibility } from '@/browser/address-bar/address-bar-visibility';
import { useSettingsStore } from '@/store/settings';
import { TabUndoSnackbar } from '@/browser/components/TabUndoSnackbar/TabUndoSnackbar';
import { BackgroundTabSnackbar } from '@/browser/components/BackgroundTabSnackbar/BackgroundTabSnackbar';
import { AutoScrollControl } from '@/browser/components/PageScrollControls/AutoScrollControl';
import { ScrollJumpButton } from '@/browser/components/PageScrollControls/ScrollJumpButton';
import { PageEdgeSwipe } from '@/browser/components/SwipeNavigation/PageEdgeSwipe';
import { SwipeArrow } from '@/browser/components/SwipeNavigation/SwipeArrow';
import { useSwipeNavigation } from '@/browser/components/SwipeNavigation/useSwipeNavigation';
import { useVolumeKeyScroll } from '@/browser/hooks/useVolumeKeyScroll';
import { useSelectionMenu } from '@/browser/hooks/useSelectionMenu';
import { useKeyboardShortcuts } from '@/browser/hooks/useKeyboardShortcuts';
import { useTabSleep } from '@/browser/hooks/useTabSleep';
import { SiteNoticeBar } from '@/browser/site-permissions/components/SiteNoticeBar';
import { BookmarksBar } from '@/browser/bookmarks/components/BookmarksBar';
import { BookmarkEditHost } from '@/browser/bookmarks/components/BookmarkSheets';
import { SitePermissionsHost } from '@/browser/site-permissions/components/SitePermissionsSheet';
import { ReaderHost } from '@/browser/reader/components/ReaderView';
import { PageDisplayHost } from '@/browser/page-display/components/PageDisplaySheet';
import { usePageBrightness } from '@/browser/page-display/use-page-brightness';
import { ensureDataSaver } from '@/browser/data-saver/data-saver.service';
import { ensureBrowsingTraffic } from '@/browser/data-saver/browsing-traffic.service';
import { ensureContentBlocking } from '@/browser/blocking/content-blocking.service';
import { ensureSiteBlocking } from '@/browser/blocking/site-blocking.service';
import { ensureIncognito } from '@/browser/incognito/incognito.service';
import { ensureOpenInApp } from '@/browser/open-in-app/open-in-app.service';
import { OpenInAppChip } from '@/browser/open-in-app/components/OpenInAppChip';
import { FormSnippetBar } from '@/browser/form-snippets/components/FormSnippetBar';
import { ShareQrHost } from '@/browser/share-qr/components/ShareQrHost';
import { scheduleCacheLimitCheck } from '@/browser/data-saver/cache-limit.service';
import { FindInPageBar } from '@/browser/find/FindInPageBar';
import { BrowserEngineProvider, useBrowserEngineContext } from '@/browser/engine';
import { useIsWebFullscreen, useWebFullscreenLifecycle } from '@/browser/fullscreen';
import {
  useBrowserEngine,
  useBrowserRouteLifecycle,
  useBrowserSessionContinuity,
  useBrowserHardwareBack,
} from '@/browser/hooks';
import { pendingNavigationService } from '@/browser/services';
import { tabTrail } from '@/browser/navigation/tab-trail.service';
import { ensureTouchScroll } from '@/browser/scroll/touch-scroll.service';
import { useBrowserStore } from '@/browser/stores';
import { tabControllerRegistry } from '@/browser/tabs/tab-controller-registry';
import { tabSnapshots } from '@/browser/tabs/tab-snapshots';
import { navigation, routePaths } from '@/navigation';
import { registerBrowserPage } from '@/navigation/helpers/browser-page';
import { isBrowserHomeUrl } from '@/browser/utils';
import { BrowserMediaDownloadBar, browserMediaActionService } from '@/browser/media-actions';
import { MediaDetectionHost } from '@/media-detection';
import { ProfileSwitcherHost } from '@/browser/components/ProfileSwitcher/ProfileSwitcherHost';
import { InsecurePageBar } from '@/browser/components/SiteInfo/InsecurePageBar';
import { SiteInfoHost } from '@/browser/components/SiteInfo/SiteInfoHost';
import { logPageFlow, safePageHostname } from '@/media-detection/services/page-flow-diagnostics.service';
import { isSameDocumentUrl } from '@/media-detection/utils';
import { useTourTargetRef } from '@/tour/tour-targets';
import { ensureDevtools } from '@/browser/devtools/devtools.service';
import { DevtoolsPanel } from '@/browser/devtools/components/DevtoolsPanel';
import { HighlightsHost } from '@/browser/highlights/components/HighlightsHost';
import { DrawOnPageHost } from '@/browser/draw/components/DrawOnPageHost';
import { ImageTextHost } from '@/browser/image-text/ImageTextSheet';
import { PageImagesHost } from '@/browser/page-tools/PageImagesSheet';
import { TranslateOfferBanner } from '@/browser/language/components/TranslateOfferBanner';
import { CaptureHost } from '@/browser/capture/components/CaptureHost';
import { ensurePdfChoice } from '@/browser/capture/pdf.service';
import { ensureTabGroups } from '@/browser/tabs/tab-groups.service';
import { PENDING_PAGE_WAIT_MS, planPendingNavigation } from '@/browser/services/pending-navigation-plan';

/**
 * BrowserScreen orchestrates only:
 * Initialize engine → Provide engine context → Compose chrome → Render.
 * No business logic belongs here.
 */
export const BrowserScreen = memo(function BrowserScreen() {
  const engine = useBrowserEngine();
  const stack = useNavigation<{ getState: () => { index: number } | undefined; popToTop: () => void }>();

  // "Go to the browser" from anywhere comes back to this page, closing Bookmarks, History… over it (browser-page.ts).
  useEffect(
    () =>
      registerBrowserPage(() => {
        if ((stack.getState()?.index ?? 0) > 0) stack.popToTop();
      }),
    [stack],
  );

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      /** One-shot guard: never re-enter consume for the same requestId. */
      let consumingRequestId: number | null = null;
      /** When the parked navigation in hand started waiting for its tab's page, while the Browser is in front. */
      let waitingSince: { requestId: number; at: number } | null = null;
      let waitTimer: ReturnType<typeof setTimeout> | null = null;

      const tryConsumePending = () => {
        if (cancelled) {
          return;
        }
        const pending = pendingNavigationService.peek();
        logPageFlow('browser_focus', {
          hasPending: Boolean(pending),
        });
        if (!pending) {
          return;
        }
        if (consumingRequestId === pending.requestId) {
          return;
        }

        const store = useBrowserStore.getState();
        const targetExists = store.tabs.some((t) => t.id === pending.targetTabId);
        // Ensure target is active so the mount pool allocates its WebView.
        // Do not load into a different tab's controller while waiting.
        if (targetExists && store.activeTabId !== pending.targetTabId) {
          store.switchTab(pending.targetTabId);
        }

        const controller = targetExists ? tabControllerRegistry.get(pending.targetTabId) : undefined;
        if (!waitingSince || waitingSince.requestId !== pending.requestId) {
          waitingSince = { requestId: pending.requestId, at: Date.now() };
        }
        // A parked address always loads (tester's video 2026-12-11: typed in Search, back on the start page, nothing
        // loading): its tab gone → a new tab; its tab's page not up → mount it, and after a short wait a new tab.
        const plan = planPendingNavigation({
          targetExists,
          targetHasController: Boolean(controller),
          waitedMs: Date.now() - waitingSince.at,
        });

        if (plan.kind === 'mount-and-wait') {
          useBrowserStore.getState().ensureActiveTabMounted();
          if (!waitTimer) {
            waitTimer = setTimeout(() => {
              waitTimer = null;
              tryConsumePending();
            }, PENDING_PAGE_WAIT_MS);
          }
          return;
        }

        consumingRequestId = pending.requestId;
        const consumed = pendingNavigationService.consume(pending.requestId);
        if (!consumed) {
          consumingRequestId = null;
          return;
        }

        logPageFlow('navigation_consumed', {
          hostname: safePageHostname(consumed.url),
        });

        if (plan.kind === 'new-tab' || !controller) {
          // Kept in release builds: the one line that tells a tester's log why the address opened in a new tab.
          console.warn(
            `[VidoraNav] ${targetExists ? 'the tab page did not come up' : 'the tab is gone'}; opening ${safePageHostname(consumed.url)} in a new tab`,
          );
          const created = useBrowserStore
            .getState()
            .createTab(isBrowserHomeUrl(consumed.url) ? undefined : { url: consumed.url });
          if (created.status !== 'CREATED') {
            // Too many tabs: the tab in front takes it rather than nothing loading.
            const front = tabControllerRegistry.get(useBrowserStore.getState().activeTabId);
            front?.loadUrl(consumed.url);
          }
          return;
        }

        const targetTab = useBrowserStore
          .getState()
          .tabs.find((t) => t.id === consumed.targetTabId);
        const current = targetTab?.url ?? useBrowserStore.getState().currentUrl;
        if (isBrowserHomeUrl(current) || !isSameDocumentUrl(current, consumed.url)) {
          logPageFlow('webview_load', { hostname: safePageHostname(consumed.url) });
          controller.loadUrl(consumed.url);
        }
      };

      tryConsumePending();
      const unsubscribe = tabControllerRegistry.subscribe(tryConsumePending);
      return () => {
        cancelled = true;
        if (waitTimer) {
          clearTimeout(waitTimer);
        }
        unsubscribe();
      };
    }, []),
  );

  if (!environment.featureFlags.enableBrowser) {
    return (
      <SafeAreaScreen
        padded
        edges={['top', 'bottom', 'left', 'right']}
        testID="browser-screen-disabled">
        <Box flex={1} center>
          <EmptyState
            title="Browser unavailable"
            description="The in-app browser is disabled for this build."
            icon="web-off"
            testID="browser-disabled-state"
          />
        </Box>
      </SafeAreaScreen>
    );
  }

  return (
    <BrowserEngineProvider value={engine}>
      <BrowserScreenBody />
    </BrowserEngineProvider>
  );
});

const BrowserScreenBody = memo(function BrowserScreenBody() {
  const theme = useTheme();
  useBrowserRouteLifecycle();
  useBrowserSessionContinuity();
  useBrowserHardwareBack();
  // B16 #181: the browser's own brightness while it is in front.
  usePageBrightness();
  // B18: savers (preloading, tab sleep, auto scroll, pictures), browsing data counts, the cache limit check.
  useEffect(() => ensureDataSaver(), []);
  useEffect(() => ensureBrowsingTraffic(), []);
  // B14: ad / tracker rules to the native blocker; the site blocker, time limits and focus mode.
  useEffect(() => ensureContentBlocking(), []);
  useEffect(() => ensureSiteBlocking(), []);
  // B11: the incognito session (profile, wipe, FLAG_SECURE, App Lock on return, download notice).
  useEffect(() => ensureIncognito(), []);
  // B22 #273: watches the page in front for the Open in app chip.
  useEffect(() => ensureOpenInApp(), []);
  // B19: the profile's user scripts and the tools' state.
  useEffect(() => ensureDevtools(), []);
  // B17 #265: PDF links come to the open choice.
  useEffect(() => ensurePdfChoice(), []);
  // B2: tab groups follow the tab list (closed tabs leave their groups; the optional opener grouping).
  useEffect(() => ensureTabGroups(), []);
  // #44: each tab's pages, for Back after its page was unloaded. #53: the finger's scroll speed.
  useEffect(() => tabTrail.ensure(), []);
  useEffect(() => ensureTouchScroll(), []);
  useEffect(() => scheduleCacheLimitCheck(), []);
  const { loadUrl } = useBrowserEngineContext();
  // The Tabs screen (design 2) is a route of the Browser stack now, not a Modal over this screen: it keeps the
  // incognito FLAG_SECURE itself (useTabsScreenPresence), so no overlay state lives here any more.
  useWebFullscreenLifecycle(false);
  const webFullscreenActive = useIsWebFullscreen();
  // B6: Volume keys scroll the page (setting); swipes on the toolbar / page edges go back and forward.
  useVolumeKeyScroll({ overlayOpen: webFullscreenActive });
  const swipe = useSwipeNavigation();
  // B8: Search in pages' text-selection menu (Copy and Share stay Android's own).
  useSelectionMenu();
  // B21 #246: keyboard shortcuts (physical keyboard) through B6's key channel.
  useKeyboardShortcuts();
  // B3 #15: unused tabs sleep (Tabs screen → Tab settings; after an hour by default).
  useTabSleep();
  const pageControlsVisible = !webFullscreenActive;
  // The page area: the tour shows where "Video available" appears (its bottom edge, above the toolbar).
  const pageAreaRef = useTourTargetRef('pageArea');

  useEffect(() => registerBrowserLoadUrl(loadUrl), [loadUrl]);

  const qualitySelection = useQualitySelectionContext();
  // B4 #28: the address bar at the top (default) or at the bottom, just above the toolbar.
  const addressBarPosition = normalizeAddressBarPosition(useSettingsStore((state) => state.addressBarPosition));
  // Light design: the start page is its own screen (header, field, Paste & Go) — the chrome and the toolbar step
  // aside there; the address bar comes back when something asks for it (Paste link, the calculator, a focus request).
  const onStartPage = useBrowserStore((state) => isBrowserHomeUrl(state.currentUrl));
  useEffect(() => {
    addressBarVisibility.setStartPage(onStartPage);
    return () => addressBarVisibility.setStartPage(false);
  }, [onStartPage]);

  const openWithUrl = qualitySelection.openWithUrl;
  const openWithAnalysis = qualitySelection.openWithAnalysis;
  const handleRequestDownload = useCallback(
    async (
      sourceUrl: string,
      options?: {
        referer?: string | null;
        requestContext?: import('@/downloads/types/request-context').MediaRequestContext | null;
      },
    ) => {
      const browserState = browserMediaActionService.getState();
      if (browserState.analysis && browserState.requestContext) {
        openWithAnalysis(browserState.analysis, {
          sourceUrl,
          requestContext: options?.requestContext ?? browserState.requestContext,
          pageUrl: browserState.pageUrl,
        });
        return;
      }
      await openWithUrl(sourceUrl, options);
    },
    [openWithAnalysis, openWithUrl],
  );

  // The tabs badge: a fresh preview of the page in front, then the Tabs screen.
  const openTabs = useCallback(() => {
    const state = useBrowserStore.getState();
    const active = state.tabs.find((tab) => tab.id === state.activeTabId);
    if (active) {
      void tabSnapshots.capture(active);
    }
    navigation.push(routePaths.browserTabs);
  }, []);

  return (
    <SafeAreaScreen
      padded={false}
      edges={['top', 'left', 'right']}
      // The Red theme's band (start page header, address bar) reaches the top of the screen, as in the design.
      safeAreaStyle={theme.colors.headerStyle === 'band' ? { backgroundColor: theme.colors.headerBackground } : undefined}
      testID="browser-screen">
      <MediaDetectionHost />
      <ProfileSwitcherHost />
      <SiteInfoHost />
      {/* B13: Site permissions from the bar or the lock icon. */}
      <SitePermissionsHost />
      {/* B9 #78: Edit bookmark from the star. */}
      <BookmarkEditHost />
      {/* B15 #161: reader mode over the page. */}
      <ReaderHost />
      {/* B16: the Page display (Aa) panel. */}
      <PageDisplayHost />
      {addressBarPosition === 'top' ? (
        <AutoHideHeader position="top">
          <BrowserHeader
            leadingSlot={<BrowserTabBadge onPress={openTabs} />}
            trailingSlot={<BrowserOverflowControls />}
          />
          {/* B9 #81: hides with the address bar. */}
          <BookmarksBar />
        </AutoHideHeader>
      ) : null}
      {addressBarPosition === 'top' ? <BrowserProgressBar /> : null}
      <Box ref={pageAreaRef} collapsable={false} flex={1} style={{ position: 'relative' }}>
        <PageEdgeSwipe leftEdge={swipe.leftEdge} rightEdge={swipe.rightEdge}>
          <BrowserContainer />
        </PageEdgeSwipe>
        <BrowserMediaDownloadBar
          overlayBlocking={webFullscreenActive}
          onRequestDownload={handleRequestDownload}
        />
        <InsecurePageBar visible={pageControlsVisible} />
        <TabUndoSnackbar visible={pageControlsVisible} bottom={12} />
        <BackgroundTabSnackbar visible={pageControlsVisible} bottom={12} />
        <SiteNoticeBar visible={pageControlsVisible} bottom={12} />
        {/* B22 #273: "Open in <app>", once per site per session. */}
        <OpenInAppChip visible={pageControlsVisible} bottom={72} />
        {/* B22 #274: form snippets above the keyboard while a page field has focus. */}
        <FormSnippetBar visible />
        {/* B22 #249 / #30: the QR code and scan result sheets. */}
        <ShareQrHost />
        {/* B19: Menu → Developer tools (only while they are on). */}
        <DevtoolsPanel />
        {/* B23: the highlight sheets, drawing on a page, and "Translate this page?". */}
        <HighlightsHost />
        {/* B17: the page-picture sheet and the PDF open choice. */}
        <CaptureHost />
        <DrawOnPageHost />
        <PageImagesHost />
        {/* #281: the words of a picture on the page. */}
        <ImageTextHost />
        {pageControlsVisible ? <TranslateOfferBanner bottom={MEDIA_BAR_CLEARANCE} /> : null}
        <ScrollJumpButton visible={pageControlsVisible} bottom={PAGE_CONTROLS_BOTTOM} />
        <SwipeArrow shared={swipe.shared} bottom={24} />
        {/* B7: the find bar over the top of the page. */}
        {pageControlsVisible ? <FindInPageBar /> : null}
      </Box>
      {/* B6 #54: between the page and the bars below it. */}
      <AutoScrollControl visible={pageControlsVisible} />
      {addressBarPosition === 'bottom' ? <BrowserProgressBar /> : null}
      {addressBarPosition === 'bottom' ? (
        <AutoHideHeader position="bottom">
          <BookmarksBar />
          <BrowserHeader
            position="bottom"
            leadingSlot={<BrowserTabBadge onPress={openTabs} />}
            trailingSlot={<BrowserOverflowControls />}
          />
        </AutoHideHeader>
      ) : null}
      {onStartPage ? null : <BrowserToolbarDock swipeGesture={swipe.toolbar} />}
    </SafeAreaScreen>
  );
});

/** Thin page-coloured gap between the browser toolbar and the tab bar, so the two bars read as separate. */
const TOOLBAR_DOCK_GAP = 6;

/** Just above the "Video available" bar. */
const MEDIA_BAR_CLEARANCE = 64;

/** B6: the floating scroll controls sit above the "Video available" bar. */
const PAGE_CONTROLS_BOTTOM = 84;

/**
 * The tab bar below already pads for the bottom safe area, so the dock adds none of that — only a thin gap
 * (TOOLBAR_DOCK_GAP) that keeps the toolbar and the tab bar from merging into one block.
 */
const BrowserToolbarDock = memo(function BrowserToolbarDock({ swipeGesture }: { swipeGesture: PanGesture }) {
  const theme = useTheme();

  return (
    // The gap under the toolbar takes the Red theme's band colour, so no line of page colour shows between the toolbar
    // and the red tab bar.
    <Box
      style={{
        paddingBottom: TOOLBAR_DOCK_GAP,
        backgroundColor: theme.colors.headerStyle === 'band' ? theme.colors.bottomNavBackground : theme.colors.background,
      }}>
      <BrowserToolbar swipeGesture={swipeGesture} />
    </Box>
  );
});
