/**
 * B4 #33 Search shortcuts: `keyword query` in the address bar searches a site directly (`w Lahore` → Wikipedia), and
 * the keyword alone opens that site. A shortcut whose address has no `%s` is a favourite page: its keyword opens it.
 * `@w Lahore` works too (the Search screen's chips were written that way). Defaults: g Google, b Bing, d DuckDuckGo,
 * w Wikipedia. The user adds, edits and deletes their own in Browser settings → Search shortcuts. Pure: the list comes
 * in through `bindSearchShortcutsReader` (the settings store), so parsing is tested under Node.
 *
 * A shortcut is either a built-in engine (`engine`, which then also uses the user's Safe Search, language and region)
 * or an address, with `%s` where the query goes. Addresses must be http(s); the query is always URL-encoded.
 */

import {
  buildEngineSearchUrl,
  getSearchEngine,
  normalizeSearchEngineId,
  SEARCH_ENGINES,
  type SearchEngineId,
} from './search-engines.ts';

export type SearchShortcut = {
  keyword: string;
  name: string;
  /** Built-in engine shortcut (follows the user's search settings). */
  engine?: SearchEngineId;
  /** Otherwise an address like `https://en.wikipedia.org/w/index.php?search=%s`, or a page with no `%s`. */
  template?: string;
};

export const MAX_SEARCH_SHORTCUTS = 30;
export const MAX_SHORTCUT_KEYWORD = 16;
export const MAX_SHORTCUT_NAME = 40;
export const MAX_SHORTCUT_TEMPLATE = 300;

export const DEFAULT_SEARCH_SHORTCUTS: readonly SearchShortcut[] = [
  { keyword: 'g', name: 'Google', engine: 'google' },
  { keyword: 'b', name: 'Bing', engine: 'bing' },
  { keyword: 'd', name: 'DuckDuckGo', engine: 'duckduckgo' },
  { keyword: 'w', name: 'Wikipedia', template: 'https://en.wikipedia.org/w/index.php?search=%s' },
];

export type ShortcutValidation =
  | { ok: true; shortcut: SearchShortcut }
  | { ok: false; reason: 'keyword' | 'keyword-taken' | 'name' | 'template' };

/** A keyword is one word of letters/digits (any script), no spaces or punctuation that could start an address. */
export function isValidShortcutKeyword(keyword: string): boolean {
  return /^[\p{L}\p{N}_-]{1,16}$/u.test(keyword);
}

export function isValidShortcutTemplate(template: string): boolean {
  if (template.length > MAX_SHORTCUT_TEMPLATE) return false;
  try {
    const url = new URL(template.replace(/%s/g, 'x'));
    return (url.protocol === 'https:' || url.protocol === 'http:') && url.hostname.length > 0;
  } catch {
    return false;
  }
}

/**
 * `example.com/page` as the user would type it → `https://example.com/page`, and a link pasted after a typed
 * `https://` loses the first one; anything else unchanged.
 */
export function completeShortcutAddress(typed: string): string {
  const address = typed.trim().replace(/^https?:\/\/(?=https?:\/\/)/i, '');
  return /^[^\s/:?#]+\.[^\s/:?#.]{2,}(?::\d+)?(?:[/?#].*)?$/u.test(address) ? `https://${address}` : address;
}

/** A shortcut that opens one page rather than searching a site. */
export function isPageShortcut(shortcut: SearchShortcut): boolean {
  return !shortcut.engine && !shortcut.template!.includes('%s');
}

/** Validates a shortcut the user typed (keyword unique among `others`, case-insensitive). */
export function validateShortcut(
  input: { keyword: string; name: string; template: string },
  others: readonly SearchShortcut[],
): ShortcutValidation {
  const keyword = input.keyword.trim();
  const name = input.name.trim();
  const template = completeShortcutAddress(input.template);
  if (!isValidShortcutKeyword(keyword)) return { ok: false, reason: 'keyword' };
  if (others.some((s) => s.keyword.toLowerCase() === keyword.toLowerCase())) return { ok: false, reason: 'keyword-taken' };
  if (!name || name.length > MAX_SHORTCUT_NAME) return { ok: false, reason: 'name' };
  if (!isValidShortcutTemplate(template)) return { ok: false, reason: 'template' };
  return { ok: true, shortcut: { keyword, name, template } };
}

/** The stored list (a JSON string setting) read defensively: unknown entries dropped, keywords de-duplicated. */
export function parseSearchShortcuts(raw: unknown): SearchShortcut[] {
  let list: unknown = raw;
  if (typeof raw === 'string') {
    try {
      list = JSON.parse(raw);
    } catch {
      return [...DEFAULT_SEARCH_SHORTCUTS];
    }
  }
  if (!Array.isArray(list)) return [...DEFAULT_SEARCH_SHORTCUTS];
  const out: SearchShortcut[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const s = item as Partial<SearchShortcut>;
    const keyword = typeof s.keyword === 'string' ? s.keyword.trim() : '';
    const name = typeof s.name === 'string' ? s.name.trim().slice(0, MAX_SHORTCUT_NAME) : '';
    if (!isValidShortcutKeyword(keyword) || !name || seen.has(keyword.toLowerCase())) continue;
    if (typeof s.engine === 'string' && s.engine in SEARCH_ENGINES) {
      out.push({ keyword, name, engine: normalizeSearchEngineId(s.engine) });
    } else if (typeof s.template === 'string' && isValidShortcutTemplate(s.template.trim())) {
      out.push({ keyword, name, template: s.template.trim() });
    } else {
      continue;
    }
    seen.add(keyword.toLowerCase());
    if (out.length >= MAX_SEARCH_SHORTCUTS) break;
  }
  return out;
}

export function serializeSearchShortcuts(list: readonly SearchShortcut[]): string {
  return JSON.stringify(
    list.slice(0, MAX_SEARCH_SHORTCUTS).map((s) =>
      s.engine ? { keyword: s.keyword, name: s.name, engine: s.engine } : { keyword: s.keyword, name: s.name, template: s.template },
    ),
  );
}

export const DEFAULT_SEARCH_SHORTCUTS_JSON = serializeSearchShortcuts(DEFAULT_SEARCH_SHORTCUTS);

/** The results URL of a shortcut for `query`. */
export function buildShortcutUrl(shortcut: SearchShortcut, query: string): string {
  const q = query.trim().replace(/\s+/g, ' ');
  if (shortcut.engine) {
    return buildEngineSearchUrl(q, { ...getSearchEngine().settings, engine: shortcut.engine });
  }
  return shortcut.template!.replace(/%s/g, encodeURIComponent(q));
}

/** What the keyword alone opens: the favourite page, or the front page of the site it searches. */
export function shortcutHomeUrl(shortcut: SearchShortcut): string {
  if (shortcut.engine) return SEARCH_ENGINES[shortcut.engine].origin;
  if (isPageShortcut(shortcut)) return shortcut.template!;
  return new URL(shortcut.template!.replace(/%s/g, 'x')).origin;
}

/** `query` is empty when the keyword was typed alone (the site or page itself opens). */
export type ShortcutMatch = { shortcut: SearchShortcut; query: string; url: string };

/**
 * `keyword query` → the shortcut's search; `keyword` alone → its site or page. The keyword is the whole first word
 * (any case, with or without `@`), so `www.example.com` is never a shortcut; words after a favourite page's keyword
 * are an ordinary search.
 */
export function matchSearchShortcut(input: string, shortcuts: readonly SearchShortcut[]): ShortcutMatch | null {
  const match = /^@?(\S+)(?:\s+(\S.*))?$/u.exec(input.trim());
  if (!match) return null;
  const keyword = match[1]!.toLowerCase();
  const query = match[2]?.trim() ?? '';
  const shortcut = shortcuts.find((s) => s.keyword.toLowerCase() === keyword);
  if (!shortcut) return null;
  if (!query) return { shortcut, query, url: shortcutHomeUrl(shortcut) };
  return isPageShortcut(shortcut) ? null : { shortcut, query, url: buildShortcutUrl(shortcut, query) };
}

type ShortcutsReader = () => readonly SearchShortcut[];
let readShortcuts: ShortcutsReader = () => DEFAULT_SEARCH_SHORTCUTS;

/** The settings store binds the user's list here at startup. */
export function bindSearchShortcutsReader(reader: ShortcutsReader): void {
  readShortcuts = reader;
}

export function getSearchShortcuts(): readonly SearchShortcut[] {
  return readShortcuts();
}
