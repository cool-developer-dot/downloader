/** Where the labels of one row sit: side by side around the canvas center, never on each other. Pure. */
export type ChipRow = {
  /** Each label's center, from the canvas center. */
  centers: number[];
  /** Below 1 when the row is wider than the space (long words, large font): every label shrinks alike. */
  scale: number;
};

export function chipRow(widths: readonly number[], space: number, gap: number): ChipRow {
  if (widths.length === 0) {
    return { centers: [], scale: 1 };
  }
  const gaps = gap * (widths.length - 1);
  const total = widths.reduce((sum, width) => sum + width, 0);
  const scale = total > 0 && total + gaps > space ? Math.max(0, space - gaps) / total : 1;
  let left = -(total * scale + gaps) / 2;
  const centers = widths.map((width) => {
    const center = left + (width * scale) / 2;
    left += width * scale + gap;
    return center;
  });
  return { centers, scale };
}
