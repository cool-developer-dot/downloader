import type { BrowserMenuActionId, BrowserPopupItemId } from './types';

/**
 * Where each browser action is found. The ⋮ popup holds what people look for in any browser; everything else is one
 * step away in Page tools, under the heading it belongs to. Pure, so a test can check nothing is left unreachable.
 */

/** The popup's icon row (only while a page is open). */
export const POPUP_ICONS = ['forward', 'add_bookmark', 'share', 'reload'] as const satisfies readonly BrowserPopupItemId[];

/** The popup's rows, a line between the groups. `page` groups are left out on the start page. */
export const POPUP_GROUPS: readonly { page?: true; items: readonly BrowserPopupItemId[] }[] = [
  { items: ['new_tab', 'new_incognito_tab', 'reopen_closed_tab'] },
  { items: ['history', 'downloads', 'bookmarks'] },
  { page: true, items: ['find_in_page', 'translate', 'desktop_site'] },
  { items: ['settings', 'more_tools', 'exit'] },
];

/** Page tools below its design rows: everything else, by what it is for. Hard reload and scrolling are in Browser settings, where the placement guide has them. */
export const PAGE_TOOL_SECTIONS = [
  { id: 'page', items: ['search_site', 'devtools'] },
  {
    id: 'save',
    items: ['reading_list_add', 'copy_link', 'qr_code', 'save_page_note', 'grab_links', 'save_site', 'watch_page', 'open_external'],
  },
  { id: 'lists', items: ['saved_pages', 'notes', 'highlights', 'continue_watching', 'recently_watched'] },
  { id: 'tab', items: ['duplicate_tab', 'move_to_window', 'profile'] },
] as const satisfies readonly { id: string; items: readonly BrowserMenuActionId[] }[];

export type PageToolId = (typeof PAGE_TOOL_SECTIONS)[number]['items'][number];
