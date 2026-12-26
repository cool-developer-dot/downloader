import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { PAGE_TOOL_SECTIONS, POPUP_GROUPS, POPUP_ICONS } from './menu-layout.ts';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const inPopup: string[] = [...POPUP_ICONS, ...POPUP_GROUPS.flatMap((group) => group.items)];
const inSections: string[] = PAGE_TOOL_SECTIONS.flatMap((section) => section.items);

/** Page tools' own design rows (find, reader, text size, highlight and draw, save as PDF or picture, offline). */
const DESIGN_ROWS = ['find_in_page', 'reader_mode', 'desktop_site', 'page_display', 'highlights_page', 'draw', 'print_page', 'full_page', 'screenshot', 'save_offline'];
/** Both are the Downloads screen, which the popup opens. */
const ON_DOWNLOADS = ['active_downloads', 'recent_downloads'];
/** The guide's Navigation and Scrolling, in Browser settings (screen 9). */
const IN_SETTINGS = ['hard_reload', 'scroll_top', 'scroll_bottom', 'auto_scroll'];

function menuActionIds(): string[] {
  const types = read('./types.ts');
  const union = types.slice(types.indexOf('export type BrowserMenuActionId ='), types.indexOf('export type BrowserMenuItemKind'));
  return [...union.matchAll(/^\s*\| '(\w+)'/gm)].map((match) => match[1]!);
}

test('the popup stays short', () => {
  const rows = POPUP_GROUPS.flatMap((group) => group.items);
  assert.ok(rows.length <= 12, `${rows.length} rows`);
  assert.equal(new Set(inPopup).size, inPopup.length, 'nothing twice');
});

test('every browser action is in the popup, on Page tools or in Browser settings', () => {
  const ids = menuActionIds();
  assert.ok(ids.length > 40);
  const reachable = new Set([...inPopup, ...inSections, ...DESIGN_ROWS, ...ON_DOWNLOADS, ...IN_SETTINGS]);
  assert.deepEqual(ids.filter((id) => !reachable.has(id)), []);
});

test('a Page tools section repeats neither the popup nor the design rows', () => {
  assert.equal(new Set(inSections).size, inSections.length);
  assert.deepEqual(inSections.filter((id) => inPopup.includes(id) || DESIGN_ROWS.includes(id)), []);
});
