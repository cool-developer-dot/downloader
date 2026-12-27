/**
 * Urdu lines that carry Latin pieces ("103.5 KB · 26 دسمبر، 2026"). Left alone, the text engine orders the whole line
 * by its neighbours: the day joins the size before it, and "181.77 GB" turns into "GB 181.77". Each piece is isolated
 * (Unicode's invisible direction marks) so it keeps its own order and its place in the line.
 */
const RTL_ISOLATE = '\u2067';
const LTR_ISOLATE = '\u2066';
const POP = '\u2069';
const RTL_MARK = '\u200F';
const ARABIC = /[\u0600-\u06FF]/;
const SIZE = /\d[\d.,]*\s(?:B|KB|MB|GB|TB|PB)(?:\/s)?(?![A-Za-z])/g;
const SEPARATOR = ' · ';

export function arrangeRtlText(text: string): string {
  if (!ARABIC.test(text) || text.startsWith(RTL_MARK)) {
    return text;
  }
  const sized = text.replace(SIZE, (size) => `${LTR_ISOLATE}${size}${POP}`);
  const line = sized.includes(SEPARATOR)
    ? sized
        .split(SEPARATOR)
        .map((part) => (ARABIC.test(part) ? `${RTL_ISOLATE}${part}${POP}` : part.includes(POP) ? part : `${LTR_ISOLATE}${part}${POP}`))
        .join(SEPARATOR)
    : sized;
  // Android measures joined letters a hair narrower than it draws them and then drops the last word: a closing space is
  // measured but never drawn or wrapped, which is the room it needs.
  // And Android takes a line's direction from its first letter, passing over isolated ones: the mark in front says Urdu.
  return `${RTL_MARK}${line}${line.endsWith(' ') ? '' : ' '}`;
}

/** The same for what a text component is given: a string, or strings and numbers side by side. Anything else is kept. */
export function arrangeRtlChildren<T>(children: T): T | string {
  if (typeof children === 'string') {
    return arrangeRtlText(children);
  }
  if (Array.isArray(children) && children.every((c) => c == null || typeof c === 'boolean' || typeof c === 'string' || typeof c === 'number')) {
    return arrangeRtlText(children.filter((c) => typeof c === 'string' || typeof c === 'number').join(''));
  }
  return children;
}
