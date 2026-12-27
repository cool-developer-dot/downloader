import { router, type Href } from 'expo-router';

import type { RoutePath } from '../constants/route-paths';

import { closeScreensOverBrowserPage } from './browser-page';
import { resolveFallbackRoute } from './resolve-fallback-route';
import { opensInTabsBelow } from './tabs-in-front';

export type NavigationTarget = RoutePath | Href;

function toHref(target: NavigationTarget): Href {
  return target as Href;
}

function logNavigationWarning(action: string, target: NavigationTarget | string, error: unknown): void {
  if (__DEV__) {
    console.warn(`[navigation] ${action} failed for`, target, error);
  }
}

export function safeNavigate(target: NavigationTarget): boolean {
  closeScreensOverBrowserPage(target);
  if (opensInTabsBelow(target)) return dismissTo(target);
  try {
    router.navigate(toHref(target));
    return true;
  } catch (error) {
    logNavigationWarning('navigate', target, error);
    return safeReplace(resolveFallbackRoute());
  }
}

export function safePush(target: NavigationTarget): boolean {
  if (opensInTabsBelow(target)) return dismissTo(target);
  try {
    router.push(toHref(target));
    return true;
  } catch (error) {
    logNavigationWarning('push', target, error);
    return safeReplace(resolveFallbackRoute());
  }
}

export function safeReplace(target: NavigationTarget): boolean {
  try {
    router.replace(toHref(target));
    return true;
  } catch (error) {
    logNavigationWarning('replace', target, error);

    try {
      router.replace(toHref(resolveFallbackRoute()));
      return true;
    } catch (fallbackError) {
      logNavigationWarning('fallback replace', resolveFallbackRoute(), fallbackError);
      return false;
    }
  }
}

function dismissTo(target: NavigationTarget): boolean {
  try {
    router.dismissTo(toHref(target));
    return true;
  } catch (error) {
    logNavigationWarning('dismissTo', target, error);
    return false;
  }
}

/** Back to `target` already in the stack (popping what is above it); never a second copy of it. */
export function safeDismissTo(target: NavigationTarget): boolean {
  return dismissTo(target) || safeNavigate(target);
}

export function safeBack(): boolean {
  try {
    if (router.canGoBack()) {
      router.back();
      return true;
    }

    return false;
  } catch (error) {
    logNavigationWarning('back', 'previous', error);
    return false;
  }
}

export function safeDismissAll(): void {
  try {
    if (typeof router.canDismiss === 'function' && router.canDismiss()) {
      router.dismissAll();
    }
  } catch (error) {
    logNavigationWarning('dismissAll', 'all', error);
  }
}
