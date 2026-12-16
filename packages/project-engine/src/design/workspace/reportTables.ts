import type { ReportTable } from '../../shared/contracts.js';

/** The columns of values that can be read side by side on a page, and the characters they hold among them. */
const MOST_VALUES = 8, MOST_CHARACTERS = 76;

/** A row of values for each thing, under its names; with more columns than can be read, in as many tables as they need. */
export function reportTables(names: readonly string[], columns: ReportTable['columns'], rows: readonly { key: readonly string[]; values: readonly string[] }[], title?: string): ReportTable[] {
  if (!columns.length || !rows.length) return [];
  // What the widest value of each column takes, with a little more for its margins.
  const sizes = columns.map(({ label, unit }, index) => 2 + Math.max(label.length, unit.length + 2, ...rows.map(({ values }) => values[index]!.length)));
  const fits = (each: number) => each <= MOST_VALUES && sizes.every((_, from) => from % each || sizes.slice(from, from + each).reduce((sum, size) => sum + size, 0) <= MOST_CHARACTERS);
  let tables = 1;
  while (tables < columns.length && !fits(Math.ceil(columns.length / tables))) tables += 1;
  const each = Math.ceil(columns.length / tables);
  return Array.from({ length: Math.ceil(columns.length / each) }, (_, part) => {
    const [from, to] = [part * each, (part + 1) * each];
    return { ...(title ? { title } : {}), columns: [...names.map((label) => ({ label, unit: '' })), ...columns.slice(from, to)], rows: rows.map(({ key, values }) => [...key, ...values.slice(from, to)]) };
  });
}
