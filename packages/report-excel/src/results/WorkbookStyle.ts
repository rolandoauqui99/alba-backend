import type ExcelJS from 'exceljs';

/**
 * How every workbook of the application looks, as the engineer sets it once for all: the font, the colours of the
 * column headings, of the titles of the blocks and of the rows of data the formulas read (#rrggbb, without «#»),
 * whether cells are framed, how a sheet prints and whether its headings stay in view.
 */
export interface WorkbookStyle {
  font: string;
  size: number;
  header: string;
  title: string;
  data: string;
  borders: boolean;
  orientation: 'portrait' | 'landscape';
  fitWidth: boolean;
  freeze: boolean;
}

export const DEFAULT_WORKBOOK_STYLE: WorkbookStyle = {
  font: 'Arial', size: 10, header: '173D57', title: '2563A6', data: 'FFF4D6', borders: true, orientation: 'landscape', fitWidth: true, freeze: true,
};

let current: WorkbookStyle = DEFAULT_WORKBOOK_STYLE;
const HEX = /^[0-9a-f]{6}$/i;

/** A style as it can be trusted: each part checked, what is missing or wrong as it starts. */
export function normalizeWorkbookStyle(own: Partial<WorkbookStyle> | undefined): WorkbookStyle {
  const base = DEFAULT_WORKBOOK_STYLE, colour = (value: unknown, fallback: string) => typeof value === 'string' && HEX.test(value.replace('#', '')) ? value.replace('#', '').toUpperCase() : fallback;
  return {
    font: typeof own?.font === 'string' && own.font.trim() ? own.font.trim() : base.font,
    size: typeof own?.size === 'number' && own.size >= 6 && own.size <= 24 ? Math.round(own.size) : base.size,
    header: colour(own?.header, base.header), title: colour(own?.title, base.title), data: colour(own?.data, base.data),
    borders: typeof own?.borders === 'boolean' ? own.borders : base.borders,
    orientation: own?.orientation === 'portrait' ? 'portrait' : own?.orientation === 'landscape' ? 'landscape' : base.orientation,
    fitWidth: typeof own?.fitWidth === 'boolean' ? own.fitWidth : base.fitWidth,
    freeze: typeof own?.freeze === 'boolean' ? own.freeze : base.freeze,
  };
}

/** The style the workbooks are written with from now on, for every writer of this process. */
export function setWorkbookStyle(style: Partial<WorkbookStyle> | undefined): WorkbookStyle { return current = normalizeWorkbookStyle(style); }
export const workbookStyle = (): WorkbookStyle => current;

/** The text over a colour: white on a dark one, black on a light one. */
export function inkOn(colour: string): string {
  const [r, g, b] = [0, 2, 4].map((at) => parseInt(colour.slice(at, at + 2), 16) / 255) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.55 ? 'FFFFFFFF' : 'FF000000';
}
export const solid = (colour: string): ExcelJS.Fill => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${colour}` } });
export const fontOf = (style: WorkbookStyle, own: Partial<ExcelJS.Font> = {}): Partial<ExcelJS.Font> => ({ name: style.font, size: style.size, ...own });
/** How a sheet prints: turned or upright, as wide as the page when asked. */
export const pageOf = (style: WorkbookStyle): Partial<ExcelJS.PageSetup> => ({ orientation: style.orientation, ...(style.fitWidth ? { fitToPage: true, fitToWidth: 1, fitToHeight: 0 } : {}) });
