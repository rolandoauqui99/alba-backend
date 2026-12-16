import type {Column} from './column.js';
import {EMPTY_FILTER, type TableFilter} from './filterEngine.js';
import type {TableSort} from './sort.js';

/** How the engineer chose to look at one table. It never touches the rows themselves. */
export interface TableView {
  chart?:{config:import('./chart.js').ChartConfig;visible:boolean};
  filter: TableFilter;
  sort?: TableSort | undefined;
  /** Default columns taken out. Only the changes are kept, so a new column still appears. */
  hidden: readonly string[];
  /** Optional columns brought in. */
  added: readonly string[];
  /** Rows grouped and summarized in place of the rows themselves, after the filter. */
  summary?: import('./summary.js').TableSummary | undefined;
}
export const EMPTY_VIEW: TableView = {filter: EMPTY_FILTER, hidden: [], added: []};

/** One entry of the column list: a column, or all the columns of a family. */
export interface ColumnOption {
  id: string;
  label: string;
  shown: boolean;
  /** Required, or the last one left: the table is never empty. */
  locked: boolean;
}

const columnId = <T,>(column: Column<T>): string => column.family ?? column.key;

function isShown<T>(column: Column<T>, view: TableView): boolean {
  const id = columnId(column);
  switch (column.visibility ?? 'default') {
    case 'required': return true;
    case 'metadata': return false;
    case 'optional': return view.added.includes(id);
    default: return !view.hidden.includes(id);
  }
}

export function visibleColumns<T>(columns: readonly Column<T>[], view: TableView): readonly Column<T>[] {
  return columns.filter((column) => isShown(column, view));
}

export function columnOptions<T>(columns: readonly Column<T>[], view: TableView): readonly ColumnOption[] {
  const listed = columns.filter((column) => column.visibility !== 'metadata');
  const ids = new Set(visibleColumns(listed, view).map(columnId));
  const seen = new Set<string>();
  return listed.flatMap((column): ColumnOption[] => {
    const id = columnId(column);
    if (seen.has(id)) return [];
    seen.add(id);
    const shown = ids.has(id);
    const title = column.title ?? (typeof column.label === 'string' ? column.label : column.key);
    // A column of a group is named with it, so two F of different groups read apart; a family is one entry for all its groups.
    return [{id, label: column.group && !column.family ? `${title} (${column.group})` : title, shown, locked: column.visibility === 'required' || (shown && ids.size === 1)}];
  });
}

/** Whichever kind the column is, the view keeps only how it differs from the table as defined. */
export function withColumnShown<T>(columns: readonly Column<T>[], view: TableView, id: string, shown: boolean): TableView {
  const column = columns.find((item) => columnId(item) === id);
  if (!column || column.visibility === 'required' || column.visibility === 'metadata') return view;
  const without = (ids: readonly string[]) => ids.filter((item) => item !== id);
  return column.visibility === 'optional'
    ? {...view, added: shown ? [...without(view.added), id] : without(view.added)}
    : {...view, hidden: shown ? without(view.hidden) : [...without(view.hidden), id]};
}
