/** The address shown under a page's title (suggestions, tabs, shortcuts): no scheme, no trailing slash. */
export function addressForRow(url: string): string {
  return url.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').replace(/\/$/, '');
}
