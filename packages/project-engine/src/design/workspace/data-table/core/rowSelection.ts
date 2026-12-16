/** What a click picks: the rows, and whether they go in or out of those already picked instead of replacing them. */
export interface RowPick<T> { toggle: boolean; rows: readonly T[] }

/** The rows from the last one picked to this one, both included, in the order they are shown. */
export function pickedRange(order: readonly string[], anchor: string | undefined, key: string): readonly string[] {
  const from = anchor === undefined ? -1 : order.indexOf(anchor), to = order.indexOf(key);
  if (from < 0 || to < 0) return [key];
  return order.slice(Math.min(from, to), Math.max(from, to) + 1);
}
