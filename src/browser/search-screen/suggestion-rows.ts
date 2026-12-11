/** The address shown under a suggestion whose title another row also has: no scheme, no trailing slash. */
export function addressForRow(url: string): string {
  return url.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').replace(/\/$/, '');
}

/**
 * Titles shown by more than one address row (two pages both called "Test HLS Streams"). Those rows show their
 * address instead of the shared "URL autocomplete" line, so the user can tell which one they are opening.
 */
export function sharedTitles(items: readonly { title: string; isAddress: boolean }[]): Set<string> {
  const seen = new Set<string>();
  const shared = new Set<string>();
  for (const item of items) {
    if (!item.isAddress) continue;
    const key = item.title.trim().toLocaleLowerCase();
    if (seen.has(key)) shared.add(key);
    seen.add(key);
  }
  return shared;
}

export function hasSharedTitle(shared: ReadonlySet<string>, title: string): boolean {
  return shared.has(title.trim().toLocaleLowerCase());
}
