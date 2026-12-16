/**
 * The report as the static template reads it: one JSON of data at /data.json, and each figure and the logo as a file
 * beside it. Nothing of it is code: the template is the only markup.
 */
import type { Block, ReportDocument } from './model.js';
import { accentColor, accentTints, bandTokens } from './page.js';

/** A file of the report, its path from the root the template is compiled at. */
export interface ReportFile { path: string; content: string | Uint8Array }

/** The data and the files the template is compiled with: data.json first. */
export function reportFiles(document: ReportDocument): readonly ReportFile[] {
  const { project, date, codes, authorship, page, logo, body } = document;
  const figures: ReportFile[] = [];
  // Tables and figures numbered by their chapter: each told the number of the chapter it is in.
  let chapter = 0;
  const file = (svg: string) => { const path = `/figures/${figures.length + 1}.svg`; figures.push({ path, content: svg }); return path; };
  const blocks = body.map((block) => {
    if (block.kind === 'heading' && block.level === 1) chapter += 1;
    if (block.kind === 'table') return { ...block, chapter };
    if (block.kind === 'gallery') return { ...block, chapter, items: block.items.map(({ svg, label }) => ({ file: file(svg), label })) };
    if (block.kind !== 'figure') return block;
    const { svg, ...rest } = block;
    return { ...rest, file: file(svg), chapter };
  });
  const logoPath = logo ? `/logo.${logo.format}` : null;
  const data = {
    project, date, codes, authorship,
    cover: [authorship.owner ? `Propietario: ${authorship.owner}` : '', authorship.location ?? ''].filter(Boolean),
    author: [...(authorship.authors ?? []), ...(authorship.engineer ? [`Elaborado por: ${authorship.engineer}`] : [])],
    page: { ...page, accent: accentColor(page.accent), tableColor: accentColor(page.tableColor ?? page.accent), header: bandTokens(page.header), footer: bandTokens(page.footer) },
    tints: accentTints(page.tableColor ?? page.accent),
    logo: logoPath,
    body: blocks,
  };
  return [{ path: '/data.json', content: JSON.stringify(data) }, ...figures, ...(logo && logoPath ? [{ path: logoPath, content: logo.bytes }] : [])];
}
