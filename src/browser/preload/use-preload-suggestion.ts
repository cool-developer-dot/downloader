import { useEffect } from 'react';

import type { OmniboxSuggestion } from '@/browser/suggestions';

import { pagePreload } from './page-preload.service';
import { prefetchHostFor } from './preload-policy';

/** B6 #55 Preload pages: the top suggestion's site is looked up while the user is still typing. */
export function usePreloadSuggestion(active: boolean, suggestions: readonly OmniboxSuggestion[]): void {
  useEffect(() => {
    if (!active) return undefined;
    const host = prefetchHostFor(suggestions[0]);
    if (!host) return undefined;
    const timer = setTimeout(() => pagePreload.prefetchHost(host), 250);
    return () => clearTimeout(timer);
  }, [active, suggestions]);
}
