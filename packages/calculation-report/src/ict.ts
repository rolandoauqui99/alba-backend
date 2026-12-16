/**
 * The calculation report as a CivilMath (IngeCalc) sheet, `.ict` (its language, §11): a complement of the PDF, from the
 * same blocks. What is written:
 * - titles, paragraphs and provisions as text regions (`> `, Markdown);
 * - tables, and lists of data, as grids (§11.9), the region the sheet shows as a table, each cell as the report shows it;
 * - each step of a procedure that can be worked again as a math region: its data defined with their units (the units
 *   written between backquotes, so that no variable of the sheet stands for them) and its formula, with `steps`, for
 *   CivilMath to work it out and show the substitution; what it cannot write (a sum over the walls, an expression this
 *   does not read) stays as text with the application's result, which is the official one;
 * - figures as SVG files beside the sheet, in a folder of its own, by a relative path.
 * Nothing of the project is written as a directive, an attribute or a formula of its own: names and texts are escaped.
 */
import type { Block, CheckSide, FormulaId, LiveStep, ProcedureCheck, ProcedureStep, ReportDocument, ReportFont, TableRow } from './model.js';
import { parse, type Node } from './math.js';
import { FALLBACK_FONT, accentColor } from './page.js';

/** A file the sheet refers to, by its path relative to the sheet. */
export interface IctFile { path: string; content: string | Uint8Array }
/** A result the sheet works out, where it is, and what the application found for it: what a check compares. */
export interface IctExpected { line: number; name: string; value: number; unit: string }
export interface IctSheet { text: string; files: readonly IctFile[]; expected: readonly IctExpected[] }

/** The width of the text of an A4 page in CivilMath's margins, mm: what a figure takes. */
const TEXT_WIDTH = 170;

/** Markdown's punctuation, escaped: a text of the project is read as text, never as markup or a formula (`$`). */
export const markdownText = (text: string): string => text.replace(/[\\`*_[\]{}<>()#+\-.!|$~^&]/g, (char) => `\\${char}`);
/** A text between the quotes of a directive or an attribute: it takes no quotes, nor lines. */
const quoted = (text: string) => text.replace(/"/g, '”').replace(/[\r\n]+/g, ' ').trim();

/**
 * Each formula the provisions quote, in the sheet's own notation, one equation a line: CivilMath draws each as a formula
 * and a Mathcad sheet as an equation it does not work out. A text between them says what each is for.
 */
const FORMULAS: Readonly<Record<FormulaId, readonly (string | { text: string })[]>> = {
  thickness: ['t ≥ h/20'],
  axial: ["σ_m = P_m/(L·t) ≤ 0.2·f'_m·(1 - (h/(35·t))^2) ≤ 0.15·f'_m"],
  density: ['Σ(L·t)/A_p ≥ Z·U·S·N/56'],
  cracking: ['V_e ≤ 0.55·V_m'],
  diagonal: ['α = V_e·L/M_e', '1/3 ≤ α ≤ 1'],
  building: ['ΣV_mi ≥ V_Ei'],
  severe: ['V_ui = V_ei·V_m1/V_e1', 'M_ui = M_ei·V_m1/V_e1'],
  weight: ['P = P_D + k·P_L'],
  period: ['T = h_n/C_T'],
  'base-shear': ['V = Z·U·C·S/R·P'],
  // A limit over a quotient has no name of the sheet: it stays as written.
  drift: [{ text: 'Estructuras regulares:' }, 'Δ_i = 0.75·R·Δ_e', { text: 'Estructuras irregulares:' }, 'Δ_i = 0.85·R·Δ_e', 'Δ_i/h_i ≤ (Δ/h)_{máx}'],
};
/** The lines of a formula the provisions quote: each equation as a formula of its own line, apart from the text. */
const formulaLines = (id: FormulaId) => FORMULAS[id].flatMap((item) => [typeof item === 'string' ? `$$${item}$$` : markdownText(item.text), '']);

/**
 * A name of the procedures as an identifier of the sheet: f′c as f'_c, Pg as P_g, As.req as A_s.req (its part after the
 * point, more subscript); undefined where it cannot be one.
 */
const SPECIAL: Readonly<Record<string, string>> = { fm: "f'_m", fc: "f'_c", vm: "v'_m", φMn: 'φM_n', φVc: 'φV_c' };
export function ictName(name: string): string | undefined {
  const point = name.indexOf('.'), head = point > 0 ? name.slice(0, point) : name, tail = point > 0 ? name.slice(point) : '';
  const own = (SPECIAL[head] ?? (/^[^_\s]_.+$/u.test(head) ? head : /^[A-Za-zͰ-Ͽ][A-Za-z0-9Ͱ-Ͽ]{1,2}$/u.test(head) ? `${head[0]}_${head.slice(1)}` : head)) + tail;
  // XID letters, digits, `_`, a prime and `.` before a letter; never ending in `_` nor with `__`.
  return /^[\p{L}°][\p{L}\p{N}_']*(\.[\p{L}\p{N}]+)*$/u.test(own) && !own.endsWith('_') && !own.includes('__') ? own : undefined;
}
/** A unit as the application labels it, kN/m², as the sheet writes it, kN/m^2. */
export const ictUnit = (unit: string): string => unit.replace(/²/g, '^2').replace(/³/g, '^3').replace(/⁴/g, '^4').replace(/\s+/g, '');
/** A number as the sheet reads it: the point as decimal separator, every figure kept. */
const ictNumber = (value: number) => String(Number(value.toPrecision(15)));
/**
 * A datum as the sheet writes it, as an engineer would: three decimals, four figures at least where it is smaller
 * (5.054 tonnef, 0.01472 m); what the sheet works out from it differs from the application's only past them.
 */
export function ictDatum(value: number): number {
  if (!Number.isFinite(value) || value === 0) return value;
  return Number(value.toFixed(Math.min(12, Math.max(3, 3 - Math.floor(Math.log10(Math.abs(value)))))));
}
/** Whether a name the sheet has already holds this value: a datum it wrote rounded, or a result it worked out. */
const holds = (before: number | undefined, value: number) => before !== undefined
  && (before === ictDatum(value) || Math.abs(before - value) <= 1e-9 * Math.max(1, Math.abs(value)));
/** The definition of a datum, rounded, with its unit; noted as known. */
function datumLine(id: string, value: number, unit: string, known: Map<string, number>): string {
  const own = ictDatum(value);
  known.set(id, own);
  return `${id} := ${ictNumber(own)}${unit ? ` \`${ictUnit(unit)}\`` : ''}`;
}

/** An expression of the procedures as one of the sheet, with the identifier of each placeholder; undefined where it has no such form. */
function ictExpression(node: Node, name: (placeholder: string) => string | undefined): string | undefined {
  const own = (child: Node) => ictExpression(child, name);
  switch (node.kind) {
    case 'number': return node.text;
    case 'symbol': return node.placeholder ? name(node.name) : undefined;
    case 'add': { const left = own(node.left), right = own(node.right); return left && right ? `${left} ${node.operator} ${right}` : undefined; }
    case 'multiply': { const left = own(node.left), right = own(node.right); return left && right ? `${left}·${right}` : undefined; }
    case 'divide': { const left = own(node.left), right = own(node.right); return left && right ? `${left}/${right}` : undefined; }
    case 'power': { const base = own(node.base); return base ? `${base}^${node.exponent}` : undefined; }
    case 'group': { const inner = own(node.inner); return inner ? `(${inner})` : undefined; }
    case 'call': { const args = node.args.map(own); return args.every(Boolean) ? `${node.name}(${args.join(', ')})` : undefined; }
    // A sum over the walls has no values here to sum.
    case 'sum': return undefined;
  }
}
/** The placeholders an expression reads. */
function placeholders(node: Node): string[] {
  switch (node.kind) {
    case 'symbol': return node.placeholder ? [node.name] : [];
    case 'add': case 'multiply': case 'divide': return [...placeholders(node.left), ...placeholders(node.right)];
    case 'power': return placeholders(node.base);
    case 'group': return placeholders(node.inner);
    case 'call': return node.args.flatMap(placeholders);
    default: return [];
  }
}

/** The lines of a step worked again by the sheet: its data, those not already given by a step before it, and its formula. */
function liveLines(live: LiveStep, reference: string, known: Map<string, number>): { data: string[]; formula: string; name: string } | undefined {
  let node: Node;
  try { node = parse(live.expression); } catch { return undefined; }
  const result = ictName(live.result.symbol), reads = [...new Set(placeholders(node))];
  if (!result || reads.some((placeholder) => !live.values[placeholder] || !ictName(placeholder))) return undefined;
  const expression = ictExpression(node, ictName);
  if (!expression) return undefined;
  const data = reads.flatMap((placeholder) => {
    const own = live.values[placeholder]!, id = ictName(placeholder)!;
    // A value a step before it gave is read from that step: the calculation goes on from it.
    return holds(known.get(id), own.value) ? [] : [datumLine(id, own.value, own.unit, known)];
  });
  known.set(result, live.result.value);
  return { data, formula: `@[steps, ref="${quoted(reference)}"] ${result} := ${expression} =${live.result.unit ? ` ${ictUnit(live.result.unit)}` : ''}`, name: result };
}

type Numbers = NonNullable<ReportDocument['numbers']>;
/** Whether a text is a number as the report writes it, with the project's separators: what is aligned as a number. */
function isNumber(text: string, { decimal, thousands }: Numbers): boolean {
  let plain = text.trim().replace(/−/g, '-').replace(/[\s\u00a0\u202f]/g, '');
  if (thousands.trim()) plain = plain.split(thousands.trim()).join('');
  if (decimal === ',') plain = plain.replace(',', '.');
  return /^-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?(?:%)?$/.test(plain);
}
/**
 * A check as a conditional the sheet works out, `if(A_s ≥ A_s.req, "Cumple", "No cumple") =`, after the sides it does
 * not hold yet; undefined where a side has no name of the sheet.
 */
function checkLines(check: ProcedureCheck, known: Map<string, number>): string[] | undefined {
  const compare = check.compare;
  if (!compare) return undefined;
  const left = ictName(compare.left.symbol), right = ictName(compare.right.symbol);
  if (!left || !right || left === right) return undefined;
  const side = (id: string, own: CheckSide) => holds(known.get(id), own.value) ? [] : [datumLine(id, own.value, own.unit, known)];
  return [...side(left, compare.left), ...side(right, compare.right), `if(${left} ${compare.relation} ${right}, "Cumple", "No cumple") =`];
}

/** The letters of a column of a grid: A, …, Z, AA, … */
function columnName(index: number): string {
  let name = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
}
/** A text of a cell between its quotes: it takes no quotes (a typographic one in their place), nor lines. */
const cellText = (text: string) => `"${text.replace(/\\/g, '\\\\').replace(/"/g, '”').replace(/[\r\n]+/g, ' ')}"`;
/** About how wide a character of a cell is, mm, the narrowest a column is drawn and the widest a grid takes one. */
const CHARACTER = 2.1, NARROWEST = 12, WIDEST = 300;
/** A text longer than this does not go in its cell (a grid does not wrap its lines): it goes under the table, numbered. */
const LONGEST_CELL = 60;

/**
 * A table as a grid of CivilMath (§11.9), the region the sheet shows as a table. Every cell is a text, as the report
 * shows it: numbers with its decimals and separators, the unit in their header, aligned right. Not as values: the
 * CivilMath app hides every cell that holds a number (its rule `.num { display: none }`, meant for the numbers of its
 * regions, catches the cells it marks `num` too), and the tables of a report are results, not data to work with.
 * Headers bold and centred, those over several columns in a row of their own above (a grid joins no cells), each
 * block's title in a bold row of its own; the columns as wide as to take the width of the text, the table across it
 * from margin to margin (a grid takes no alignment). `names`: a list of data, its names, the first column, in bold.
 */
function gridLines(headers: readonly string[], groups: readonly { title: string; span: number }[] | undefined, rows: readonly TableRow[], numbers: Numbers, names = false): string[] {
  const cells: string[] = [], heads: number[] = [], titles: number[] = [], data: number[] = [];
  const count = Math.max(1, headers.length, ...rows.map((own) => 'cells' in own ? own.cells.length : 1));
  const widest = Array<number>(count).fill(0);
  const put = (column: number, row: number, text: string) => {
    cells.push(`    ${columnName(column)}${row}: ${cellText(text)}`);
    widest[column] = Math.max(widest[column] ?? 0, text.length);
  };
  let row = 0;
  // The long texts of the data, each once, under the table; their cells say which, (1).
  const notes: string[] = [];
  const noted = (text: string) => { if (text.length <= LONGEST_CELL) return text; const at = notes.indexOf(text); return `(${at >= 0 ? at + 1 : notes.push(text)})`; };
  if (groups?.some((group) => group.title)) {
    row += 1; heads.push(row);
    groups.reduce((column, group) => { if (group.title) cells.push(`    ${columnName(column)}${row}: ${cellText(group.title)}`); return column + group.span; }, 0);
  }
  if (headers.some(Boolean)) { row += 1; heads.push(row); headers.forEach((header, column) => { if (header) put(column, row, header); }); }
  for (const own of rows) {
    row += 1;
    // A block's title stands over the whole row: it sets no column's width.
    if ('title' in own) { titles.push(row); cells.push(`    A${row}: ${cellText(own.title)}`); continue; }
    data.push(row);
    own.cells.forEach((cell, column) => { if (cell.trim()) put(column, row, noted(cell.trim())); });
  }
  const last = columnName(count - 1);
  // A column whose data are all numbers (or no value, «—»), aligned right along its data.
  const numeric = Array.from({ length: count }, (_, column) => {
    const values = rows.flatMap((own) => 'cells' in own ? [own.cells[column] ?? ''] : []).filter((cell) => cell.trim() && cell.trim() !== '—');
    return values.length > 0 && values.every((cell) => isNumber(cell, numbers));
  });
  const right = data.length ? numeric.flatMap((own, column) => own ? [`    style: ${columnName(column)}${data[0]}:${columnName(column)}${data.at(-1)} right`] : []) : [];
  // As wide as each column's longest text asks, together the width of the text where that is narrower.
  const natural = widest.map((chars) => Math.max(NARROWEST, chars * CHARACTER)), total = natural.reduce((sum, width) => sum + width, 0);
  const widths = natural.map((width, column) => `    width: ${columnName(column)} = ${Math.min(WIDEST, Number((total < TEXT_WIDTH ? width * TEXT_WIDTH / total : width).toFixed(1)))}`);
  const styles = [...heads.map((at) => `    style: A${at}:${last}${at} bold center`), ...titles.map((at) => `    style: A${at}:${last}${at} bold`), ...right,
    ...(names && row ? [`    style: A1:A${row} bold`] : [])];
  return ['grid {', `    print: A1:${last}${Math.max(1, row)}`, ...widths, ...styles, ...cells, '}', '',
    ...(notes.length ? [...notes.flatMap((note, at) => [`> (${at + 1}) ${markdownText(note)}`, '>']).slice(0, -1), ''] : [])];
}

/** The styles of the sheet's texts, the report's own fonts and tone: its text, its chapters and its sections. */
const STYLE = { 1: 'Capítulo', 2: 'Sección', 3: 'Subsección' } as const;
function styleLines(page: ReportDocument['page']): string[] {
  // The report's own family, which only its compiler has, as one every computer has.
  const family = (font: ReportFont) => quoted(font.family === FALLBACK_FONT ? 'Cambria' : font.family) || 'Cambria';
  const size = (value: number) => Math.min(72, Math.max(6, Math.round(value * 2) / 2));
  const color = accentColor(page.accent).slice(1).toLowerCase(), { body, headings, sections } = page.fonts;
  const heading = (font: ReportFont, points: number) => `font="${family(font)}", size=${size(points)}, bold, color=${color}`;
  return [`%style "Normal" = font="${family(body)}", size=${size(body.size)}`, `%style "${STYLE[1]}" = ${heading(headings, headings.size)}`,
    `%style "${STYLE[2]}" = ${heading(sections, sections.size)}`, `%style "${STYLE[3]}" = ${heading(sections, Math.max(body.size, sections.size - 1.5))}`];
}

/** The width and height of an SVG, mm, at the part of the text width it takes. */
function figureSize(svg: string, width: number, aspect?: number): string {
  const box = /viewBox\s*=\s*"[\d.\s-]*?\s([\d.]+)\s+([\d.]+)"/.exec(svg);
  const ratio = aspect ?? (box ? Number(box[1]) / Number(box[2]) : 1.6);
  const across = Math.round(TEXT_WIDTH * Math.min(1, Math.max(0.2, width)));
  return `${across} x ${Math.round(Math.min(230, across / (ratio > 0 ? ratio : 1.6)))}`;
}

/**
 * The report as a sheet. `folder` is the name of the folder beside the sheet its figures and logo go in, relative to it;
 * nothing absolute is written.
 */
export function reportIct(report: ReportDocument, folder: string): IctSheet {
  const safeFolder = folder.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\.\./g, '').trim() || 'memoria_imagenes';
  const lines: string[] = [], files: IctFile[] = [], expected: IctExpected[] = [], numbers = report.numbers ?? { decimal: '.', thousands: '' };
  const page = (key: string, value: string | undefined) => { if (value?.trim()) lines.push(`%page ${key} = "${quoted(value)}"`); };
  lines.push('%ict 1', '%set unit_profile = civil', '%set decimals = 3', ...styleLines(report.page));
  page('title', 'Memoria de cálculo estructural'); page('project', report.project);
  page('client', report.authorship.owner); page('author', [...(report.authorship.authors ?? []), ...(report.authorship.engineer ? [report.authorship.engineer] : [])].join(', ')); page('date', report.date);
  if (report.logo) { const path = `${safeFolder}/logo.${report.logo.format}`; files.push({ path, content: report.logo.bytes }); page('logo', path); }
  lines.push('%page cover = on', '');
  /** A text region: its lines after `> `, apart from the region before by a blank line. */
  const text = (...content: string[]) => { lines.push(...content.flatMap((item) => item.split(/\r?\n/)).map((item) => item ? `> ${item}` : '>'), ''); };
  text(...report.codes.map((code) => `- ${markdownText(code)}`));
  let figures = 0;
  const image = (svg: string, caption: string, size: string) => {
    const path = `${safeFolder}/figura-${++figures}.svg`;
    files.push({ path, content: svg });
    lines.push('image {', `    file: "${path}"`, `    size: ${size}`, `    caption: "${quoted(caption)}"`, '}', '');
  };
  const known = new Map<string, number>();
  const step = (reference: string, item: ProcedureStep) => {
    const live = item.live && liveLines(item.live, reference, known);
    text(`**${markdownText(item.label)}**`);
    if (!live) { text(`${markdownText(item.symbolic)}${item.numeric ? ` = ${markdownText(item.numeric)}` : ''} = **${markdownText(item.result)}**`); return; }
    lines.push(...live.data);
    expected.push({ line: lines.length + 1, name: live.name, value: item.live!.result.value, unit: item.live!.result.unit });
    lines.push(live.formula, '');
  };
  const blocks: Readonly<{ [K in Block['kind']]: (block: Extract<Block, { kind: K }>) => void }> = {
    // A chapter goes on after the one before, as a sheet does: no page left half empty between them.
    heading: (block) => { lines.push(`@[style="${STYLE[block.level]}"] > ${'#'.repeat(block.level)} ${markdownText(block.text)}`, ''); },
    paragraph: (block) => text(markdownText(block.text)),
    // A list of data, as the report draws it: a table of two columns, the names in bold.
    facts: (block) => { lines.push(...gridLines([], undefined, block.items.map(([name, value]) => ({ cells: [name, value] })), numbers, true)); },
    table: (block) => { text(`**${markdownText(block.caption)}**`); lines.push(...gridLines(block.headers, block.groups, block.rows, numbers)); },
    provision: (block) => text(`**${markdownText([block.code, block.clause].filter(Boolean).join(' '))} – ${markdownText(block.title)}**`, '',
      ...block.before.flatMap((item) => [markdownText(item), '']), ...(block.formula ? formulaLines(block.formula) : []), ...block.after.flatMap((item) => [markdownText(item), ''])),
    // What the sheet defined before stays defined: a datum of the same value is not written again.
    procedure: (block) => {
      text(`**${markdownText(block.reference)}**`);
      block.steps.forEach((item) => step(block.reference, item));
      // Each check as a conditional the sheet works out; where it cannot be one, as the report writes it.
      for (const check of block.checks ?? []) {
        const own = checkLines(check, known);
        if (own) lines.push(...own, ''); else text(`${markdownText(check.text)} → **${check.verdict}**`);
      }
    },
    figure: (block) => image(block.svg, block.caption, figureSize(block.svg, block.width, block.aspect)),
    gallery: (block) => { text(`**${markdownText(block.caption)}**`); block.items.forEach((item) => image(item.svg, item.label, figureSize(item.svg, 1 / Math.max(1, block.columns)))); },
    signature: (block) => text('', '\\_\\_\\_\\_\\_\\_\\_\\_\\_\\_\\_\\_\\_\\_\\_\\_\\_\\_\\_\\_', ...block.lines.flatMap((item) => [markdownText(item), ''])),
  };
  for (const block of report.body) (blocks[block.kind] as (own: Block) => void)(block);
  return { text: `${lines.join('\n').replace(/\n+$/, '')}\n`, files, expected };
}
