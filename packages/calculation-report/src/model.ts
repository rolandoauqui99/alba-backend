/**
 * The calculation report as data: what it says, block by block, and how its page is set. The static template draws
 * it; nothing here is markup, and every text of a project stays text.
 */

/** An expression of a procedure as a tree, what the template draws as mathematics. */
export type EquationNode =
  | { kind: 'number'; text: string }
  | { kind: 'word'; text: string }
  | { kind: 'symbol'; base: string; sub?: string; prime?: true }
  | { kind: 'add'; operator: '+' | '-'; left: EquationNode; right: EquationNode }
  | { kind: 'times' | 'juxtapose'; left: EquationNode; right: EquationNode }
  | { kind: 'fraction'; over: EquationNode; under: EquationNode }
  | { kind: 'power'; base: EquationNode; exponent: string }
  | { kind: 'group'; inner: EquationNode }
  | { kind: 'call'; name: 'min' | 'max'; args: readonly EquationNode[] }
  | { kind: 'sum'; inner: EquationNode };

/**
 * A step as an equation: what it gives, equal to its expression, to the same with its values where they differ, and to
 * its result; split, the result goes on a line of its own, where the values would not leave it room.
 */
export interface Equation { lhs: EquationNode; symbolic: EquationNode; numeric?: EquationNode; result: string; split?: true }

/** The formulas the template quotes in the provisions, by name. */
export type FormulaId = 'thickness' | 'axial' | 'density' | 'cracking' | 'diagonal' | 'building' | 'severe' | 'weight' | 'period' | 'base-shear' | 'drift';

/**
 * A number of a table as a spreadsheet takes it: unrounded, in the unit it is shown in, and the formula it comes from
 * when it is worked from others of its column, without «=»; `{r:K}` there stands for row K of the table (counted from 0,
 * as `rows`) in the same column, `{c:N}` for column N (from 0) in the same row, `{d:NAME}` for the datum NAME of the
 * table's `data` in the same column, and `{D:NAME}` for that datum's first value, whatever the column (one for the whole table).
 */
export interface ExactCell { value: number; formula?: string }
/** A datum the formulas of a table read that the table does not show (f′c, fy): its name, its label and its value in each column, in the unit of the label. */
export interface TableDatum { name: string; label: string; values: readonly (number | null)[] }
/** A row of a table: its cells, or the title of the block of rows below it. */
export type TableRow = { cells: readonly string[] } | { title: string };
/** Headers over several columns, above the headers of each: «N1» over «Ve | Me». */
export interface HeaderGroup { title: string; span: number }

/**
 * A step as another program can work it again: its expression with placeholders, `{PD}`, as the procedures write it;
 * the value of each, unrounded, in the unit it is shown in; and the result the application found, the official one.
 */
export interface LiveStep {
  expression: string;
  values: Readonly<Record<string, { value: number; unit: string }>>;
  result: { symbol: string; value: number; unit: string };
}
export interface ProcedureStep { label: string; equation?: Equation; symbolic: string; numeric: string; result: string; live?: LiveStep }
/** What a procedure closes with: its demand against the limit, «σm = 0,56 MPa ≤ Fa = 0,86 MPa», and whether it holds. */
export interface ProcedureCheck {
  text: string;
  verdict: 'Cumple' | 'No cumple';
  /** The two sides, unrounded in the unit shown, by a symbol of each: what a sheet checks again with a conditional. */
  compare?: { left: CheckSide; relation: '≥' | '≤'; right: CheckSide };
}
export interface CheckSide { symbol: string; value: number; unit: string }

/** What the body of the report is made of, each block drawn by the template's own for its kind. */
export type Block =
  | { kind: 'heading'; level: 1 | 2 | 3; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'facts'; items: readonly (readonly [string, string])[] }
  /** With `exact`, each number of its rows unrounded, row by row as `rows`, for a spreadsheet; see ExactCell. */
  | { kind: 'table'; caption: string; headers: readonly string[]; groups?: readonly HeaderGroup[]; rows: readonly TableRow[]; numeric: readonly boolean[]; breakable: boolean; exact?: readonly (readonly (ExactCell | null)[])[]; data?: readonly TableDatum[] }
  | { kind: 'provision'; code: string; clause: string; title: string; before: readonly string[]; after: readonly string[]; formula?: FormulaId }
  | { kind: 'procedure'; reference: string; steps: readonly ProcedureStep[]; checks?: readonly ProcedureCheck[] }
  /** A plan carries how much wider than tall it is: the page it is on may be turned for it. */
  | { kind: 'figure'; svg: string; caption: string; width: number; aspect?: number }
  /** Several drawings in a grid under one caption, each named: the sections of the walls. */
  | { kind: 'gallery'; caption: string; columns: number; items: readonly { svg: string; label: string }[] }
  | { kind: 'signature'; lines: readonly string[] };

/** A font of the report: its family, as installed, and its size in pt. */
export interface ReportFont { family: string; size: number }
/** Three slots across the page: what is written on the left, at the centre and on the right, fields as {campo}. */
export interface PageBand { left: string; center: string; right: string }
/**
 * The page of the report: paper, margins in cm, its tone (a colour #rrggbb), the fonts of its text, headings and
 * tables, and what its header and footer say; the cover has neither.
 */
export interface ReportPage {
  paper: 'a4' | 'us-letter';
  margins: { left: number; right: number; top: number; bottom: number };
  accent: string;
  /** Headings: chapters, and sections under them (their subsections a little smaller). */
  fonts: { body: ReportFont; headings: ReportFont; sections: ReportFont; tables: ReportFont };
  /** The colour the headers of the tables are tinted with, when not the tone's. */
  tableColor?: string;
  /** How the pages with plans are set: turned when the plan is wide, always upright, or always turned. */
  plans: 'auto' | 'portrait' | 'landscape';
  header: PageBand;
  footer: PageBand;
  /** A thin line in the tone under the header and over the footer. */
  rules: boolean;
}

/** A logo, its bytes and their format. */
export interface ReportLogo { bytes: Uint8Array; format: 'png' | 'jpg' }
/** Who the report is for and by, as the engineer gave them; each optional. */
/** Who the report is for and by: its owner and place, its authors (APA: under its title) and the engineer who signs it. */
export interface ReportAuthorship { owner?: string; location?: string; engineer?: string; authors?: readonly string[] }

/** The whole report: its project and date, the codes it applies, who it is for and by, its page, logo and body. */
export interface ReportDocument {
  project: string;
  date: string;
  codes: readonly string[];
  authorship: ReportAuthorship;
  page: ReportPage;
  logo?: ReportLogo;
  body: readonly Block[];
  /** How the numbers of its texts and tables are written: what reads them back as numbers. Unset: a point, no grouping. */
  numbers?: { decimal: '.' | ','; thousands: string };
}
