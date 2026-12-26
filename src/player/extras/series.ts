/** #732 TV Series Grouping: episodes of one show together, in order. Pure. */

import { parseEpisode } from '../episode-name';

export type SeriesGroup<T> = { show: string; items: T[] };

/** Shows with at least two episodes (by name, seasons and episodes in order), and everything else as it was. */
export function groupSeries<T>(items: readonly T[], nameOf: (item: T) => string): { series: SeriesGroup<T>[]; rest: T[] } {
  const shows = new Map<string, { item: T; order: number }[]>();
  for (const item of items) {
    const episode = parseEpisode(nameOf(item));
    if (!episode?.show) continue;
    const list = shows.get(episode.show) ?? [];
    list.push({ item, order: (episode.season ?? 0) * 10_000 + episode.episode });
    shows.set(episode.show, list);
  }
  const series: SeriesGroup<T>[] = [];
  const grouped = new Set<T>();
  for (const [show, list] of [...shows].sort(([a], [b]) => a.localeCompare(b))) {
    if (list.length < 2) continue;
    const ordered = [...list].sort((a, b) => a.order - b.order).map((entry) => entry.item);
    ordered.forEach((item) => grouped.add(item));
    series.push({ show: show.replace(/(^|\s)\S/g, (c) => c.toUpperCase()), items: ordered });
  }
  return { series, rest: items.filter((item) => !grouped.has(item)) };
}
