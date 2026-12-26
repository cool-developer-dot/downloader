import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { StyleSheet } from 'react-native';
import { WebView } from 'react-native-webview';
import type {
  ShouldStartLoadRequest,
  WebViewErrorEvent,
  WebViewHttpErrorEvent,
  WebViewMessageEvent,
  WebViewNavigation,
  WebViewNavigationEvent,
  WebViewOpenWindowEvent,
  WebViewProgressEvent,
  WebViewRenderProcessGoneEvent,
  WebViewTerminatedEvent,
} from 'react-native-webview/lib/WebViewTypes';

import { useTheme } from '@/hooks/use-theme';
import { registerNativeObservationScope } from '@/media-detection/adapters/native-observation-scope';
import { useMediaDetectionBridge } from '@/media-detection';
import {
  logBrowserDesktop,
  logBrowserSession,
  logBrowserWebView,
  logBrowserWindow,
  safeBrowserHost,
} from '@/browser/diagnostics';
import { resolvePopupNavigation } from '@/browser/navigation/popup-navigation.service';
import { scrollPositionService } from '@/browser/scroll';
import { openIntentOrExternal } from '@/browser/navigation/external-navigation.service';
import { useTranslation } from '@/localization';

import type { BrowserChromeBridgeBindings } from '@/browser/hooks';
import { BROWSER_WEBVIEW_BLANK, browserUserAgentMode } from '@/browser/constants';
import { resolveWebViewUserAgentForTab } from '@/browser/constants/user-agent';
import { useBrowserEngineContext } from '@/browser/engine';
import { webFullscreen } from '@/browser/fullscreen/web-fullscreen.runtime';
import { useBrowserEngineEvents } from '@/browser/hooks';
import { useBrowserStore } from '@/browser/stores';
import { hardReloadRequests } from '@/browser/services/hard-reload';
import { pagePreload } from '@/browser/preload/page-preload.service';
import { isBrowserHomeUrl } from '@/browser/utils';
import {
  BROWSER_WEBVIEW_CACHE_MODE_DEFAULT,
  BROWSER_WEBVIEW_CACHE_MODE_UA_RELOAD,
  browserWebViewConfiguration,
  resolveScalesPageToFit,
  type BrowserWebViewCacheMode,
} from '@/browser/webview/webview-configuration';
import {
  applyNativeWebViewActivity,
  forgetNativeWebViewActivity,
  isBrowserRouteVisible,
  subscribeBrowserRouteVisible,
} from '@/browser/webview/webview-activity';
import { applyTouchScrollNative, forgetTouchScroll } from '@/browser/scroll/touch-scroll.service';
import { clearTabWebViewTag, setTabWebViewTag } from '@/browser/webview/webview-view-tags';
import { ANTI_FINGERPRINT_PAGE_SCRIPT, DO_NOT_TRACK_PAGE_SCRIPT } from '@/browser/privacy/privacy-page-script';
import { SPELL_CHECK_OFF_PAGE_SCRIPT } from '@/browser/startup/spell-check';
import { tabAudio } from '@/browser/tab-sound/tab-audio.service';
import { tabAudioScript } from '@/browser/tab-sound/tab-audio-script';
import { SITE_PERMISSION_PAGE_SCRIPT } from '@/browser/site-permissions/site-permission-script';
import { readerMode } from '@/browser/reader/reader-mode.service';
import { handlePageSelectionMessage } from '@/browser/page-tools/page-selection.service';
import { applyPageDisplayNative, pageDisplayNative, usePageDisplay } from '@/browser/page-display/use-page-display';
import { applySaverNative, saverNative, useSaverEffects } from '@/browser/data-saver/data-saver.service';
import { LITE_PAGE_SCRIPT } from '@/browser/data-saver/data-saver-settings';
import { webViewSourceFor } from '@/browser/data-saver/source-headers';
import { AUTOPLAY_AFTER_TAP_SCRIPT, AUTOPLAY_BLOCK_ALL_SCRIPT, autoplayNeedsTap } from '@/browser/blocking/blocking-settings';
import { useAutoplayPolicy } from '@/browser/blocking/autoplay.service';
import { applyBlockingPage, blockingNative } from '@/browser/blocking/content-blocking.service';
import { isIncognitoTabId, liveIncognitoProfile } from '@/browser/incognito/incognito-state';
import {
  forgetIncognitoWebView,
  useIncognitoVerified,
  verifyIncognitoWebView,
} from '@/browser/incognito/incognito.service';
import { FORM_FIELD_SCRIPT } from '@/browser/form-snippets/form-snippets';
import { devtoolsDocumentStartScript, devtoolsUserAgent, emulatedWidth, userScriptsAtEnd } from '@/browser/devtools/devtools-core';
import { parseAnnotateMessage } from '@/browser/highlights/highlights-core';
import { bindHighlightsInjector, onRestored, restoreHighlights } from '@/browser/highlights/highlights.service';
import { LANGUAGE_MESSAGE_SCRIPT } from '@/browser/language/language-detect';
import { onPageLanguage } from '@/browser/language/translate-offer.service';
import {
  bindDevtoolsInjector,
  handleDevtoolsMessage,
  resetTabPage,
  useTabDevtools,
  useUserScripts,
} from '@/browser/devtools/devtools.service';
import { bindSnippetInserter, handleFormFieldMessage } from '@/browser/form-snippets/form-snippets.service';
import {
  isJavaScriptAllowed,
  normalizeCookiePolicy,
  parseJavaScriptExceptions,
} from '@/browser/privacy/privacy-settings';
import { useSettingsStore } from '@/store/settings';

/**
 * Page DevTools in a pipeline-trace build (EXPO_PUBLIC_VIDORAX_PIPELINE_TRACE=1, inlined at bundle time) — a device-test
 * build only; debug builds already have them and a normal release never does.
 */
const TRACE_BUILD_WEBVIEW_DEBUGGING = process.env.EXPO_PUBLIC_VIDORAX_PIPELINE_TRACE === '1';

export type BrowserWebViewProps = {
  testID?: string;
  chromeBridge: BrowserChromeBridgeBindings;
  /** Phase 3B — owning tab + whether this instance drives chrome. */
  tabId?: string;
  isActive?: boolean;
};

function computePullToRefreshEnabled(state: {
  currentUrl: string;
  isLoading: boolean;
  error: unknown;
}): boolean {
  return !isBrowserHomeUrl(state.currentUrl) && !state.isLoading && state.error == null;
}

/**
 * Thin WebView host. Renders and reports events only — no domain logic.
 * Media detection + browser chrome are passive observers (inject + onMessage).
 */
export const BrowserWebView = memo(function BrowserWebView({
  testID = 'browser-webview',
  chromeBridge,
  tabId,
  isActive = true,
}: BrowserWebViewProps) {
  const theme = useTheme();
  const { t } = useTranslation();
  const {
    webViewRef,
    sourceUri,
    webViewKey,
    reload,
    stopLoading,
    loadUrl,
    navigationEpochRef,
    webViewInstanceGenerationRef,
  } = useBrowserEngineContext();
  const {
    onNavigationStateChange,
    onLoadStart,
    onLoadEnd,
    onLoadProgress,
    onError,
    onHttpError,
    onContentProcessDidTerminate,
    onRenderProcessGone,
    onShouldStartLoadWithRequest,
  } = useBrowserEngineEvents();
  const {
    injectedJavaScript: mediaInjected,
    injectedJavaScriptBeforeContentLoaded: mediaBeforeContent,
    onMessage: onMediaDetectionMessage,
  } = useMediaDetectionBridge();

  // B12: the privacy settings that are WebView props (per profile, B20).
  const cookiePolicy = useSettingsStore((s) => normalizeCookiePolicy(s.cookiePolicy));
  const doNotTrack = useSettingsStore((s) => s.doNotTrack === true);
  const antiFingerprint = useSettingsStore((s) => s.antiFingerprint === true);
  // B18 #184: Save-Data: on while the Data saver setting is on (with the DNT headers, in the source).
  const saveData = useSettingsStore((s) => s.dataSaver === true);
  // B21 #237: Spell check off — pages get a document-start script that turns it off in their fields.
  const spellCheckOff = useSettingsStore((s) => s.spellCheck === false);
  // B3 #8 / #220: a muted or turned-down tab's next pages start with its sound settings.
  useSyncExternalStore(tabAudio.subscribe, tabAudio.getVersion, tabAudio.getVersion);
  const tabAudioState = tabId && tabAudio.isAdjusted(tabId) ? tabAudio.get(tabId) : null;
  const tabAudioStart = tabAudioState ? tabAudioScript(tabAudioState.muted, tabAudioState.volume) : '';
  const javaScriptDefault = useSettingsStore((s) => s.javaScript !== false);
  const javaScriptExceptionsRaw = useSettingsStore((s) => s.javaScriptExceptions);
  const javaScriptExceptions = useMemo(
    () => parseJavaScriptExceptions(javaScriptExceptionsRaw),
    [javaScriptExceptionsRaw],
  );
  const owningTabUrl = useBrowserStore((s) =>
    tabId ? (s.tabs.find((tab) => tab.id === tabId)?.url ?? '') : s.currentUrl,
  );
  // #135: the site this tab is on decides; the navigation guard reloads through the browser when the next site differs.
  const javaScriptEnabled = isJavaScriptAllowed(owningTabUrl, javaScriptDefault, javaScriptExceptions);
  // B16: Page display — text size, force dark, the page script, and the native layout / colour filter.
  const pageDisplay = usePageDisplay({ tabId, url: owningTabUrl, webViewRef });
  // B18 #188: Lite mode's page style (animations off) for the pages that load while it is on.
  const pageAnimationsOff = useSaverEffects().pageAnimationsOff;
  // B14 #187 / #218: the autoplay policy for this tab's site ('sound' = WebView's own rule: sound needs a tap).
  const autoplayPolicy = useAutoplayPolicy(owningTabUrl);
  const autoplayBlockAll = autoplayPolicy === 'all';
  const autoplayAfterTap = !autoplayBlockAll;
  // B11: an incognito tab's WebView is created in the session's profile (the `webProfile` prop, read natively when the
  // view is created — it can't change later) and loads nothing but a blank page until that is confirmed (fail closed).
  const incognitoTab = isIncognitoTabId(tabId);
  const [incognitoProfile] = useState(() => (incognitoTab ? liveIncognitoProfile() : null));
  const incognitoVerified = useIncognitoVerified(tabId);
  // B19: Developer tools — while off (the default) nothing of theirs reaches the page (devtoolsDocumentStartScript).
  const devtoolsOn = useSettingsStore((s) => s.devTools === true);
  // B23 #263: the page's language is read only while the offer is on.
  const offerTranslate = useSettingsStore((s) => s.offerTranslate !== false);
  const tabDevtools = useTabDevtools(tabId);
  const userScripts = useUserScripts();
  const devtoolsStart = useMemo(
    () => devtoolsDocumentStartScript({ enabled: devtoolsOn, tab: tabDevtools, scripts: userScripts, incognito: incognitoTab }),
    [devtoolsOn, incognitoTab, tabDevtools, userScripts],
  );
  // B22 #274: the focused-field script only while the user has form snippets (otherwise nothing is injected).
  const snippetsOn = useSettingsStore((s) => typeof s.formSnippets === 'string' && s.formSnippets.length > 2);
  // B14 #276–#278: a tab showing "This site is blocked" keeps its WebView paused (like a parked tab).
  const siteBlocked = useBrowserStore((s) =>
    (tabId ? s.tabs.find((tab) => tab.id === tabId)?.error?.code : s.error?.code) === 'site_blocked',
  );

  const [pullToRefreshEnabled, setPullToRefreshEnabled] = useState(() =>
    computePullToRefreshEnabled(useBrowserStore.getState()),
  );

  const [cacheMode, setCacheMode] = useState<BrowserWebViewCacheMode>(
    BROWSER_WEBVIEW_CACHE_MODE_DEFAULT,
  );
  // B6 #42 Hard reload: one reload without the HTTP cache (the desktop-mode switch's LOAD_NO_CACHE path);
  // finalizeLoadEnd puts the cache mode back. The counter re-runs it while the cache mode is already off.
  const [hardReloadSeq, setHardReloadSeq] = useState(0);
  /** Asked for, not started yet: a load that ends meanwhile (the one just stopped) must not put the cache back. */
  const hardReloadWaitingRef = useRef(false);

  useEffect(() => {
    if (!tabId) return undefined;
    return hardReloadRequests.subscribe((requested) => {
      if (requested !== tabId) return;
      const tab = useBrowserStore.getState().tabs.find((t) => t.id === tabId);
      if (!tab || isBrowserHomeUrl(tab.url)) return;
      if (tab.loading) stopLoading();
      hardReloadWaitingRef.current = true;
      setCacheMode(BROWSER_WEBVIEW_CACHE_MODE_UA_RELOAD);
      setHardReloadSeq((seq) => seq + 1);
    });
  }, [stopLoading, tabId]);

  // React Native runs view commands (reload) before the property changes of the same frame, so a reload sent with the
  // new cache mode still used the saved copies. Two frames later the WebView has the new mode for certain.
  useEffect(() => {
    if (!hardReloadWaitingRef.current || cacheMode !== BROWSER_WEBVIEW_CACHE_MODE_UA_RELOAD) {
      return undefined;
    }
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        hardReloadWaitingRef.current = false;
        reload();
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [cacheMode, hardReloadSeq, reload]);

  useEffect(() => {
    return useBrowserStore.subscribe((state) => {
      const next = computePullToRefreshEnabled(state);
      setPullToRefreshEnabled((prev) => (prev === next ? prev : next));
    });
  }, []);

  const desktopMode = useBrowserStore((state) => {
    if (tabId) {
      const tab = state.tabs.find((t) => t.id === tabId);
      if (tab) {
        return tab.desktopMode;
      }
    }
    return state.desktopMode;
  });
  const tabUrl = useBrowserStore((state) => {
    if (tabId) {
      return state.tabs.find((t) => t.id === tabId)?.url ?? state.currentUrl;
    }
    return state.currentUrl;
  });
  const tabLoading = useBrowserStore((state) => {
    if (tabId) {
      return state.tabs.find((t) => t.id === tabId)?.loading ?? state.isLoading;
    }
    return state.isLoading;
  });

  // Only the active tab's WebView runs, and only while the Browser route is in front; every other one is paused
  // natively (see webview-activity.ts).
  const browserRouteVisible = useSyncExternalStore(subscribeBrowserRouteVisible, isBrowserRouteVisible);
  const runsPage = isActive && browserRouteVisible && !siteBlocked;

  const nativeViewTagRef = useRef<number | null>(null);
  const nativeScopeCleanupRef = useRef<(() => void) | null>(null);
  const bindNativeScope = useCallback((tag = nativeViewTagRef.current, pageUrl = tabUrl) => {
    if (tag == null || !tabId) return;
    if (nativeViewTagRef.current != null && nativeViewTagRef.current !== tag) {
      forgetNativeWebViewActivity(nativeViewTagRef.current);
    }
    nativeViewTagRef.current = tag;
    setTabWebViewTag(tabId, tag);
    // B16: the native layout / colour matrix for the page now loading (its own site's values).
    applyPageDisplayNative(tag, pageUrl);
    // B18: pictures off / software layer for the page now loading.
    applySaverNative(tag, pageUrl);
    // B6 #53: the finger's scroll speed.
    applyTouchScrollNative(tag);
    // B14: the page's site, for "Allow ads on this site" (only while ad or tracker blocking is on).
    applyBlockingPage(tag, pageUrl);
    // B11: confirm an incognito WebView is in the session's profile before its page loads.
    if (tabId && isIncognitoTabId(tabId)) void verifyIncognitoWebView(tabId, tag);
    applyNativeWebViewActivity(tag, runsPage);
    const previousCleanup = nativeScopeCleanupRef.current;
    nativeScopeCleanupRef.current = registerNativeObservationScope(tag, {
      tabId, navigationEpoch: navigationEpochRef.current, pageUrl, active: isActive,
    });
    previousCleanup?.();
  }, [isActive, navigationEpochRef, runsPage, tabId, tabUrl]);
  // WebView exposes imperative commands, not a host ref. Native events carry
  // the actual wrapper tag, which matches VidoraWeb's NetworkMediaObservation.viewTag.
  //
  // Bind on the inputs that define the scope (tab, page, active) — not on every
  // render. The dependency-free version re-registered the native observation
  // scope on each parent re-render (progress ticks included), which is pure
  // churn on the JS thread. Loads re-bind explicitly from onLoadStart, so a
  // same-URL reload still moves the scope to the new navigation epoch.
  useLayoutEffect(() => {
    bindNativeScope();
  }, [bindNativeScope]);

  useEffect(
    () => () => {
      nativeScopeCleanupRef.current?.();
      nativeScopeCleanupRef.current = null;
      if (nativeViewTagRef.current != null) {
        forgetNativeWebViewActivity(nativeViewTagRef.current);
        pageDisplayNative.forget(nativeViewTagRef.current);
        saverNative.forget(nativeViewTagRef.current);
        blockingNative.forget(nativeViewTagRef.current);
      }
      if (tabId) {
        clearTabWebViewTag(tabId, nativeViewTagRef.current);
        if (nativeViewTagRef.current != null) forgetTouchScroll(nativeViewTagRef.current);
        // B11: a later WebView for this incognito tab (after sleep / the mount pool) is checked again.
        forgetIncognitoWebView(tabId);
      }
      // A queued scroll inject must never reach a WebView that is going away.
      scrollPositionService.cancelRestore(tabId);
    },
    [tabId],
  );

  const mountLoggedRef = useRef(false);
  const previousSourceRef = useRef(sourceUri);
  /** Tab-scoped: one intentional UA reload at a time for THIS WebView only. */
  const desktopReloadPendingRef = useRef(false);
  /** Coalesce rapid toggles to the latest desired mode. */
  const desiredDesktopModeRef = useRef(desktopMode);
  /** When user toggles mid-load, finish current load then reload once. */
  const deferredDesktopReloadRef = useRef(false);
  /**
   * UA prop must commit before reload() — same-effect setState+reload used the OLD UA.
   * Set when appliedDesktopMode is updated; cleared when reload() fires.
   */
  const pendingUaCommitReloadRef = useRef(false);
  const reloadGenerationRef = useRef(0);
  const pendingDesktopReloadReasonRef = useRef<string>('user_or_platform_toggle');

  useEffect(() => {
    if (!mountLoggedRef.current) {
      mountLoggedRef.current = true;
      logBrowserWebView({
        event: 'mount',
        safeHost: safeBrowserHost(sourceUri),
        webViewInstanceGeneration: webViewInstanceGenerationRef.current,
      });
      logBrowserSession({
        sessionEvent: 'webview_mount',
        sessionTransitionCategory: 'webview_mount_shared_cookie_jar',
        cookiesEnabled: true,
        cookieAuthority: 'android_webview_cookie_manager',
        sharedCookiesEnabled: browserWebViewConfiguration.sharedCookiesEnabled,
        thirdPartyCookiesEnabled: browserWebViewConfiguration.thirdPartyCookiesEnabled,
        thirdPartyCookiePolicy: 'accept_for_webview',
        domStorageEnabled: browserWebViewConfiguration.domStorageEnabled,
        incognitoEnabled: browserWebViewConfiguration.incognito,
        cookieContextAvailable: true,
        webViewInstanceGeneration: webViewInstanceGenerationRef.current,
        uaMode: browserUserAgentMode(desktopMode),
      });
      logBrowserDesktop({
        event: 'mount_restore',
        tabId: tabId ?? null,
        toMode: browserUserAgentMode(desktopMode),
        mountState: isActive ? 'MOUNTED_ACTIVE' : 'MOUNTED_INACTIVE',
        isActive,
      });
    }
    return () => {
      logBrowserWebView({ event: 'unmount' });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount/unmount lifecycle only
  }, []);

  useEffect(() => {
    if (previousSourceRef.current !== sourceUri) {
      logBrowserWebView({
        event: 'source_prop',
        fromHost: safeBrowserHost(previousSourceRef.current),
        toHost: safeBrowserHost(sourceUri),
      });
      previousSourceRef.current = sourceUri;
    }
  }, [sourceUri]);

  const previousDesktopModeRef = useRef(desktopMode);
  /**
   * Freeze WebView userAgent prop while a document is loading — RN applies UA
   * immediately even when reload is deferred; mid-load mutation aborts TikTok.
   * Initialized from THIS tab's desktopMode (evicted restore applies UA before load).
   */
  const [appliedDesktopMode, setAppliedDesktopMode] = useState(desktopMode);

  // Chrome loadUrl pairs platform Desktop with sourceUri — sync THIS tab's UA only.
  // Do not depend on desktopMode here: user toggles are owned by the transition effect.
  useEffect(() => {
    const tabDesktop = tabId
      ? useBrowserStore.getState().tabs.find((t) => t.id === tabId)?.desktopMode
      : useBrowserStore.getState().desktopMode;
    const mode = tabDesktop ?? desktopMode;
    desiredDesktopModeRef.current = mode;
    setAppliedDesktopMode(mode);
    previousDesktopModeRef.current = mode;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional chrome source pairing only
  }, [sourceUri]);

  const executeDesktopReload = useCallback(
    (toMode: boolean, reason: string) => {
      if (desktopReloadPendingRef.current) {
        // Coalesce: keep desired mode; finish current UA reload then settle effect may re-run.
        desiredDesktopModeRef.current = toMode;
        deferredDesktopReloadRef.current = true;
        return;
      }
      if (isBrowserHomeUrl(tabUrl)) {
        setAppliedDesktopMode(toMode);
        previousDesktopModeRef.current = toMode;
        deferredDesktopReloadRef.current = false;
        pendingUaCommitReloadRef.current = false;
        return;
      }

      // Owning-tab Desktop reload may complete while parked (switch-during-reload).
      // Never retarget another tab; only abort when this WebView is gone (unmount cleanup).

      reloadGenerationRef.current += 1;
      desktopReloadPendingRef.current = true;
      deferredDesktopReloadRef.current = false;
      desiredDesktopModeRef.current = toMode;
      previousDesktopModeRef.current = toMode;
      pendingDesktopReloadReasonRef.current = reason;
      setCacheMode(BROWSER_WEBVIEW_CACHE_MODE_UA_RELOAD);

      // Apply UA on this commit; reload() runs after appliedDesktopMode paints
      // so react-native-webview receives the new userAgent before the document reload.
      pendingUaCommitReloadRef.current = true;
      setAppliedDesktopMode(toMode);

      logBrowserDesktop({
        event: 'ua_commit_scheduled',
        tabId: tabId ?? null,
        toMode: browserUserAgentMode(toMode),
        isActive,
        reloadGeneration: reloadGenerationRef.current,
        cacheMode: BROWSER_WEBVIEW_CACHE_MODE_UA_RELOAD,
        reason,
      });
    },
    [isActive, tabId, tabUrl],
  );

  // After appliedDesktopMode commits → WebView userAgent prop updates → one reload.
  useEffect(() => {
    if (!pendingUaCommitReloadRef.current) {
      return;
    }
    if (appliedDesktopMode !== desiredDesktopModeRef.current) {
      return;
    }
    if (isBrowserHomeUrl(tabUrl)) {
      pendingUaCommitReloadRef.current = false;
      desktopReloadPendingRef.current = false;
      return;
    }

    pendingUaCommitReloadRef.current = false;
    const generation = reloadGenerationRef.current;
    logBrowserDesktop({
      event: 'reload_started',
      tabId: tabId ?? null,
      toMode: browserUserAgentMode(appliedDesktopMode),
      isActive,
      reloadGeneration: generation,
      cacheMode: BROWSER_WEBVIEW_CACHE_MODE_UA_RELOAD,
      reason: pendingDesktopReloadReasonRef.current,
    });
    reload();
  }, [appliedDesktopMode, isActive, reload, tabId, tabUrl]);

  useEffect(() => {
    desiredDesktopModeRef.current = desktopMode;

    if (previousDesktopModeRef.current === desktopMode) {
      return;
    }

    const fromMode = previousDesktopModeRef.current;

    logBrowserDesktop({
      event: 'toggle_requested',
      tabId: tabId ?? null,
      fromMode: browserUserAgentMode(fromMode),
      toMode: browserUserAgentMode(desktopMode),
      isActive,
      wasLoading: tabLoading,
    });

    // Mid-load: freeze applied UA; coalesce to final desired; reload once after settle.
    if (tabLoading) {
      previousDesktopModeRef.current = desktopMode;
      deferredDesktopReloadRef.current = true;
      logBrowserDesktop({
        event: 'reload_deferred',
        tabId: tabId ?? null,
        toMode: browserUserAgentMode(desktopMode),
        wasLoading: true,
        isActive,
      });
      logBrowserSession({
        sessionEvent: 'desktop_mode_change',
        uaMode: browserUserAgentMode(desktopMode),
        webViewRemounted: false,
        cookieContextAvailable: true,
        deferredReload: true,
        webViewInstanceGeneration: webViewInstanceGenerationRef.current,
      });
      return;
    }

    if (desktopReloadPendingRef.current) {
      previousDesktopModeRef.current = desktopMode;
      deferredDesktopReloadRef.current = true;
      logBrowserDesktop({
        event: 'reload_deferred',
        tabId: tabId ?? null,
        toMode: browserUserAgentMode(desktopMode),
        reason: 'reload_in_flight',
        isActive,
      });
      return;
    }

    logBrowserSession({
      sessionEvent: 'desktop_mode_change',
      uaMode: browserUserAgentMode(desktopMode),
      webViewRemounted: false,
      cookieContextAvailable: true,
      webViewInstanceGeneration: webViewInstanceGenerationRef.current,
    });

    executeDesktopReload(desktopMode, 'user_or_platform_toggle');
  }, [
    desktopMode,
    executeDesktopReload,
    isActive,
    tabId,
    tabLoading,
    webViewInstanceGenerationRef,
  ]);

  // After load settles: apply coalesced desired mode + at most one deferred reload.
  useEffect(() => {
    if (tabLoading) {
      return;
    }
    if (!deferredDesktopReloadRef.current) {
      return;
    }
    executeDesktopReload(desiredDesktopModeRef.current, 'deferred_after_load');
  }, [executeDesktopReload, tabLoading]);

  // Become-active reconcile: if applied UA drifted from desired while parked, one reload.
  useEffect(() => {
    if (!isActive) {
      return;
    }
    if (desktopReloadPendingRef.current || tabLoading) {
      return;
    }
    if (appliedDesktopMode === desktopMode) {
      return;
    }
    desiredDesktopModeRef.current = desktopMode;
    executeDesktopReload(desktopMode, 'activate_reconcile');
  }, [appliedDesktopMode, desktopMode, executeDesktopReload, isActive, tabLoading]);

  // B19 #226 / #227: a user agent chosen in Developer tools (or an emulated device's) wins while the tools are on.
  const devtoolsUa = devtoolsUserAgent(tabDevtools, devtoolsOn);
  const userAgent = useMemo(
    () => devtoolsUa ?? resolveWebViewUserAgentForTab({ desktopMode: appliedDesktopMode }),
    [appliedDesktopMode, devtoolsUa],
  );
  // B19: after the new user agent / page width has been committed, the page loads again with it.
  const devtoolsLoadKey = `${devtoolsUa ?? ''}|${devtoolsOn ? (emulatedWidth(tabDevtools.device) ?? '') : ''}`;
  const devtoolsLoadKeyRef = useRef(devtoolsLoadKey);
  useEffect(() => {
    if (devtoolsLoadKeyRef.current === devtoolsLoadKey) return;
    devtoolsLoadKeyRef.current = devtoolsLoadKey;
    if (!isBrowserHomeUrl(tabUrl)) reload();
  }, [devtoolsLoadKey, reload, tabUrl]);

  /** Per-tab viewport: Desktop → wide+overview; Mobile → no leftover desktop viewport. */
  const scalesPageToFit = useMemo(
    () => resolveScalesPageToFit(appliedDesktopMode),
    [appliedDesktopMode],
  );

  useEffect(() => {
    logBrowserDesktop({
      event: 'ua_resolved',
      tabId: tabId ?? null,
      toMode: browserUserAgentMode(appliedDesktopMode),
      isActive,
      uaOmitted: userAgent == null,
      scalesPageToFit,
    });
  }, [appliedDesktopMode, isActive, scalesPageToFit, tabId, userAgent]);

  // #115: the pages the browser opens itself carry the Do Not Track headers; B18 #184 adds Save-Data: on (Data saver).
  const webViewSource = useMemo(
    () =>
      incognitoVerified ? webViewSourceFor(sourceUri, { doNotTrack, saveData }) : { uri: BROWSER_WEBVIEW_BLANK },
    [doNotTrack, incognitoVerified, saveData, sourceUri],
  );

  const injectedJavaScript = useMemo(
    () => `${chromeBridge.injectedJavaScript}\n${mediaInjected}`,
    [chromeBridge.injectedJavaScript, mediaInjected],
  );

  const injectedJavaScriptBeforeContentLoaded = useMemo(
    () =>
      // B13: every page's location / camera / mic / notification requests and pop-ups without a tap are answered
      // in the page (site-permission-script.ts).
      `${chromeBridge.injectedJavaScriptBeforeContentLoaded}\n${mediaBeforeContent}\n${SITE_PERMISSION_PAGE_SCRIPT}${
        doNotTrack ? `\n${DO_NOT_TRACK_PAGE_SCRIPT}` : ''
      }${antiFingerprint ? `\n${ANTI_FINGERPRINT_PAGE_SCRIPT}` : ''}${spellCheckOff ? `\n${SPELL_CHECK_OFF_PAGE_SCRIPT}` : ''}${tabAudioStart ? `\n${tabAudioStart}` : ''}${
        // B14 #187 / #218: Block all — nothing plays until the user taps (after B3's wrapper; either order works).
        autoplayBlockAll ? `
${AUTOPLAY_BLOCK_ALL_SCRIPT}` : ''
      }${
        // Otherwise: a video the user opened that is ready late (a slow connection) starts, instead of staying black.
        autoplayAfterTap ? `
${AUTOPLAY_AFTER_TAP_SCRIPT}` : ''
      }\n${
        // B16: font style, Urdu in Nastaliq, Force enable zoom (page-display-script.ts).
        pageDisplay.script
      }${devtoolsStart ? `
${devtoolsStart}` : ''}${snippetsOn ? `
${FORM_FIELD_SCRIPT}` : ''}${pageAnimationsOff ? `
${LITE_PAGE_SCRIPT}` : ''}`,
    [
      antiFingerprint,
      autoplayAfterTap,
      autoplayBlockAll,
      devtoolsStart,
      snippetsOn,
      chromeBridge.injectedJavaScriptBeforeContentLoaded,
      doNotTrack,
      mediaBeforeContent,
      pageAnimationsOff,
      pageDisplay.script,
      spellCheckOff,
      tabAudioStart,
    ],
  );

  const finalizeLoadEnd = useCallback(
    (url: string) => {
      if (cacheMode !== BROWSER_WEBVIEW_CACHE_MODE_DEFAULT && !hardReloadWaitingRef.current) {
        setCacheMode(BROWSER_WEBVIEW_CACHE_MODE_DEFAULT);
      }
      if (desktopReloadPendingRef.current) {
        desktopReloadPendingRef.current = false;
        logBrowserDesktop({
          event: 'reload_completed',
          tabId: tabId ?? null,
          toMode: browserUserAgentMode(appliedDesktopMode),
          isActive,
          reloadGeneration: reloadGenerationRef.current,
          cacheMode: BROWSER_WEBVIEW_CACHE_MODE_DEFAULT,
          safeHost: safeBrowserHost(url),
        });
      }
      onLoadEnd(url);
      // B23 #261: this page's highlights again; #263: its language (for "Translate this page?"). Never in incognito.
      if (tabId && !incognitoTab && !isBrowserHomeUrl(url)) {
        void restoreHighlights(tabId, url);
        if (offerTranslate && isActive) webViewRef.current?.injectJavaScript(LANGUAGE_MESSAGE_SCRIPT);
      }
      // B19 #199: the user's end-time scripts (each isolated; they check the page address themselves). Nothing while off.
      for (const script of userScriptsAtEnd({ enabled: devtoolsOn, scripts: userScripts, incognito: incognitoTab })) {
        webViewRef.current?.injectJavaScript(`${script}
true;`);
      }
      // B6 #55: the page in front names its next page → fetch it ahead (Preload pages).
      if (isActive && !isBrowserHomeUrl(url)) {
        pagePreload.afterPageLoad((script) => webViewRef.current?.injectJavaScript(script));
      }
    },
    [appliedDesktopMode, cacheMode, devtoolsOn, incognitoTab, isActive, offerTranslate, onLoadEnd, tabId, userScripts, webViewRef],
  );

  useEffect(() => {
    return () => {
      if (desktopReloadPendingRef.current || deferredDesktopReloadRef.current) {
        logBrowserDesktop({
          event: 'reload_aborted_tab_closed',
          tabId: tabId ?? null,
          reloadGeneration: reloadGenerationRef.current,
        });
      }
      desktopReloadPendingRef.current = false;
      deferredDesktopReloadRef.current = false;
      pendingUaCommitReloadRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- true unmount only (not isActive flips)
  }, []);

  // B23 #261: highlights run their page scripts (anchor request, marking) in this tab.
  useEffect(() => {
    if (!tabId) return undefined;
    return bindHighlightsInjector(tabId, (script) => webViewRef.current?.injectJavaScript(script));
  }, [tabId, webViewRef]);

  // B19: Developer tools run their commands in this tab's page (only while they are on).
  useEffect(() => {
    if (!devtoolsOn || !tabId) return undefined;
    return bindDevtoolsInjector(tabId, (script) => webViewRef.current?.injectJavaScript(script));
  }, [devtoolsOn, tabId, webViewRef]);

  // B22 #274: the tab in front inserts the snippet the user taps into its focused field.
  useEffect(() => {
    if (!isActive || !tabId) return undefined;
    return bindSnippetInserter(tabId, (script) => webViewRef.current?.injectJavaScript(script));
  }, [isActive, tabId, webViewRef]);

  // A fullscreen page that navigates away, crashes or unmounts sends no `fullscreenchange`: forget it here.
  useEffect(() => {
    const ownTabId = tabId;
    return () => {
      if (ownTabId) {
        webFullscreen.onPageGone(ownTabId, 'unmount');
      }
    };
  }, [tabId]);

  const handleLoadStart = useCallback(
    (event: WebViewNavigationEvent | WebViewErrorEvent) => {
      webFullscreen.onPageGone(tabId ?? useBrowserStore.getState().activeTabId, 'navigation');
      onLoadStart(event.nativeEvent.url);
      // B19: the old page's console, network list etc. go with it.
      if (tabId) resetTabPage(tabId);
      const target = (event.nativeEvent as { target?: number }).target;
      bindNativeScope(typeof target === 'number' ? target : nativeViewTagRef.current, event.nativeEvent.url);
    },
    [bindNativeScope, onLoadStart, tabId],
  );

  const handleLoadEnd = useCallback(
    (event: WebViewNavigationEvent | WebViewErrorEvent) => {
      finalizeLoadEnd(event.nativeEvent.url);
    },
    [finalizeLoadEnd],
  );

  const handleProgress = useCallback(
    (event: WebViewProgressEvent) => {
      onLoadProgress(event);
    },
    [onLoadProgress],
  );

  const handleError = useCallback(
    (event: WebViewErrorEvent) => {
      if (cacheMode !== BROWSER_WEBVIEW_CACHE_MODE_DEFAULT && !hardReloadWaitingRef.current) {
        setCacheMode(BROWSER_WEBVIEW_CACHE_MODE_DEFAULT);
      }
      desktopReloadPendingRef.current = false;
      onError(event);
    },
    [cacheMode, onError],
  );

  const handleHttpError = useCallback(
    (event: WebViewHttpErrorEvent) => {
      onHttpError(event);
    },
    [onHttpError],
  );

  const handleNavigationStateChange = useCallback(
    (navState: WebViewNavigation) => {
      onNavigationStateChange(navState);
      bindNativeScope(nativeViewTagRef.current, navState.url);
    },
    [bindNativeScope, onNavigationStateChange],
  );

  const handleShouldStartLoadWithRequest = useCallback(
    (request: ShouldStartLoadRequest) => {
      // B18: a new top-level page gets its pictures setting before it starts loading (the load start is later).
      if (
        (request as { isTopFrame?: boolean }).isTopFrame !== false &&
        /^https?:/i.test(request.url) &&
        nativeViewTagRef.current != null
      ) {
        applySaverNative(nativeViewTagRef.current, request.url);
      }
      return onShouldStartLoadWithRequest(request);
    },
    [onShouldStartLoadWithRequest],
  );

  const handleContentProcessDidTerminate = useCallback(
    (event: WebViewTerminatedEvent) => {
      webFullscreen.onPageGone(tabId ?? useBrowserStore.getState().activeTabId, 'render_process_gone');
      onContentProcessDidTerminate(event);
    },
    [onContentProcessDidTerminate, tabId],
  );

  const handleRenderProcessGone = useCallback(
    (event: WebViewRenderProcessGoneEvent) => {
      webFullscreen.onPageGone(tabId ?? useBrowserStore.getState().activeTabId, 'render_process_gone');
      onRenderProcessGone(event);
    },
    [onRenderProcessGone, tabId],
  );

  const handleOpenWindow = useCallback(
    (event: WebViewOpenWindowEvent) => {
      const targetUrl = event.nativeEvent.targetUrl;
      const decision = resolvePopupNavigation(targetUrl);
      const navId = navigationEpochRef.current;

      logBrowserWindow(navId, {
        event: 'popup',
        safeHost: safeBrowserHost(targetUrl),
        handled: decision.action !== 'ignore',
        strategy:
          decision.action === 'load_in_browser'
            ? 'current_webview'
            : decision.action === 'open_external'
              ? 'external'
              : 'unsupported',
        decisionReason: decision.action === 'ignore' ? decision.reason : decision.action,
      });

      if (decision.action === 'load_in_browser') {
        loadUrl(decision.url);
        return;
      }

      if (decision.action === 'open_external') {
        const owningTabId = tabId ?? useBrowserStore.getState().activeTabId;
        void openIntentOrExternal(decision.url, {
          targetTabId: owningTabId,
          navigationEpoch: navId,
          controllerGeneration: webViewInstanceGenerationRef.current,
          currentPageUrl: tabUrl,
        });
      }
    },
    [loadUrl, navigationEpochRef, tabId, tabUrl, webViewInstanceGenerationRef],
  );

  const handleMessage = useCallback(
    (event: WebViewMessageEvent) => {
      const raw = event.nativeEvent.data;
      // B15 #161: reader mode's answers have their own channel (articles are larger than the chrome channel's cap).
      if (readerMode.handleMessage(tabId, raw)) {
        return;
      }
      // Light: the Page tools screen's read of the page's text selection.
      if (handlePageSelectionMessage(tabId, raw)) {
        return;
      }
      // B23: how many highlights were restored, the page's language.
      const annotate = parseAnnotateMessage(raw);
      if (annotate) {
        if (annotate.kind === 'restored') onRestored(tabId, annotate.found, annotate.of);
        else if (isActive && !incognitoTab) onPageLanguage(tabId, tabUrl, annotate);
        return;
      }
      // B19: console, network, inspect, source, storage and user-script reports (kept only while the tools are on).
      if (handleDevtoolsMessage(tabId, raw)) {
        return;
      }
      // B22 #274: which kind of field has focus (nothing else comes back from that script).
      if (handleFormFieldMessage(tabId, raw)) {
        return;
      }
      if (chromeBridge.handleChromeMessage(raw)) {
        return;
      }
      // Inactive parked tabs must not drive media/CTA for the active tab.
      if (!isActive) {
        return;
      }
      onMediaDetectionMessage(raw);
    },
    [chromeBridge, incognitoTab, isActive, onMediaDetectionMessage, tabId, tabUrl],
  );

  const config = browserWebViewConfiguration;

  // Phase 6A: never pass `incognito` — Android setIncognito clears global CookieManager.
  return (
    <WebView
      // Another WebView when this one's page process was killed (Android: it can't be used again).
      key={webViewKey}
      onLayout={(event) => {
        const target = (event.nativeEvent as { target?: number }).target;
        if (typeof target === 'number') bindNativeScope(target);
      }}
      ref={webViewRef}
      testID={testID}
      source={webViewSource}
      // B11: read once, natively, when the WebView is created (RNCWebViewManager → beforeWebViewSetup); normal tabs omit it.
      {...(incognitoProfile ? ({ webProfile: incognitoProfile } as object) : {})}
      style={[styles.webview, { backgroundColor: theme.colors.background }]}
      {...(userAgent ? { userAgent } : {})}
      // B16 #164 / #163: set only once a Page display setting has differed from its default (today's WebView otherwise).
      {...(pageDisplay.textZoom != null ? { textZoom: pageDisplay.textZoom } : {})}
      {...(pageDisplay.forceDarkOn != null ? { forceDarkOn: pageDisplay.forceDarkOn } : {})}
      javaScriptEnabled={config.javaScriptEnabled && javaScriptEnabled}
      domStorageEnabled={config.domStorageEnabled}
      // B12 #113: third-party cookies only with "Allow all cookies" (#112 "Block all" turns the jar off natively).
      thirdPartyCookiesEnabled={config.thirdPartyCookiesEnabled && cookiePolicy === 'allow-all'}
      sharedCookiesEnabled={config.sharedCookiesEnabled}
      cacheEnabled={config.cacheEnabled}
      cacheMode={cacheMode}
      originWhitelist={[...config.originWhitelist]}
      allowFileAccess={config.allowFileAccess}
      allowFileAccessFromFileURLs={config.allowFileAccessFromFileURLs}
      allowUniversalAccessFromFileURLs={config.allowUniversalAccessFromFileURLs}
      mixedContentMode={config.mixedContentMode}
      geolocationEnabled={config.geolocationEnabled}
      allowsBackForwardNavigationGestures={config.allowsBackForwardNavigationGestures}
      allowsInlineMediaPlayback={config.allowsInlineMediaPlayback}
      // B14 #218: only "Allow" (all sites, or this site) lets pages start sound by themselves; otherwise today's value.
      mediaPlaybackRequiresUserAction={config.mediaPlaybackRequiresUserAction && autoplayNeedsTap(autoplayPolicy)}
      // Only the active tab can cover the app: a parked tab gets react-native-webview's plain chrome client (no
      // fullscreen support, so the page's request is refused), and losing it closes the tab's video view natively.
      allowsFullscreenVideo={config.allowsFullscreenVideo && isActive}
      setSupportMultipleWindows={config.setSupportMultipleWindows}
      javaScriptCanOpenWindowsAutomatically={config.javaScriptCanOpenWindowsAutomatically}
      startInLoadingState={config.startInLoadingState}
      scalesPageToFit={scalesPageToFit}
      setBuiltInZoomControls={config.setBuiltInZoomControls}
      setDisplayZoomControls={config.setDisplayZoomControls}
      pullToRefreshEnabled={pullToRefreshEnabled}
      {...(TRACE_BUILD_WEBVIEW_DEBUGGING ? { webviewDebuggingEnabled: true } : {})}
      injectedJavaScript={injectedJavaScript}
      injectedJavaScriptBeforeContentLoaded={injectedJavaScriptBeforeContentLoaded}
      onMessage={handleMessage}
      onNavigationStateChange={handleNavigationStateChange}
      onLoadStart={handleLoadStart}
      onLoadEnd={handleLoadEnd}
      onLoadProgress={handleProgress}
      onError={handleError}
      onHttpError={handleHttpError}
      onShouldStartLoadWithRequest={handleShouldStartLoadWithRequest}
      onContentProcessDidTerminate={handleContentProcessDidTerminate}
      onRenderProcessGone={handleRenderProcessGone}
      onOpenWindow={handleOpenWindow}
      accessibilityLabel={t('browser.webContentA11y')}
      accessibilityHint={
        pullToRefreshEnabled
          ? t('browser.pullToRefreshHint')
          : useBrowserStore.getState().isLoading
            ? t('browser.pageLoadingHint')
            : undefined
      }
      accessibilityRole="none"
      accessible
    />
  );
});

const styles = StyleSheet.create({
  webview: {
    flex: 1,
  },
});
