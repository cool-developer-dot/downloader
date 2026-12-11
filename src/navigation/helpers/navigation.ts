import { router, type Href } from 'expo-router';

import { routePaths, type RoutePath } from '../constants/route-paths';

import {
  safeBack,
  safeDismissAll,
  safeDismissTo,
  safeNavigate,
  safePush,
  safeReplace,
  type NavigationTarget,
} from './safe-navigation';

export type { NavigationTarget };

export function navigate(target: NavigationTarget) {
  safeNavigate(target);
}

export function push(target: NavigationTarget) {
  safePush(target);
}

export function replace(target: NavigationTarget) {
  safeReplace(target);
}

export function back() {
  safeBack();
}

/**
 * From a screen inside the Browser tab (Bookmarks, Incognito, Developer, Utilities, Highlights): back to the
 * Browser page under it. `navigate('/browser')` from there pushes a SECOND Browser screen (the stack only reuses
 * the screen on top), which mounts the tab's WebView twice: Back then returned to the sub-screen and the page loaded
 * again. Only for those screens — from another tab, `navigate` is what switches to the Browser tab.
 */
export function returnToBrowser() {
  safeDismissTo(routePaths.browser);
}

export function dismiss(count = 1) {
  router.dismiss(count);
}

export function canGoBack() {
  return router.canGoBack();
}

export function resetNavigation(target: RoutePath | Href) {
  safeDismissAll();
  safeReplace(target);
}

export const navigation = {
  navigate,
  push,
  replace,
  back,
  returnToBrowser,
  dismiss,
  canGoBack,
  resetNavigation,
} as const;
