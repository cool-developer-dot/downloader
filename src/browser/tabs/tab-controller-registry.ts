import type { MutableRefObject, RefObject } from 'react';
import type WebView from 'react-native-webview';

import type { BrowserEngineContextValue, ChromeNavState } from '@/browser/engine';

export type TabWebViewController = BrowserEngineContextValue & {
  tabId: string;
};

type RegistryState = {
  /**
   * Every mounted controller of a tab, newest last. Usually one; two while a second Browser screen sits over the
   * first (both mount the tab's WebView). Keyed by tab only, an unmount deleted the entry the other mount still
   * owned, and every tile, suggestion and typed address then did nothing until the app restarted.
   */
  controllers: Map<string, TabWebViewController[]>;
  version: number;
};

const state: RegistryState = {
  controllers: new Map(),
  version: 0,
};

const listeners = new Set<() => void>();

function emit(): void {
  state.version += 1;
  listeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // ignore
    }
  });
}

/** One mount's values share its refs (useRef lives as long as the mount), whatever its value's identity. */
function sameMount(a: TabWebViewController, b: TabWebViewController): boolean {
  return a === b || a.webViewInstanceGenerationRef === b.webViewInstanceGenerationRef;
}

function newest(list: TabWebViewController[] | undefined): TabWebViewController | undefined {
  return list && list.length > 0 ? list[list.length - 1] : undefined;
}

export const tabControllerRegistry = {
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  getVersion(): number {
    return state.version;
  },

  /**
   * A new mount becomes the tab's newest; a mount that registers again (its value changed after a load) keeps its
   * place, so a Browser screen underneath never takes over from the one on top.
   */
  register(tabId: string, controller: TabWebViewController): void {
    const list = [...(state.controllers.get(tabId) ?? [])];
    const index = list.findIndex((entry) => sameMount(entry, controller));
    if (index >= 0) {
      list[index] = controller;
    } else {
      list.push(controller);
    }
    state.controllers.set(tabId, list);
    emit();
  },

  /** Removes only this mount's controller; another mount of the same tab keeps serving it. */
  unregister(tabId: string, controller: TabWebViewController): void {
    const list = state.controllers.get(tabId);
    if (!list) {
      return;
    }
    const rest = list.filter((entry) => !sameMount(entry, controller));
    if (rest.length > 0) {
      state.controllers.set(tabId, rest);
    } else {
      state.controllers.delete(tabId);
    }
    emit();
  },

  get(tabId: string): TabWebViewController | undefined {
    return newest(state.controllers.get(tabId));
  },

  getActive(activeTabId: string): TabWebViewController | undefined {
    return newest(state.controllers.get(activeTabId));
  },
};

/** Stable no-op controller used before the active mount registers. */
export function createNoopTabController(tabId: string): TabWebViewController {
  const webViewRef = { current: null } as RefObject<WebView | null>;
  const navigationEpochRef = { current: 0 } as MutableRefObject<number>;
  const loadStartEpochRef = { current: 0 } as MutableRefObject<number>;
  const loadStartUrlRef = { current: null } as MutableRefObject<string | null>;
  const chromeNavRef = {
    current: { stack: [], index: -1 },
  } as MutableRefObject<ChromeNavState>;
  const nativeCanGoBackRef = { current: false } as MutableRefObject<boolean>;
  const nativeCanGoForwardRef = { current: false } as MutableRefObject<boolean>;
  const suppressNextAbortErrorRef = { current: false } as MutableRefObject<boolean>;
  const pendingNativeBackRef = { current: false } as MutableRefObject<boolean>;
  const webViewInstanceGenerationRef = { current: 1 } as MutableRefObject<number>;

  return {
    tabId,
    webViewRef,
    sourceUri: 'about:blank',
    webViewKey: 0,
    navigationEpochRef,
    loadStartEpochRef,
    loadStartUrlRef,
    chromeNavRef,
    nativeCanGoBackRef,
    nativeCanGoForwardRef,
    suppressNextAbortErrorRef,
    pendingNativeBackRef,
    webViewInstanceGenerationRef,
    publishChromeHistoryFlags: () => undefined,
    goBack: () => undefined,
    goForward: () => undefined,
    reload: () => undefined,
    stopLoading: () => undefined,
    loadUrl: () => undefined,
    goHome: () => undefined,
  };
}
