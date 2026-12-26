/** #639 / #640: plain and synced (.lrc) lyrics. Pure. */

export type LyricLine = { seconds: number; text: string };

const STAMP = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
const OFFSET = /^\[offset:\s*([+-]?\d+)\s*\]/im;

/** The timed lines of an .lrc text in order; null when it carries no times (plain lyrics). */
export function parseLrc(text: string): LyricLine[] | null {
  const offset = Number(OFFSET.exec(text)?.[1] ?? 0) / 1000;
  const lines: LyricLine[] = [];
  for (const raw of text.split(/\r\n|\r|\n/)) {
    const stamps = [...raw.matchAll(STAMP)];
    if (stamps.length === 0) continue;
    const words = raw.replace(STAMP, '').replace(/<\d+:\d+(?:\.\d+)?>/g, '').trim();
    for (const [, minutes, seconds, fraction] of stamps) {
      const at = Number(minutes) * 60 + Number(seconds) + (fraction ? Number(`0.${fraction}`) : 0) - offset;
      lines.push({ seconds: Math.max(0, at), text: words });
    }
  }
  return lines.length > 0 ? lines.sort((a, b) => a.seconds - b.seconds) : null;
}

/** The line being sung at `seconds`; -1 before the first. */
export function currentLyric(lines: readonly LyricLine[], seconds: number): number {
  let index = -1;
  while (index + 1 < lines.length && lines[index + 1]!.seconds <= seconds + 0.05) index += 1;
  return index;
}

/** Lyrics as shown when nothing plays: no time stamps, no [ar:…] header lines. */
export function plainLyrics(text: string): string {
  return text
    .split(/\r\n|\r|\n/)
    .filter((line) => !/^\s*\[[a-z#]+:.*\]\s*$/i.test(line))
    .map((line) => line.replace(STAMP, '').trimEnd())
    .join('\n')
    .trim();
}
