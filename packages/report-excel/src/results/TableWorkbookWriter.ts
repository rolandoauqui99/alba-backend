import ExcelJS from 'exceljs';
import { fontOf, inkOn, pageOf, solid, workbookStyle, type WorkbookStyle } from './WorkbookStyle.js';

/**
 * A number that may be worked from others: its value, and the formula it comes from, without «=», `{r:K}` standing for
 * row K of its block (counted from 0) in the same column, `{c:N}` for column N (from 0) in the same row and `{rc:K,N}`
 * for row K, column N of its block, fixed ($A$1) as a datum of the whole block is.
 */
export interface FormulaCell { value: number; formula?: string }
type Row = readonly (string | number | null | FormulaCell)[];

/**
 * A table as it is seen: headings and the values of each row, numbers kept as numbers. With sections, the rows are
 * split in blocks, each under its own title and headings. With decimals, each numeric column shows that many.
 */
export interface TableSheet {
  name: string;
  headers: readonly string[];
  rows: readonly Row[];
  /** A block may carry its own headings and decimals: tables of different columns on one sheet. */
  sections?: readonly { title: string; rows: readonly Row[]; headers?: readonly string[]; decimals?: readonly (number | null)[];
    /** Decimals of each cell, row by row, over those of its column: a column of steps of different precision. */
    cellDecimals?: readonly (readonly (number | null)[])[];
    /** How many of its first rows are data the formulas read (f′c, fy): tinted apart. */
    dataRows?: number }[];
  /** Decimals shown in each column; none, as Excel shows it. */
  decimals?: readonly (number | null)[];
  /** Whether thousands are grouped in the numbers shown. */
  thousands?: boolean;
  /** Who signs the sheet: a line to sign on and these lines under it, after the last row. */
  signature?: readonly string[];
}

/** Excel limits a sheet name to 31 characters, without these. */
const sheetName = (name: string) => name.replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31) || 'Tabla';

/** One sheet in the style set: headings shaded, cells framed, the first row in view, widths that fit. */
export function writeTableWorkbook(table: TableSheet): Promise<Uint8Array> {
  return writeTablesWorkbook([table]);
}

/** Whether the numbers worked from others go as their formulas, without, each as its value; and the style, unset the one set for the process. */
export interface WorkbookOptions { formulas?: boolean; style?: WorkbookStyle }

/** One sheet per table, each styled as writeTableWorkbook does; names made unique as Excel requires. */
export async function writeTablesWorkbook(tables: readonly TableSheet[], options: WorkbookOptions = {}): Promise<Uint8Array> {
  if (!tables.length) throw new Error('El libro necesita al menos una hoja.');
  const workbook = new ExcelJS.Workbook(), used = new Set<string>(), style = options.style ?? workbookStyle();
  for (const table of tables) {
    let name = sheetName(table.name);
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${sheetName(table.name).slice(0, 27)} (${n})`;
    used.add(name.toLowerCase());
    addSheet(workbook, name, table, options.formulas === true, style);
  }
  return new Uint8Array(await workbook.xlsx.writeBuffer());
}

/** The letters of a column of a sheet, from 1: A, …, Z, AA. */
const letter = (column: number): string => column <= 0 ? '' : letter(Math.floor((column - 1) / 26)) + String.fromCharCode(65 + (column - 1) % 26);

const border = { style: 'thin' as const, color: { argb: 'FFBFC5CC' } };
const framed = { top: border, left: border, bottom: border, right: border };
const frame = (cell: ExcelJS.Cell, style: WorkbookStyle) => { if (style.borders) cell.border = framed; };

/** The Excel format of a number with these decimals: "0.000", or "#,##0.000" with thousands grouped. */
const numberFormat = (decimals: number, thousands: boolean) => `${thousands ? '#,##0' : '0'}${decimals > 0 ? `.${'0'.repeat(decimals)}` : ''}`;

function addSheet(workbook: ExcelJS.Workbook, name: string, table: TableSheet, formulas: boolean, style: WorkbookStyle): void {
  const sections = table.sections;
  // Headings in view: of the one table of a sheet; a sheet of blocks has none that hold for all.
  const sheet = workbook.addWorksheet(name, { ...(!sections && style.freeze ? { views: [{ state: 'frozen', ySplit: 1 }] } : {}), pageSetup: pageOf(style) });
  const width = Math.max(table.headers.length, ...(sections ?? []).map((section) => section.headers?.length ?? 0), 1);
  const headings = (headers: readonly string[]) => {
    if (!headers.length) return;
    const row = sheet.addRow([...headers]);
    row.eachCell({ includeEmpty: true }, (cell) => {
      frame(cell, style);
      cell.font = fontOf(style, { bold: true, color: { argb: inkOn(style.header) } });
      cell.fill = solid(style.header);
      cell.alignment = { vertical: 'middle', wrapText: true };
    });
  };
  const values = (rows: readonly Row[], decimalsOf: readonly (number | null)[] | undefined = table.decimals, count = width, own?: readonly (readonly (number | null)[])[], data = 0) => {
    const first = sheet.rowCount + 1;
    for (const [index, values] of rows.entries()) {
      const at = first + index;
      // `{r:K}` and `{c:N}` as cells of this sheet: the row of the block, the column of the sheet.
      const cellOf = (formula: string, column: number) => formula
        .replace(/\{r:(\d+)\}/g, (_, k: string) => `${letter(column)}${first + Number(k)}`)
        .replace(/\{c:(\d+)\}/g, (_, n: string) => `${letter(Number(n) + 1)}${at}`)
        .replace(/\{rc:(\d+),(\d+)\}/g, (_, k: string, n: string) => `$${letter(Number(n) + 1)}$${first + Number(k)}`);
      const row = sheet.addRow(values.map((value, column) => value === null ? '' : typeof value !== 'object' ? value
        : formulas && value.formula ? { formula: cellOf(value.formula, column + 1), result: value.value } : value.value));
      for (let column = 1; column <= Math.max(count, values.length); column++) {
        const cell = row.getCell(column), decimals = own?.[index]?.[column - 1] ?? decimalsOf?.[column - 1];
        frame(cell, style);
        cell.font = fontOf(style, index < data ? { color: { argb: inkOn(style.data) } } : {});
        if (index < data) cell.fill = solid(style.data);
        const kept = values[column - 1], number = typeof kept === 'number' || (kept !== null && typeof kept === 'object');
        if (number && decimals !== null && decimals !== undefined) cell.numFmt = numberFormat(decimals, !!table.thousands);
      }
    }
  };
  if (!sections) { headings(table.headers); values(table.rows); }
  else sections.forEach((section, n) => {
    // A blank row between blocks, then the block's title over its whole width.
    if (n > 0) sheet.addRow([]);
    const title = sheet.addRow([section.title]);
    sheet.mergeCells(title.number, 1, title.number, width);
    title.getCell(1).font = fontOf(style, { bold: true, size: style.size + 2, color: { argb: inkOn(style.title) } });
    title.getCell(1).fill = solid(style.title);
    title.getCell(1).alignment = { vertical: 'middle' };
    headings(section.headers ?? table.headers);
    values(section.rows, section.decimals ?? table.decimals, (section.headers ?? table.headers).length, section.cellDecimals, section.dataRows ?? 0);
  });
  if (table.signature?.length) {
    sheet.addRow([]); sheet.addRow([]);
    const line = sheet.addRow(['']);
    line.getCell(1).border = { bottom: { style: 'thin', color: { argb: 'FF000000' } } };
    for (const text of table.signature) { const cell = sheet.addRow([text]).getCell(1); cell.alignment = { horizontal: 'center' }; cell.font = fontOf(style); }
  }
  const all = sections ? sections.flatMap((section) => section.rows) : table.rows;
  const headers = [table.headers, ...(sections ?? []).map((section) => section.headers ?? [])];
  for (let column = 0; column < width; column++) {
    const longest = Math.max(...headers.map((row) => (row[column] ?? '').length), ...all.map((row) => { const value = row[column]; return String(value !== null && typeof value === 'object' ? value.value : value ?? '').length; }));
    sheet.getColumn(column + 1).width = Math.min(60, Math.max(8, longest + 2));
  }
}
