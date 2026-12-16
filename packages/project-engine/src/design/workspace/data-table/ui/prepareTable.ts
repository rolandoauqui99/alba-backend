import type {ChartColumn,ChartDataset} from '../core/chart.js';
type ReactNode = unknown;
import type {Column} from '../core/column.js';
import {filterRows, filterError, type FilterField, type FilterKind, type FilterValue} from '../core/filterEngine.js';
import type {FilterDescriptor, FilterInputAdapter} from '../core/filterFields.js';
import {sortedRows,type TableSort} from '../core/sort.js';
import {columnOptions, EMPTY_VIEW, visibleColumns, withColumnShown, type ColumnOption, type TableView} from '../core/view.js';
import type {DataTableProps} from './dataTableProps.js';
import type {TableData} from '../core/tableData.js';
import {STATISTIC_LABELS} from './statisticLabels.js';
import {NUMERIC_STATISTICS,statisticKey,summarize,type SummaryRow,type TableSummary} from '../core/summary.js';

/** A summary asks for something only with a group column or a statistic. */
export const isSummarized = (summary: TableSummary | undefined): summary is TableSummary => !!summary && (summary.groupBy.length > 0 || summary.statistics.length > 0);

/** The summary as a table of its own: group columns as the table has them, then one column per statistic. */
function summaryTable<T>(columns: readonly ViewColumn<T>[], rows: readonly T[], summary: TableSummary): PreparedTable {
  const byKey = new Map(columns.map(column => [column.key, column]));
  const known = (key: string) => { const column = byKey.get(key); if (!column) throw new Error(`Columna no disponible para resumir: ${key}.`); return column; };
  const nameOf = (column: ViewColumn<T>) => typeof column.label === 'string' ? column.label : column.filter.label;
  // Values are read as the rows keep them and shown as the column shows its own.
  const shown = (column: ViewColumn<T>, value: FilterValue) => value === undefined || value === null || value === '' ? '-'
    : typeof value === 'number' ? column.plotFormat ? column.plotFormat(value) : String(value) : column.filter.choiceLabel?.(value) ?? String(value);
  const groups: ViewColumn<SummaryRow>[] = summary.groupBy.map(key => { const column = known(key); return {
    key, label: column.label, ...(column.title ? {title: column.title} : {}), ...(column.group ? {group: column.group} : {}), ...(column.numeric ? {numeric: true} : {}),
    filter: column.filter, sortValue: row => row.group[key], value: row => shown(column, row.group[key])}; });
  const statistics: ViewColumn<SummaryRow>[] = summary.statistics.map(item => {
    const column = known(item.key), key = statisticKey(item), counted = item.statistic === 'count';
    const numeric = counted || NUMERIC_STATISTICS.includes(item.statistic) || !!column.numeric, label = `${STATISTIC_LABELS[item.statistic]} ${nameOf(column)}`;
    return {key, label, title: label, numeric, filter: counted ? {label, type: 'number'} : {...column.filter, label},
      sortValue: row => row.values[key], value: row => counted ? String(row.values[key]) : shown(column, row.values[key])};
  });
  const count: ViewColumn<SummaryRow> = {key: 'summary:size', label: 'Filas', title: 'Filas', numeric: true, filter: {label: 'Filas', type: 'number'}, sortValue: row => row.size, value: row => String(row.size)};
  return prepareTable<SummaryRow>({rows: summarize(rows, (key, row) => known(key).sortValue(row), summary), rowKey: row => row.id, columns: [...groups, count, ...statistics]});
}

/** The heading of a column as text, units included, with the group it belongs to. */
const headingOf = <T,>(column: ViewColumn<T>) => { const title = typeof column.label === 'string' ? column.label : column.title ?? column.filter.label; return column.group ? `${column.group} ${title}` : title; };
/** What a cell shows as text; numbers as numbers, in the units shown. A cell drawn with markup says what its label says. */
function cellOf<T>(column: ViewColumn<T>, row: T, asShown: boolean): string | number | null {
  const shown = column.value(row), value = column.sortValue(row);
  const text = typeof shown === 'string' || typeof shown === 'number' ? String(shown)
    : value === null || value === undefined ? '' : column.filter.choiceLabel ? column.filter.choiceLabel(value) : String(value);
  if (!text) return null;
  if (asShown) return text;
  const plain = text.replace(/\s/g, '');
  return column.numeric && /^-?\d+(\.\d+)?(e[-+]?\d+)?$/i.test(plain) ? Number(plain) : text;
}

export interface ColumnFilter {label: string; type: FilterKind; input?: FilterInputAdapter; choiceLabel?(value: string | number | boolean): string}
export interface ViewColumn<T> extends Column<T> {
  filter: ColumnFilter;
  /** Formats an unrounded model value for chart ticks/tooltips. */
  plotFormat?(value:number):string;
  /** Unrounded value in model coordinates/units. */
  sortValue(row: T): FilterValue;
}
export interface PreparedTable {
  chartColumns?:readonly ChartColumn[];
  chartData?(view:TableView):ChartDataset;
  /** Every column can filter, drawn or not: hiding a column keeps the conditions on it. */
  fields: readonly FilterDescriptor[];
  options(view: TableView): readonly ColumnOption[];
  withColumn(view: TableView, id: string, shown: boolean): TableView;
  render(view?: Partial<TableView>, onSort?: (sort: TableSort | undefined) => void): ReactNode;
  /** What is seen, as plain values: to copy or save it elsewhere. As shown: every cell as the text the table shows, decimals and grouping included. */
  data(view?: Partial<TableView>, options?: {asShown?: boolean}): TableData;
}

/** Type-preserving adapter: source rows remain private to their table, not to the toolbar. */
interface ViewTableProps<T> extends DataTableProps<T> {columns: readonly ViewColumn<T>[]}
export function prepareTable<T>(props: ViewTableProps<T>): PreparedTable {
  const fields: FilterField<T>[] = props.columns.map(column => ({key: column.key, label: column.filter.label, type: column.filter.type, read: column.sortValue}));
  const rowsFor=(view:TableView)=>filterRows(props.rows,fields,view.filter);
  const chartColumns:ChartColumn[]=props.columns.map(column=>({key:column.key,label:typeof column.label==='string'?(column.group?`${column.label} (${column.group})`:column.label):column.filter.label,numeric:column.filter.type==='number',
    ...(column.filter.input?{toDisplay:(value:number)=>column.filter.input!.fromValue(value)}:{}),
    ...(column.plotFormat?{format:(value:number)=>column.plotFormat!(column.filter.input?.toValue(value)??value)}:{})}));
  return {
    chartColumns,
    chartData:view=>({columns:chartColumns,rows:sortedRows(rowsFor(view),props.columns,props.order??[],view.sort&&visibleColumns(props.columns,view).some(c=>c.key===view.sort!.key)?view.sort:undefined).map((row,index)=>({id:props.rowKey(row,index),values:Object.fromEntries(props.columns.map(column=>[column.key,column.sortValue(row)]))}))}),
    fields: props.columns.map(column => ({key: column.key, ...column.filter,
      choices: column.filter.type === 'category' ? [...new Set(props.rows.map(column.sortValue))]
        .filter((value): value is string | number | boolean => value !== null && value !== undefined && (typeof value !== 'number' || Number.isFinite(value)))
        .map(value => ({value,label:column.filter.choiceLabel?.(value)??String(value)})) : [],
    })),
    options: view => columnOptions(props.columns, view),
    withColumn: (view, id, shown) => withColumnShown(props.columns, view, id, shown),
    data: (given = {}, options = {}) => {
      const view = {...EMPTY_VIEW, ...given};
      if (isSummarized(view.summary)) { try { return summaryTable(props.columns, rowsFor(view), view.summary).data(view.sort ? {sort: view.sort} : {}, options); } catch { return {headers: [], rows: []}; } }
      const shown = visibleColumns(props.columns, view).map(column => props.columns.find(own => own.key === column.key)!);
      const rows = sortedRows(rowsFor(view), props.columns, props.order ?? [], view.sort && shown.some(column => column.key === view.sort!.key) ? view.sort : undefined);
      return {headers: shown.map(headingOf), rows: rows.map(row => shown.map(column => cellOf(column, row, !!options.asShown)))};
    },
    /** Without an interface, a table renders as its plain data. */
    render(given = {}) { return this.data(given); },
  };
}
export const messageTable = (message: ReactNode): PreparedTable => ({fields: [], options: () => [], withColumn: view => view, render: () => message, data: () => ({headers: [], rows: []})});
