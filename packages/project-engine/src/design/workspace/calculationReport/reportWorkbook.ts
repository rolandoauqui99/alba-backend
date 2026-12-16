import type { Block, ReportDocument, TableRow } from '@app-alba/calculation-report';
import type { Workbook, WorkbookCell } from '../../../shared/contracts.js';

type Sheet = Workbook['sheets'][number];
type Section = NonNullable<Sheet['sections']>[number];
type Cell = WorkbookCell;

/** What the report explains rather than gives: the codes it applies, how it was worked, the steps it follows. */
const EXPLAINED = new Set(['Normas aplicadas', 'Análisis y programas', 'Secuencia de cálculo', 'Reglamentos aplicados']);
/** A code cited, «E.070 Tabla 11 y 27.3», as the titles of the report carry it. */
const CODE = /[EA]\.\d{3}/;

/** A title without the codes it cites: «Densidad de muros - E.070 19.2.b» is «Densidad de muros». */
export function plainTitle(text: string): string {
  return text.replace(/\s*\([^()]*\)/g, (part) => CODE.test(part) ? '' : part).replace(/\s+-\s+[EA]\.\d{3}.*$/, '').trim();
}

/**
 * The report as a workbook, its results only: a sheet per chapter, each table and each procedure of it a block under
 * its title without the codes cited, in the order the report has them, and the engineer who signs it under the last row
 * of every sheet. What the report explains goes out: the codes applied, how it was worked, the sequences of steps, its
 * paragraphs and provisions; a procedure keeps its steps and results, and its checks with their verdicts. The
 * cells that are a number alone go as numbers, with the decimals the report shows, unrounded and with the formula they
 * come from where the table carries them; the rest, as the report writes it.
 */
export function reportWorkbook(report: ReportDocument): Sheet[] {
  const decimal = report.numbers?.decimal ?? '.', thousands = report.numbers?.thousands ?? '';
  const signature = report.body.flatMap((block) => block.kind === 'signature' ? block.lines : []);
  const sheets: { name: string; sections: Section[] }[] = [];
  let sheet: { name: string; sections: Section[] } | undefined, heading = report.project, explained = false;
  const add = (section: Section) => {
    if (!sheet) sheets.push(sheet = { name: 'Datos', sections: [] });
    sheet.sections.push(section);
  };
  const number = (text: string): { value: number; decimals: number } | undefined => {
    const plain = (thousands ? text.split(thousands).join('') : text).trim();
    const match = new RegExp(`^-?\\d+(?:\\${decimal}(\\d+))?$`).exec(plain);
    return match ? { value: Number(plain.replace(decimal, '.')), decimals: match[1]?.length ?? 0 } : undefined;
  };
  const table = (block: Extract<Block, { kind: 'table' }>): Section => {
    // The rows of the table below its data, and each datum as the row it is in.
    const above = block.data?.length ?? 0, at = new Map((block.data ?? []).map((datum, n) => [datum.name, n]));
    const shift = (formula: string) => formula.replace(/\{r:(\d+)\}/g, (_, k: string) => `{r:${Number(k) + above}}`).replace(/\{d:([^}]+)\}/g, (_, name: string) => `{r:${at.get(name)}}`)
      .replace(/\{D:([^}]+)\}/g, (_, name: string) => `{rc:${at.get(name)},1}`);
    const cellDecimals: (number | null)[][] = [];
    const rows = block.rows.map((row: TableRow, index): Cell[] => {
      const own: (number | null)[] = [];
      cellDecimals.push(own);
      return 'title' in row ? [row.title] : row.cells.map((cell, column) => {
        // Unrounded and with its formula where the table carries them; shown as the report rounds it.
        const found = number(cell), exact = block.exact?.[index]?.[column];
        own[column] = found ? found.decimals : null;
        return exact ? { value: exact.value, ...(exact.formula ? { formula: shift(exact.formula) } : {}) } : found ? found.value : cell;
      });
    });
    // The data its formulas read, f′c and fy, in rows of their own over the table.
    const data = (block.data ?? []).map((datum): Cell[] => [datum.label, ...datum.values.slice(1)]);
    rows.unshift(...data);
    cellDecimals.unshift(...data.map(() => []));
    // The headers over several columns, «M1X» over «Extremas», joined to each: «M1X - Extremas».
    const over = (block.groups ?? []).flatMap((group) => Array.from({ length: group.span }, () => group.title));
    const headers = block.headers.map((header, column) => over[column] ? `${over[column]} - ${header}` : header);
    return { title: plainTitle(block.caption || heading), headers, rows, cellDecimals, ...(above ? { dataRows: above } : {}) };
  };
  for (const block of report.body) {
    if (block.kind === 'heading') {
      if (block.level === 1) sheets.push(sheet = { name: block.text, sections: [] });
      heading = block.text; explained = EXPLAINED.has(block.text);
    } else if (explained) continue;
    // A sequence of steps (N°, formula, what it is) explains the tables that follow it.
    else if (block.kind === 'table') { if (block.headers[0] !== 'N°') add(table(block)); }
    else if (block.kind === 'facts') add({ title: plainTitle(heading), headers: ['Dato', 'Valor'], rows: block.items.map(([name, value]) => [name, value]) });
    else if (block.kind === 'procedure') {
      // «E.070 …: desarrollo del elemento que gobierna, muro M1X del nivel N1» is «… - muro M1X del nivel N1».
      const which = block.reference.split(/que gobierna,\s*/)[1] ?? '';
      add({ title: which ? `${plainTitle(heading)} - ${which}` : plainTitle(heading), headers: ['Paso', 'Resultado'],
        rows: [...block.steps.map((step) => [step.label, step.result]), ...(block.checks ?? []).map((check) => [check.text, check.verdict])] });
    }
  }
  return sheets.filter((item) => item.sections.length).map((item) => ({ name: item.name, headers: [], rows: [], sections: item.sections, ...(signature.length ? { signature } : {}) }));
}
