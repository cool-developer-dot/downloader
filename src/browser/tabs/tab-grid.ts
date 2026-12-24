/**
 * Dragging a tab in the Tabs screen's grid: which slot the lifted tile is over, where a slot is drawn, and the tab
 * order a drop leaves. Pure; the parts marked as worklets also run on the UI thread during the drag. Tested in Node.
 *
 * Slots count along the rows from the start side (the right in Urdu).
 */

export type GridShape = {
  columns: number;
  /** One tile plus the gap after it. */
  cellWidth: number;
  cellHeight: number;
  rtl: boolean;
};

/** The left / top of a slot's tile inside the grid. */
export function slotOrigin(slot: number, shape: GridShape): { x: number; y: number } {
  'worklet';
  const column = slot % shape.columns;
  return {
    x: (shape.rtl ? shape.columns - 1 - column : column) * shape.cellWidth,
    y: Math.floor(slot / shape.columns) * shape.cellHeight,
  };
}

/** The slot a tile whose left / top is at (x, y) covers most, kept within `min`..`max` (pinned tabs stay together). */
export function slotAt(x: number, y: number, shape: GridShape, min: number, max: number): number {
  'worklet';
  if (shape.cellWidth <= 0 || shape.cellHeight <= 0) return min;
  const across = Math.min(shape.columns - 1, Math.max(0, Math.round(x / shape.cellWidth)));
  const column = shape.rtl ? shape.columns - 1 - across : across;
  const row = Math.max(0, Math.round(y / shape.cellHeight));
  return Math.max(min, Math.min(max, row * shape.columns + column));
}

/** `id` moved to `slot`, the others shifted. */
export function moveInOrder(order: readonly string[], id: string, slot: number): string[] {
  'worklet';
  const next = order.filter((other) => other !== id);
  if (next.length === order.length) return next;
  next.splice(slot, 0, id);
  return next;
}

/**
 * The shown order after `id` is dropped on `slot`. Moving a tab never changes groups, and a group is shown as one
 * block (`membership`: tab → group), so: inside its own group a tab changes place there; taken out of it, the whole
 * group moves along; and a tab dropped into the middle of another group goes past it, the way it was moving.
 */
export function dropInOrder(
  order: readonly string[],
  id: string,
  slot: number,
  membership: Readonly<Record<string, string>>,
): string[] {
  const from = order.indexOf(id);
  if (from < 0) return [...order];
  const target = Math.max(0, Math.min(order.length - 1, slot));
  const moved = moveInOrder(order, id, target);
  if (target === from) return moved;

  const group = membership[id];
  const block = group ? order.filter((other) => membership[other] === group) : [id];
  if (group && block.includes(order[target]!)) return moved;

  const others = order.filter((other) => !block.includes(other));
  const forward = target > from;
  let at = moved.slice(0, target).filter((other) => !block.includes(other)).length;
  const inside = at > 0 ? membership[others[at - 1]!] : undefined;
  if (inside) {
    while (at > 0 && at < others.length && membership[others[at]!] === inside && membership[others[at - 1]!] === inside) {
      at += forward ? 1 : -1;
    }
  }
  return [...others.slice(0, at), ...block, ...others.slice(at)];
}

/** `shown` (a filtered part of `all`, reordered) put back into the places its tabs had in `all`. */
export function mergeShownOrder(all: readonly string[], shown: readonly string[]): string[] {
  const part = new Set(shown);
  let next = 0;
  return all.map((id) => (part.has(id) ? shown[next++]! : id));
}
