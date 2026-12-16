import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { NodeCompiler, type NodeTypstDocument } from '@myriaddreamin/typst-ts-node-compiler';
import { reportFiles, reportIct, type ReportDocument } from '@app-alba/calculation-report';
import { REPORT_TEMPLATE_PATH } from '@app-alba/calculation-report/node';
import { svgPages } from './svgPages.js';

/** Where the template is: the root its data and figures are read from, in memory. */
const ROOT = dirname(REPORT_TEMPLATE_PATH);
let compiler: NodeCompiler | undefined;

/**
 * The static template compiled in process with the report's data and figures beside it, given in memory: nothing of
 * the report is code, and nothing is written. What is made of it, the PDF or the preview, is asked before its cache
 * is let go.
 */
function compiled<T>(document: ReportDocument, output: (compiler: NodeCompiler, compiledDocument: NodeTypstDocument) => T): T {
  compiler ??= NodeCompiler.create({ workspace: ROOT });
  compiler.resetShadow();
  for (const file of reportFiles(document)) compiler.mapShadow(join(ROOT, file.path), Buffer.from(file.content));
  const result = compiler.compile({ mainFilePath: REPORT_TEMPLATE_PATH });
  const diagnostics = result.takeDiagnostics();
  if (!result.result) {
    const messages = (diagnostics?.shortDiagnostics ?? []).map((item: { message?: string }) => item.message ?? String(item));
    throw new Error(`No se pudo componer la memoria: ${messages.join('; ') || diagnostics?.compilationStatus || 'sin diagnóstico'}`);
  }
  try { return output(compiler, result.result); } finally { compiler.evictCache(10); }
}

export const compileReport = (document: ReportDocument): Uint8Array => compiled(document, (own, compiledDocument) => own.pdf(compiledDocument));

/** The height of each paper, in pt. */
const PAPER: Readonly<Record<ReportDocument['page']['paper'], { width: number; height: number }>> = { a4: { width: 210 / 25.4 * 72, height: 297 / 25.4 * 72 }, 'us-letter': { width: 8.5 * 72, height: 11 * 72 } };
/** The pages of the report as they would print, each an SVG of its own: what the preview shows. */
export const previewReport = (document: ReportDocument): string[] => compiled(document, (own, compiledDocument) => svgPages(own.plainSvg(compiledDocument), PAPER[document.page.paper]));

/**
 * The PDF where the engineer placed it; when asked for, beside it, in a folder of the same name, what it was composed
 * from: the template, its data and its figures, to edit it and compose it again.
 */
export async function writeCalculationReport(pdfPath: string, document: ReportDocument, withSource: boolean): Promise<{ pdf: string; source?: string }> {
  const pdf = compileReport(document);
  if (!withSource) { await writeFile(pdfPath, pdf); return { pdf: pdfPath }; }
  const folder = `${pdfPath.replace(/\.pdf$/i, '')} (fuente)`;
  await mkdir(join(folder, 'figures'), { recursive: true });
  await copyFile(REPORT_TEMPLATE_PATH, join(folder, 'report.typ'));
  for (const file of reportFiles(document)) await writeFile(join(folder, file.path), file.content);
  await writeFile(pdfPath, pdf);
  return { pdf: pdfPath, source: folder };
}

/**
 * The report as a CivilMath sheet where the engineer placed it, and its figures and logo in `<sheet>_imagenes` beside
 * it, the folder CivilMath keeps a sheet's images in: the sheet refers to them by that relative path, nothing absolute.
 */
export async function writeCalculationIct(sheetPath: string, document: ReportDocument): Promise<{ sheet: string; images?: string }> {
  const folder = `${basename(sheetPath).replace(/\.ict$/i, '')}_imagenes`, sheet = reportIct(document, folder);
  for (const file of sheet.files) {
    const target = join(dirname(sheetPath), ...file.path.split('/'));
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, file.content);
  }
  await writeFile(sheetPath, sheet.text, 'utf8');
  return { sheet: sheetPath, ...(sheet.files.length ? { images: join(dirname(sheetPath), folder) } : {}) };
}
