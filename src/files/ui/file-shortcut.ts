/**
 * #805 Create shortcut: a file on the home screen. Android's shortcut (`pinBookmarkShortcut`) carries a web address,
 * so a file's is one that can never be a site (`.invalid`), and the app opens the file when it comes back. Pure.
 */
const HOST = 'https://file.vidorax.invalid/';

export const shortcutUrlOf = (fileId: string): string => HOST + encodeURIComponent(fileId);

export function fileIdOfShortcut(url: string): string | null {
  if (!url.startsWith(HOST)) return null;
  try {
    return decodeURIComponent(url.slice(HOST.length)) || null;
  } catch {
    return null;
  }
}
