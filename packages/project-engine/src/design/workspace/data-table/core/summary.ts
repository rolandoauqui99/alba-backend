import type {FilterValue} from './filterEngine.js';

/** What a group of rows says about one column, as ArcGIS Summarize does. */
export type Statistic = 'count' | 'sum' | 'mean' | 'min' | 'max' | 'range' | 'std' | 'first' | 'last';
export const STATISTICS: readonly Statistic[] = ['count', 'sum', 'mean', 'min', 'max', 'range', 'std', 'first', 'last'];
/** Statistics that read a value as a number; count, first and last take any column. */
export const NUMERIC_STATISTICS: readonly Statistic[] = ['sum', 'mean', 'min', 'max', 'range', 'std'];

export interface SummaryStatistic { key: string; statistic: Statistic }
/** Rows grouped by the values of some columns, each group one row with the statistics asked. */
export interface TableSummary { groupBy: readonly string[]; statistics: readonly SummaryStatistic[] }

export interface SummaryRow {
  id: string;
  /** How many rows the group holds. */
  size: number;
  /** The value of every group column, as the rows have it. */
  group: Readonly<Record<string, FilterValue>>;
  /** Each statistic by `statisticKey`; undefined when the group has no value to give. */
  values: Readonly<Record<string, FilterValue>>;
}

export const statisticKey = ({key, statistic}: SummaryStatistic) => `${statistic}:${key}`;

const present = (value: FilterValue) => value !== undefined && value !== null && value !== '' && (typeof value !== 'number' || Number.isFinite(value));

/** One statistic of the values of a group, in the units of the values. Empty values do not count. */
export function statistic(kind: Statistic, values: readonly FilterValue[]): FilterValue {
  const given = values.filter(present);
  if (kind === 'count') return given.length;
  if (kind === 'first') return given[0];
  if (kind === 'last') return given.at(-1);
  const numbers = given.filter((value): value is number => typeof value === 'number');
  if (!numbers.length) return undefined;
  const sum = numbers.reduce((total, value) => total + value, 0), mean = sum / numbers.length;
  switch (kind) {
    case 'sum': return sum;
    case 'mean': return mean;
    case 'min': return Math.min(...numbers);
    case 'max': return Math.max(...numbers);
    case 'range': return Math.max(...numbers) - Math.min(...numbers);
    // Of the population, as ArcGIS gives it; one value has none.
    case 'std': return Math.sqrt(numbers.reduce((total, value) => total + (value - mean) ** 2, 0) / numbers.length);
  }
}

/** The groups in the order their first row comes; no group column, the whole table is one group. */
export function summarize<T>(rows: readonly T[], read: (key: string, row: T) => FilterValue, summary: TableSummary): readonly SummaryRow[] {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const id = JSON.stringify(summary.groupBy.map((key) => read(key, row) ?? null));
    groups.set(id, [...(groups.get(id) ?? []), row]);
  }
  return [...groups].map(([id, members]) => ({
    id, size: members.length,
    group: Object.fromEntries(summary.groupBy.map((key) => [key, read(key, members[0]!)])),
    values: Object.fromEntries(summary.statistics.map((item) => [statisticKey(item), statistic(item.statistic, members.map((row) => read(item.key, row)))])),
  }));
}
