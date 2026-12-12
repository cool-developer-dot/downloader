import { dailymotionResolver } from './dailymotion';
import type { PageResolver } from './types';

export type { PageResolution, PageResolver, PageResolverContext } from './types';

/** Sites the generic page extraction cannot read. Order does not matter: a URL matches at most one. */
export const PAGE_RESOLVERS: readonly PageResolver[] = [dailymotionResolver];

export function resolverFor(url: URL): PageResolver | null {
  return PAGE_RESOLVERS.find((resolver) => resolver.matches(url)) ?? null;
}
