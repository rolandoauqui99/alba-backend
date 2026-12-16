import { NumberFormatter } from '@app-alba/engineering-units';
import { accentColor, DEFAULT_REPORT_PAGE, heading, signature, svgFontFamily, type Block, type ReportDocument, type ReportLogo, type ReportPage } from '@app-alba/calculation-report';
import { createDisplayUnits } from '../../features/units/displayUnits.js';
import { upToDateJobRecords } from '../../project/jobs.js';
import type { ProjectDocument, ProjectSettings } from '../../project/ProjectDocument.js';
import { createFormatter } from '../format.js';
import { appliedCodes, chapterSettings, REPORT_CHAPTERS, type ReportChapterId, type ReportContext } from './chapters.js';

/** The chapters the project can report now: those whose step has current results. */
export const availableChapters = (document: ProjectDocument) => { const jobs = upToDateJobRecords(document); return REPORT_CHAPTERS.filter((chapter) => chapter.available({ jobs, settings: document.settings })); };

/** The page the engineer set, each setting not given as it starts. */
export function reportPage(settings: ProjectSettings): ReportPage {
  const own = settings.calculationReport?.page ?? {}, base = DEFAULT_REPORT_PAGE;
  return {
    ...base, ...own,
    margins: { ...base.margins, ...own.margins },
    fonts: { body: { ...base.fonts.body, ...own.fonts?.body }, headings: { ...base.fonts.headings, ...own.fonts?.headings }, sections: { ...base.fonts.sections, ...own.fonts?.sections },
      tables: { ...base.fonts.tables, ...own.fonts?.tables } },
    header: { ...base.header, ...own.header },
    footer: { ...base.footer, ...own.footer },
  };
}

/** The logo kept with the project, its bytes back from the text it is kept as. */
function reportLogo(settings: ProjectSettings): ReportLogo | undefined {
  const logo = settings.calculationReport?.logo;
  if (!logo) return undefined;
  const binary = atob(logo.data);
  return { bytes: Uint8Array.from(binary, (char) => char.charCodeAt(0)), format: logo.format };
}

/**
 * The calculation report as data: the chapters chosen that have current results, in the order of the workflow, each
 * from the results of its step in the units and with the decimals of the project, on the page the engineer set;
 * signed at the end by the engineer responsible for the project.
 */
export function calculationReport(document: ProjectDocument, chapters: readonly ReportChapterId[], date: string): ReportDocument {
  const { settings } = document, units = createDisplayUnits(settings.units), numbers = new NumberFormatter(settings.numberFormat), page = reportPage(settings);
  const context: ReportContext = { settings, jobs: upToDateJobRecords(document), format: createFormatter(units, numbers), numbers, units,
    theme: { accent: accentColor(page.accent), font: svgFontFamily(page.fonts.body.family) } };
  const body = availableChapters(document).filter((chapter) => chapters.includes(chapter.id))
    .flatMap((chapter) => [heading(1, chapter.title), ...chapter.body(context, chapterSettings(chapter, settings.calculationReport?.options?.[chapter.id])).filter((block): block is Block => !!block)]);
  if (!body.length) throw new Error('Ninguno de los capítulos elegidos tiene resultados vigentes.');
  const { owner, location, engineer } = settings.projectInfo ?? {};
  const authors = (settings.calculationReport?.authors ?? []).map((author) => author.trim()).filter(Boolean);
  const logo = reportLogo(settings);
  return {
    numbers: { decimal: numbers.settings.decimalSeparator, thousands: numbers.settings.thousandsSeparator },
    project: settings.id, date, page,
    codes: appliedCodes(context).map(([code, title]) => `${code} ${title}`),
    authorship: { ...(owner ? { owner } : {}), ...(location ? { location } : {}), ...(engineer ? { engineer } : {}), ...(authors.length ? { authors } : {}) },
    ...(logo ? { logo } : {}),
    body: [...body, ...(engineer ? [signature([engineer])] : [])],
  };
}
