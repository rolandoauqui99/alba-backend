type ReactNode = unknown;

/**
 * required: always in the table. default: in the table unless hidden. optional: out of it unless added.
 * metadata: never drawn, only there to filter or order by.
 */
export type ColumnVisibility = 'required' | 'default' | 'optional' | 'metadata';

export interface Column<T> {
  key: string;
  label: ReactNode;
  /** Plain name for lists and menus; the heading may hold markup. */
  title?: string;
  /** Right-aligned numeric column. */
  numeric?: boolean;
  value(row: T): ReactNode;
  /** What to order by when the value shown is not plain text or a number. */
  sortValue?(row: T): string | number | boolean | null | undefined;
  visibility?: ColumnVisibility;
  /** Columns of one magnitude, as one per level, that are shown or hidden together. */
  family?: string;
  /** Comparison of the text of this column, when natural order is not enough. */
  compare?(a: string, b: string): number;
  /** Long text that may take several lines. */
  wrap?: boolean;
  /** Heading shared with the neighbouring columns of the same group. */
  group?: string;
}
