/**
 * Which `vidorax://` links from outside the app are followed. Any website or app can send one, so only the screens that
 * VidoraX's own notifications, widgets and shortcuts point at open this way, and never with data for them (a query).
 * Everything else is dropped before the router reads it: a few thousand characters of broken percent codes kept the
 * router's decoder busy for the better part of a minute and froze the app.
 */
const PLAIN_SCREENS = new Set(['', 'downloads', 'library', 'paste-link', 'data-usage', 'watched-links']);
const ITEM_SCREENS = new Set(['downloads', 'player']);
/** Library, download, device and stream ids. */
const ITEM_ID = /^[\w.:~@=+-]{1,200}$/;
const MAX_LENGTH = 1_000;

/** The link the router may follow, or null for one that leads nowhere. */
export function allowedOutsideLink(link: string): string | null {
  if (link.length > MAX_LENGTH) return null;
  const match = /^(vidorax:\/\/\/?|\/)([^?#]*)/i.exec(link.trim());
  if (!match) return null;
  const path = (match[2] ?? '').replace(/^\/+|\/+$/g, '');
  if (PLAIN_SCREENS.has(path)) return `${match[1]}${path}`;
  const [screen = '', id = '', ...more] = path.split('/');
  if (!ITEM_SCREENS.has(screen) || more.length > 0) return null;
  try {
    const decoded = decodeURIComponent(id);
    return ITEM_ID.test(decoded) && !/^\.+$/.test(decoded) ? `${match[1]}${screen}/${id}` : null;
  } catch {
    return null;
  }
}
