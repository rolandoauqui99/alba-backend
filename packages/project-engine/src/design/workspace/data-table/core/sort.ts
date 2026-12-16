import type {Column} from './column.js';

export interface TableSort { key: string; descending: boolean }

const natural = new Intl.Collator('es', { numeric: true, sensitivity: 'base' });

export const plainValue = <T,>(column: Column<T>, row: T): string | number | undefined => {
  const value = column.sortValue ? column.sortValue(row) : column.value(row);
  return typeof value === 'boolean' ? Number(value) : typeof value === 'string' || typeof value === 'number' ? value : undefined;
};

/** Values without a number, like a dash, stay last whichever way the column is ordered. */
function compareRows<T>(column: Column<T>, descending: boolean, parse: (text: string) => number): (a: T, b: T) => number {
  const sign = descending ? -1 : 1;
  return (first, second) => {
    const a = plainValue(column, first);
    const b = plainValue(column, second);
    if (column.numeric) {
      const x = typeof a === 'number' ? a : parse(a ?? '');
      const y = typeof b === 'number' ? b : parse(b ?? '');
      if (!Number.isFinite(x) || !Number.isFinite(y)) return Number(!Number.isFinite(x)) - Number(!Number.isFinite(y));
      return sign * (x - y);
    }
    return sign * (column.compare ?? natural.compare)(String(a ?? ''), String(b ?? ''));
  };
}

/** Rows in their usual order and then by the column chosen, so equal values keep the usual order. */
export function sortedRows<T>(rows: readonly T[], columns: readonly Column<T>[], order: readonly string[], sort: TableSort | undefined, parse: (text: string) => number = Number.parseFloat): readonly T[] {
  const byKey = (key: string) => columns.find((column) => column.key === key);
  const usual = [...order].reverse().reduce<readonly T[]>((current, key) => {
    const column = byKey(key);
    return column ? [...current].sort(compareRows(column, false, parse)) : current;
  }, rows);
  const chosen = sort && byKey(sort.key);
  return chosen ? [...usual].sort(compareRows(chosen, sort.descending, parse)) : usual;
}
