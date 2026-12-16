import type { Column } from '../core/column.js';
import type { RowPick } from '../core/rowSelection.js';
import type { TableSort } from '../core/sort.js';

export interface DataTableProps<T> {
  columns: readonly Column<T>[];
  /** Which columns to draw; the others still give the rows their order. Without it, all but metadata. */
  visibleKeys?: ReadonlySet<string>;
  rows: readonly T[];
  rowKey(row: T, index: number): string;
  selected?: string | undefined;
  /** Rows picked together; with it, `selected` is not needed. */
  isSelected?(row: T): boolean;
  /**
   * A click picks the row; with Ctrl it goes in or out of those picked, with Shift it picks the run from the last one.
   * Without it, the table keeps the rows picked itself, marked, for what is done with them from its menu.
   */
  onSelect?(row: T, pick: RowPick<T>): void;
  /** What can be done with the rows marked, from the menu of a right click on them. */
  rowMenu?(rows: readonly T[]): readonly unknown[];
  /** What a double click on a row does. */
  onActivate?(row: T): void;
  /** How a row stands out for what it holds. */
  rowClass?(row: T): string | undefined;
  /** Columns that give the rows their usual order; without them, the order of the data. */
  order?: readonly string[];
  empty?: string;
  /** With both, whoever holds the view holds the order too; without them, the table does. */
  sort?: TableSort | undefined;
  onSort?(sort: TableSort | undefined): void;
}
