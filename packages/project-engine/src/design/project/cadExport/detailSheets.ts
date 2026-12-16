import { mergeScenes, movedScene, sceneExtent, type CadLayer, type CadScene, type CadSheet } from '../../../shared/cadScene.js';
import type { TitledScene } from './layout.js';
import { drawingArea, onPaper, PAPERS, sheetScene, type SheetRequest, type SheetSpec } from './sheet.js';
import { SceneDraft } from './planScenes.js';

/** The scales details are drawn at, 1:n, the largest first: as large as the largest detail fits. */
export const DETAIL_SCALES = [10, 20, 25, 50] as const;
/** Where the titles of the details of a sheet are written. */
export const DETAIL_TITLES: CadLayer = { name: 'ALBA_D_TITULOS', color: 7, lineweight: 0.25 };
/** Between details on a sheet, and from a title to its detail, in millimetres of paper. */
const GAP = 12, TITLE = 3.5, TITLE_GAP = 3;

/** The next sheet's code after one: its last number one more, as many digits: E-02, E-03; E-09, E-10. */
export function nextSheetCode(code: string): string {
  const match = /^(.*?)(\d+)$/.exec(code);
  if (!match) return `${code}-2`;
  const next = String(Number(match[2]) + 1);
  return `${match[1]}${next.padStart(match[2]!.length, '0')}`;
}

/** A detail's size on the paper at 1:scale, its title over it, in millimetres. */
function paperSize(item: TitledScene, scale: number): { width: number; height: number } | undefined {
  const extent = sceneExtent(item.scene);
  return extent && { width: (extent.maxX - extent.minX) * 1000 / scale, height: (extent.maxY - extent.minY) * 1000 / scale + (item.title ? TITLE + TITLE_GAP : 0) };
}

/**
 * Details on sheets, as many as they take: each drawn at true size by `build` for a scale (its texts sized for the
 * paper at it), at the largest of DETAIL_SCALES the largest of them fits the drawing area at (or the scale given), in
 * rows left to right with its title over it, a new sheet when one is full, each sheet with its code (the first the
 * spec's, then the next). The sheets in a column of their own in the drawing, `lane` columns left of the plans', below
 * `top` (metres of the model). What does not fit at any scale, said.
 */
export function detailSheets(build: (scale: number) => readonly TitledScene[], request: SheetRequest, place: { top: number; lane: number }):
  { sheets: { scene: CadScene; sheet: Omit<CadSheet, 'pdf'> }[] } | { missing: string } {
  // Details left to their paper take an A1: the most of them on a sheet.
  const spec: SheetSpec = { ...request, paper: request.paper === 'auto' ? 'A1' : request.paper };
  const area = drawingArea(spec.paper), fits = (scale: number, items: readonly TitledScene[]) => items.every((item) => {
    const size = paperSize(item, scale);
    return !size || (size.width <= area.width && size.height <= area.height);
  });
  const candidates = spec.scale ? [spec.scale] : DETAIL_SCALES;
  const scale = candidates.find((candidate) => fits(candidate, build(candidate)));
  if (!scale) return { missing: `Los detalles no caben en ${spec.paper}${spec.scale ? ` a 1/${spec.scale}` : ''}: elige un papel mayor.` };
  const items = build(scale).filter((item) => sceneExtent(item.scene));
  if (!items.length) return { missing: 'No hay detalles que dibujar.' };
  // Rows left to right, top down; a new page when the next row leaves the area.
  type Placed = { item: TitledScene; x: number; y: number };
  const pages: Placed[][] = [[]];
  let x = 0, y = 0, row = 0;
  for (const item of items) {
    const size = paperSize(item, scale)!;
    if (x > 0 && x + size.width > area.width) { x = 0; y += row + GAP; row = 0; }
    if (y > 0 && y + size.height > area.height) { pages.push([]); x = 0; y = 0; row = 0; }
    pages.at(-1)!.push({ item, x, y });
    x += size.width + GAP; row = Math.max(row, size.height);
  }
  const { widthMm, heightMm } = PAPERS[spec.paper], k = (mm: number) => onPaper(mm, scale), width = k(widthMm), height = k(heightMm);
  let code = spec.code;
  const sheets = pages.map((page, p) => {
    if (p) code = nextSheetCode(code);
    // The page's frame in the model: its column `lane` sheets left of the plans', each page below the one before.
    const frame = { maxX: -width * (0.1 + 1.2 * place.lane), maxY: place.top - p * height * 1.15 };
    const origin = { x: frame.maxX - width, y: frame.maxY - height }, paper = (px: number, py: number) => ({ x: origin.x + k(px), y: origin.y + k(py) });
    const center = paper(area.x + area.width / 2, area.y + area.height / 2);
    const titles = new SceneDraft(), layer = titles.on(DETAIL_TITLES);
    const placed = page.map(({ item, x: px, y: py }) => {
      const extent = sceneExtent(item.scene)!, top = area.y + area.height - py, left = area.x + px;
      if (item.title) titles.add({ kind: 'text', layer, at: paper(left, top - TITLE), height: k(TITLE), text: item.title.toUpperCase(), align: 'left' });
      const below = top - (item.title ? TITLE + TITLE_GAP : 0), at = paper(left, below);
      return movedScene(item.scene, at.x - extent.minX, at.y - extent.maxY);
    });
    const sheet = sheetScene({ ...spec, code }, scale, center);
    return { scene: { ...mergeScenes([...placed, titles.scene(), sheet.scene]), linetypeScale: onPaper(1, scale) },
      sheet: { name: code, paper: PAPERS[spec.paper], frame: sheet.frame, scale } };
  });
  return { sheets };
}
