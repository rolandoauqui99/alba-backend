import type { ProgressReport } from '../shared/contracts.js';
import { units } from '@app-alba/engineering-units';
import type { CadPlot, PlotMedia } from '@app-alba/autocad-client';
import type { CadExportRequest, CadSheet } from '../shared/cadScene.js';

/** What plotting asks of AutoCAD: its devices and papers, and a window of the model printed to PDF. */
export type SheetPlot = Pick<CadPlot, 'getDevices' | 'getMedia' | 'getStyles' | 'exportModelPdf'>;
/** A structural plan prints in black, whatever the colours of its layers. */
export const PLAN_PLOT_STYLE = 'monochrome.ctb';

/** The PDF printer AutoCAD brings, else any other PDF configuration it has. */
export const pdfDevice = (devices: readonly string[]): string | undefined =>
  devices.find((name) => /^dwg to pdf\.pc3$/i.test(name)) ?? devices.find((name) => /pdf.*\.pc3$/i.test(name));

/** The paper of a sheet among a device's: the same size either way round, to the millimetre; full bleed first, whose margins are none. */
export function sheetMedia(media: readonly PlotMedia[], paper: CadSheet['paper']): PlotMedia | undefined {
  const fits = media.filter((item) => Math.abs(Math.max(item.widthMm, item.heightMm) - Math.max(paper.widthMm, paper.heightMm)) < 1
    && Math.abs(Math.min(item.widthMm, item.heightMm) - Math.min(paper.widthMm, paper.heightMm)) < 1);
  return fits.find((item) => /full.?bleed/i.test(`${item.canonicalName} ${item.displayName}`)) ?? fits[0];
}

/**
 * Each sheet that asks for a PDF printed to it: the window of its frame, drawn in the model at its scale, plotted at
 * 1:scale on its paper by AutoCAD's PDF printer. No layout is made: turning on a layout's viewport from outside a
 * command of AutoCAD stops it. The PDFs written.
 */
export async function plotSheets(plot: SheetPlot, { sheets = [], drawingUnit }: CadExportRequest, progress: (progress: ProgressReport) => void = () => {}): Promise<string[]> {
  const printed = sheets.filter((sheet) => sheet.pdf);
  if (!printed.length) return [];
  if (drawingUnit !== 'm' && drawingUnit !== 'cm' && drawingUnit !== 'mm') throw new Error('Las láminas se plotean en dibujos en m, cm o mm.');
  const step = async <T>(what: string, work: () => Promise<T>): Promise<T> => { try { return await work(); } catch (error) { throw new Error(`${what}: ${error instanceof Error ? error.message : String(error)}`); } };
  const device = pdfDevice(await step('Plotters de AutoCAD', () => plot.getDevices()));
  if (!device) throw new Error('AutoCAD no tiene un plotter PDF (DWG To PDF.pc3).');
  const styles = await step('Estilos de ploteo', () => plot.getStyles()), plotStyle = styles.find((name) => name.toLowerCase() === PLAN_PLOT_STYLE);
  const media = await step(`Papeles de ${device}`, () => plot.getMedia(device)), scale = units.convert(1, 'm', drawingUnit), written: string[] = [];
  for (const sheet of printed) {
    const paper = sheetMedia(media, sheet.paper);
    if (!paper) throw new Error(`${device} no tiene papel de ${sheet.paper.widthMm} x ${sheet.paper.heightMm} mm.`);
    const { frame } = sheet;
    progress({ message: `AutoCAD: ploteando ${sheet.name} a 1/${sheet.scale}`, stage: 'plot', done: written.length, total: printed.length });
    written.push((await step(`PDF de ${sheet.name}`, () => plot.exportModelPdf({ filePath: sheet.pdf!, overwrite: true, paper: { device, media: paper.canonicalName, ...(plotStyle ? { plotStyle } : {}) },
      window: { unit: drawingUnit, bounds: { minX: frame.minX * scale, minY: frame.minY * scale, maxX: frame.maxX * scale, maxY: frame.maxY * scale } },
      scale: { denominator: sheet.scale } }))).filePath);
    progress({ message: `AutoCAD: ${sheet.name} en ${sheet.pdf}`, stage: 'plot', done: written.length, total: printed.length });
  }
  return written;
}
