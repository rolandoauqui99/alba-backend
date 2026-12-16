import type { CadLayer, CadScene, CadTextStyle } from '../../../shared/cadScene.js';
import { SceneDraft } from './planScenes.js';

/** ISO papers, landscape, in millimetres. */
export const PAPERS = { A0: { widthMm: 1189, heightMm: 841 }, A1: { widthMm: 841, heightMm: 594 }, A2: { widthMm: 594, heightMm: 420 }, A3: { widthMm: 420, heightMm: 297 } } as const;
export type PaperSize = keyof typeof PAPERS;
/** A paper, or 'auto': the smallest that takes the drawing. */
export type PaperChoice = PaperSize | 'auto';
/** The papers from the smallest up. */
export const PAPER_ORDER: readonly PaperSize[] = ['A3', 'A2', 'A1', 'A0'];
/** The scales a plan sheet is drawn at, 1:n. */
export const SHEET_SCALES = [20, 25, 50, 75, 100, 125, 150, 200, 250] as const;

/** What the title block says of the project, the same on every sheet. */
export interface SheetInfo { project: string; owner: string; location: string; designer: string; license: string; date: string; revision: string }
export const EMPTY_SHEET_INFO: SheetInfo = { project: '', owner: '', location: '', designer: '', license: '', date: '', revision: '' };
/** A sheet: its code and title, its paper, its scale (absent, the largest the drawing fits at) and the title block's data. */
export interface SheetSpec { code: string; title: string; paper: PaperSize; scale?: number; info: SheetInfo }
/** A sheet as asked for: its paper may be left to the drawing. */
export type SheetRequest = Omit<SheetSpec, 'paper'> & { paper: PaperChoice; /** A plan's axes; unset, drawn. */ axes?: boolean };

/**
 * The scale and paper a drawing goes on: at the scale asked, or the largest of the plans' (from 1:50) it fits at; on
 * the paper asked, or the smallest it fits on at that scale; the largest scale first, the smallest paper next. None
 * where it fits on none.
 */
export function fittingSheet(paper: PaperChoice, scale: number | undefined, size: (scale: number) => { width: number; height: number }): { paper: PaperSize; scale: number } | undefined {
  const papers = paper === 'auto' ? PAPER_ORDER : [paper], scales = scale ? [scale] : SHEET_SCALES.filter((value) => value >= PLAN_SCALE);
  for (const candidate of scales) for (const sheet of papers) {
    const area = drawingArea(sheet), needed = size(candidate);
    if (needed.width <= area.width && needed.height <= area.height) return { paper: sheet, scale: candidate };
  }
  return undefined;
}

export const SHEET_LAYERS = { frame: { name: 'ALBA_LAMINA', color: 7, lineweight: 0.5 }, titleBlock: { name: 'ALBA_ROTULO', color: 7, lineweight: 0.25 } } as const satisfies Readonly<Record<string, CadLayer>>;
/** The simplex font AutoCAD brings, which every drawing has: its texts read the same on every computer. */
export const SHEET_TEXT_STYLE: CadTextStyle = { name: 'ALBA_ROMANS', font: 'romans.shx' };

/** Margins of the frame, in millimetres: the left one to bind the sheets by. */
const MARGIN = { left: 25, right: 10, top: 10, bottom: 10 } as const;
/** The title block, in millimetres, at the lower right corner of the frame; what is drawn stays above it. */
export const TITLE_BLOCK = { widthMm: 180, heightMm: 60 } as const;
const GAP_MM = 5;

/** Millimetres of the paper as metres of the drawing, at 1:scale. */
export const onPaper = (mm: number, scale: number) => mm * scale / 1000;

/** Where a sheet's drawing goes, in millimetres from the lower left corner of its paper: inside the frame, above the title block. */
export function drawingArea(paper: PaperSize): { x: number; y: number; width: number; height: number } {
  const { widthMm, heightMm } = PAPERS[paper], y = MARGIN.bottom + TITLE_BLOCK.heightMm + GAP_MM;
  return { x: MARGIN.left + GAP_MM, y, width: widthMm - MARGIN.left - MARGIN.right - 2 * GAP_MM, height: heightMm - MARGIN.top - y - GAP_MM };
}

/** The largest scale a plan is drawn at by itself: 1:20 and 1:25 are those of details, chosen by hand. */
export const PLAN_SCALE = 50;

/**
 * The frame and title block of a sheet, drawn in the model at 1:scale so that a viewport at that scale over the frame
 * prints the sheet; the drawing area centred on `center`. Its frame, in metres of the model, to plot it by.
 */
export function sheetScene(spec: SheetSpec, scale: number, center: { x: number; y: number }): { scene: CadScene; frame: { minX: number; minY: number; maxX: number; maxY: number } } {
  const { widthMm, heightMm } = PAPERS[spec.paper], area = drawingArea(spec.paper), k = (mm: number) => onPaper(mm, scale);
  // The paper's lower left corner, so that the middle of the drawing area falls on the centre of the drawing.
  const x0 = center.x - k(area.x + area.width / 2), y0 = center.y - k(area.y + area.height / 2);
  const p = (x: number, y: number) => ({ x: x0 + k(x), y: y0 + k(y) });
  const draft = new SceneDraft(), frame = draft.on(SHEET_LAYERS.frame), block = draft.on(SHEET_LAYERS.titleBlock);
  const box = (layer: string, x: number, y: number, w: number, h: number) => draft.add({ kind: 'polyline', layer, points: [p(x, y), p(x + w, y), p(x + w, y + h), p(x, y + h)], closed: true });
  box(frame, 0, 0, widthMm, heightMm);
  box(frame, MARGIN.left, MARGIN.bottom, widthMm - MARGIN.left - MARGIN.right, heightMm - MARGIN.top - MARGIN.bottom);
  // The title block: a column for the project, one at its right for the speciality and the sheet's code.
  const bx = widthMm - MARGIN.right - TITLE_BLOCK.widthMm, by = MARGIN.bottom, right = 40, left = TITLE_BLOCK.widthMm - right;
  box(block, bx, by, TITLE_BLOCK.widthMm, TITLE_BLOCK.heightMm);
  const line = (x1: number, y1: number, x2: number, y2: number) => draft.add({ kind: 'line', layer: block, from: p(x1, y1), to: p(x2, y2) });
  const text = (x: number, y: number, height: number, value: string, align: 'left' | 'middle-center' = 'left') => { if (value.trim()) draft.add({ kind: 'text', layer: block, at: p(x, y), height: k(height), text: value, align }); };
  line(bx + left, by, bx + left, by + TITLE_BLOCK.heightMm);
  // Rows of the left column, from the top: project, owner, location, sheet title, scale and date, designer.
  const rows: [number, string, string][] = [[12, 'PROYECTO', spec.info.project], [8, 'PROPIETARIO', spec.info.owner], [8, 'UBICACIÓN', spec.info.location], [12, 'PLANO', spec.title.toUpperCase()]];
  let top = by + TITLE_BLOCK.heightMm;
  for (const [height, label, value] of rows) {
    text(bx + 2, top - 3.5, 2, `${label}:`);
    text(bx + 26, top - (height + 3) / 2, height >= 12 ? 3.5 : 2.5, value);
    top -= height; line(bx, top, bx + left, top);
  }
  const half = left / 2;
  line(bx + half, by, bx + half, top);
  line(bx, by + 10, bx + left, by + 10);
  text(bx + 2, top - 3.5, 2, 'ESCALA:'); text(bx + 20, top - 7, 3, `1/${scale}`);
  text(bx + half + 2, top - 3.5, 2, 'FECHA:'); text(bx + half + 16, top - 7, 2.5, spec.info.date);
  text(bx + 2, by + 6.5, 2, 'PROYECTISTA:'); text(bx + 2, by + 2.5, 2.5, `${spec.info.designer}${spec.info.license ? ` - CIP ${spec.info.license}` : ''}`);
  text(bx + half + 2, by + 6.5, 2, 'REVISIÓN:'); text(bx + half + 2, by + 2.5, 2.5, spec.info.revision);
  // The right column: the speciality, and the sheet's code large under it.
  const rx = bx + left;
  line(rx, by + 32, rx + right, by + 32);
  text(rx + 2, by + TITLE_BLOCK.heightMm - 3.5, 2, 'ESPECIALIDAD:'); text(rx + right / 2, by + 44, 3.5, 'ESTRUCTURAS', 'middle-center');
  text(rx + 2, by + 28.5, 2, 'LÁMINA:'); text(rx + right / 2, by + 14, 8, spec.code, 'middle-center');
  return { scene: { ...draft.scene(), textStyle: SHEET_TEXT_STYLE }, frame: { minX: x0, minY: y0, maxX: x0 + k(widthMm), maxY: y0 + k(heightMm) } };
}

/** Where, on the sheet, what is drawn beside the drawing goes: the band left of the title block, its upper left corner. */
export function notesCorner(paper: PaperSize): { x: number; y: number; width: number } {
  return { x: MARGIN.left + GAP_MM, y: MARGIN.bottom + TITLE_BLOCK.heightMm, width: PAPERS[paper].widthMm - MARGIN.left - MARGIN.right - TITLE_BLOCK.widthMm - 2 * GAP_MM };
}
/** A point of the paper, in millimetres from its lower left corner, in the model, for a sheet whose drawing area is centred on `center`. */
export function paperPoint(paper: PaperSize, scale: number, center: { x: number; y: number }, x: number, y: number): { x: number; y: number } {
  const area = drawingArea(paper);
  return { x: center.x + onPaper(x - area.x - area.width / 2, scale), y: center.y + onPaper(y - area.y - area.height / 2, scale) };
}
