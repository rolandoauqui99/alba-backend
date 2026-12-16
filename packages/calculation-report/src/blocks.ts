/** The blocks of the body, built from what the chapters report: plain data, the template decides how each looks. */
import type { Block, ExactCell, HeaderGroup, TableDatum, ProcedureCheck, ProcedureStep, TableRow } from './model.js';
import type { Provision } from './provisions.js';

export const heading = (level: 1 | 2 | 3, text: string): Block => ({ kind: 'heading', level, text });
export const paragraph = (text: string): Block => ({ kind: 'paragraph', text });
/** A list of named values: what a datum is and how much. */
export const facts = (items: readonly (readonly [string, string])[]): Block => ({ kind: 'facts', items });

/** A number as a table shows it: digits, separators, sign, exponent or percent; a dash is no value. */
const NUMBER = /^[-−+]?[\d\s.,]+(e[-+]?\d+)?( ?%)?$/i;
const EMPTY = new Set(['', '—']);
/** A table this short is kept on one page. */
const SHORT_TABLE = 15;

export interface TableBlock { title: string; rows: readonly (readonly string[])[] }
export interface ReportTable { caption: string; headers: readonly string[]; groups?: readonly HeaderGroup[]; rows?: readonly (readonly string[])[]; blocks?: readonly TableBlock[]; exact?: readonly (readonly (ExactCell | null)[])[]; data?: readonly TableDatum[] }

/** A table: headed, its rows as they are shown, blocks headed by a row of their own; which columns hold numbers; a short one kept whole. */
export function table({ caption, headers, groups, rows = [], blocks = [], exact, data }: ReportTable): Block {
  const all = [...rows, ...blocks.flatMap((block) => block.rows)];
  const numeric = headers.map((_, n) => { const values = all.map((cells) => cells[n] ?? '').filter((cell) => !EMPTY.has(cell)); return values.length > 0 && values.every((cell) => NUMBER.test(cell)); });
  const body: TableRow[] = [...rows.map((cells) => ({ cells })), ...blocks.flatMap((block) => [{ title: block.title }, ...block.rows.map((cells) => ({ cells }))])];
  return { kind: 'table', caption, headers, ...(groups?.length ? { groups } : {}), rows: body, numeric, breakable: all.length + blocks.length > SHORT_TABLE, ...(exact ? { exact } : {}), ...(data?.length ? { data } : {}) };
}

/** A table split in blocks by the value of one of its columns, that column left out; each block sorted as asked. */
export function blockedTable({ caption, headers, rows }: { caption: string; headers: readonly string[]; rows: readonly (readonly string[])[] },
  by: number, title: (value: string) => string, compare?: (a: readonly string[], b: readonly string[]) => number): Block {
  const values = [...new Set(rows.map((row) => row[by] ?? ''))];
  const without = (cells: readonly string[]) => cells.filter((_, n) => n !== by);
  return table({ caption, headers: without(headers), blocks: values.map((value) => {
    const own = rows.filter((row) => (row[by] ?? '') === value);
    return { title: title(value), rows: (compare ? [...own].sort(compare) : own).map(without) };
  }) });
}

/** A provision of a code, as it is published: its text, and the formula it gives after the paragraph that introduces it (the first, unless said). */
export const provision = ({ code, clause, title, text, formula, formulaAfter = 1 }: Provision): Block =>
  ({ kind: 'provision', code, clause, title, before: text.slice(0, formulaAfter), after: text.slice(formulaAfter), ...(formula ? { formula } : {}) });

/** A calculation as it was made, each step as an equation where it could be read as one, else as text; closed by its checks. */
export const procedure = (reference: string, steps: readonly ProcedureStep[], checks: readonly ProcedureCheck[] = []): Block =>
  ({ kind: 'procedure', reference, steps, ...(checks.length ? { checks } : {}) });

/** A line to sign over, and under it who signs. */
export const signature = (lines: readonly string[]): Block => ({ kind: 'signature', lines });

/** Drawings in a grid of so many columns, each named, under one caption. */
export const gallery = (caption: string, items: readonly { svg: string; label: string }[], columns: number): Block => ({ kind: 'gallery', caption, columns, items });

/** A figure drawn as SVG, across the given part of the width. */
export const svgFigure = (svg: string, caption: string, width = 1): Block => ({ kind: 'figure', svg, caption, width });
/** A plan, told how much wider than tall it is: the page it is on may be turned for it. */
export const planFigure = (svg: string, caption: string, aspect: number): Block => ({ kind: 'figure', svg, caption, width: 1, aspect });
