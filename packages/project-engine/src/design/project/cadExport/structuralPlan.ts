import { assignedMaterial } from '@app-alba/structural-core/materials/MaterialCatalog';
import { mergeScenes, movedScene, sceneExtent, type CadLayer, type CadScene, type CadSheet } from '../../../shared/cadScene.js';
import { modelValueIn } from '../../../shared/units.js';
import type { ProjectDocument } from '../ProjectDocument.js';
import { gridAxis, gridsOf, type StructuralGrid } from '../references/structuralGrids.js';
import { dimensionStyle, type CadExportSettings } from './cadExportSettings.js';
import { mainAxisAngle, readableAngle } from '@app-alba/analysis-core';
import { SceneDraft, type ModelPlanItem } from './planScenes.js';
import { fittingSheet, notesCorner, onPaper, paperPoint, PAPERS, sheetScene, type SheetRequest, type SheetSpec } from './sheet.js';

/**
 * The layers of a plan sheet, its own whatever the model's: each kind of element on one, with the colour it prints
 * with (7 black, 8 grey, 1 the axes), the weight of its lines in millimetres and the axes' linetype. Created when the
 * drawing lacks them; the model's colours, many of them light, never reach the paper.
 */
export const STRUCTURAL_PLAN_LAYERS = {
  names: { name: 'ALBA_E_NOMBRES', color: 7, lineweight: 0.18 },
  axes: { name: 'ALBA_EJES', color: 1, lineweight: 0.13, linetype: 'CENTER' }, dimensions: { name: 'ALBA_COTAS', color: 7, lineweight: 0.13 },
  notes: { name: 'ALBA_NOTAS', color: 7, lineweight: 0.18 },
} as const satisfies Readonly<Record<string, CadLayer>>;
/** The weight each kind of element prints with, in millimetres, on its own layer of the model: the walls heaviest. */
const ELEMENT_WEIGHT: Readonly<Record<ModelPlanItem['key'], number>> = { wallsX: 0.5, wallsY: 0.5, columns: 0.35, lintels: 0.25, sills: 0.18, slabs: 0.13 };
/** An element's layer of the model, with the weight its kind prints with. */
const elementLayer = (item: ModelPlanItem): CadLayer => ({ ...item.layer, lineweight: ELEMENT_WEIGHT[item.key] });
/** A plan's dimensions to the centimetre, as drawings give them. */
export const PLAN_DIMENSION_DECIMALS = 2;

/** Sizes on the paper, in millimetres: what reads the same at any scale. */
const MM = { bubble: 5, bubbleText: 4, dimensionText: 2.2, chain: 8, total: 8, title: 5, subtitle: 3, note: 2.5, noteSpacing: 5, label: 2.5 } as const;
/** Axes this close to vertical or horizontal are dimensioned along their family; others are drawn, not dimensioned. */
const SQUARE = 1e-3;

type Point = { x: number; y: number };
type Family = { grid: StructuralGrid; at: number }[];

/** The axes shown, as the plan's two families: those across X (their position, x) and those across Y (y). */
function families(grids: readonly StructuralGrid[]): { vertical: Family; horizontal: Family } {
  const shown = grids.filter((grid) => !grid.hidden), vertical: Family = [], horizontal: Family = [];
  for (const grid of shown) {
    const axis = gridAxis(grid);
    if (Math.abs(axis.x) <= SQUARE) vertical.push({ grid, at: (grid.start.x + grid.end.x) / 2 });
    else if (Math.abs(axis.y) <= SQUARE) horizontal.push({ grid, at: (grid.start.y + grid.end.y) / 2 });
  }
  return { vertical: vertical.sort((a, b) => a.at - b.at), horizontal: horizontal.sort((a, b) => a.at - b.at) };
}

/** The extent of the plan and its axes, in metres. */
function planExtent(items: readonly ModelPlanItem[], grids: readonly StructuralGrid[]) {
  const points: Point[] = [...items.flatMap((item) => item.points), ...grids.filter((grid) => !grid.hidden).flatMap((grid) => [grid.start, grid.end])];
  if (!points.length) return undefined;
  const xs = points.map((point) => point.x), ys = points.map((point) => point.y);
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}

/** Around the plan, in millimetres of paper: the bubbles and two rows of dimensions on each side, the title below. */
const ROOM = { side: 2 * MM.bubble + MM.chain + MM.total + 6, bottom: MM.title + MM.subtitle + 12 } as const;

/**
 * The axes of the plan, each with a bubble at both ends with its label, and the distances between them, chained and in
 * total, outside the bubbles: along the top and the bottom for the axes across X, at the left and right for those across Y.
 */
function axesScene(grids: readonly StructuralGrid[], scale: number, settings: CadExportSettings, decimals: number): CadScene {
  const draft = new SceneDraft(), axes = draft.on(STRUCTURAL_PLAN_LAYERS.axes), dims = draft.on(STRUCTURAL_PLAN_LAYERS.dimensions), k = (mm: number) => onPaper(mm, scale);
  const style = dimensionStyle(settings, k(MM.dimensionText), decimals), r = k(MM.bubble);
  for (const grid of grids.filter((item) => !item.hidden)) {
    const u = gridAxis(grid);
    draft.add({ kind: 'line', layer: axes, from: grid.start, to: grid.end });
    for (const [end, sign] of [[grid.start, -1], [grid.end, 1]] as const) {
      const center = { x: end.x + u.x * r * sign, y: end.y + u.y * r * sign };
      draft.add({ kind: 'circle', layer: axes, center, radius: r });
      draft.add({ kind: 'text', layer: axes, at: center, height: k(MM.bubbleText), text: grid.label, align: 'middle-center' });
    }
  }
  const { vertical, horizontal } = families(grids);
  const chain = (family: Family, along: 'x' | 'y') => {
    if (family.length < 2) return;
    // Beyond the bubbles at both ends of the family: its first row chained, the second the total.
    const ends = family.flatMap(({ grid }) => [grid.start, grid.end]).map((point) => along === 'x' ? point.y : point.x);
    for (const [edge, sign] of [[Math.max(...ends), 1], [Math.min(...ends), -1]] as const) {
      const row = (offset: number) => edge + sign * (2 * r + k(offset));
      const point = (at: number, offset: number): Point => along === 'x' ? { x: at, y: row(offset) } : { x: row(offset), y: at };
      const dimension = (a: number, b: number, offset: number) => draft.add({ kind: 'dimension', layer: dims, from: point(a, offset - MM.chain / 2), to: point(b, offset - MM.chain / 2), line: point((a + b) / 2, offset), style });
      family.slice(1).forEach(({ at }, n) => dimension(family[n]!.at, at, MM.chain));
      if (family.length > 2) dimension(family[0]!.at, family.at(-1)!.at, MM.chain + MM.total);
    }
  };
  chain(vertical, 'x');
  chain(horizontal, 'y');
  return draft.scene();
}

/**
 * The plan as built, each element on its layer of the model, with the weight of its kind; the columns filled; and the
 * names asked for written beside their element, along it, clear of it.
 */
function structuralContent(items: readonly ModelPlanItem[], settings: CadExportSettings, scale: number, labelOf: PlanLabel): CadScene {
  const draft = new SceneDraft(), height = onPaper(MM.label, scale), gap = onPaper(1.5, scale);
  for (const item of items) {
    const layer = draft.on(elementLayer(item));
    draft.add({ kind: 'polyline', layer, points: item.points.map(({ x, y }) => ({ x, y })), closed: item.closed });
    if (item.key === 'columns' && item.closed && item.points.length > 2) draft.add({ kind: 'hatch', layer, boundaries: [item.points], pattern: 'SOLID', scale: 1, angle: 0 });
  }
  for (const item of items.filter((item) => item.closed && item.points.length > 2)) {
    const label = labelOf(item);
    if (!label) continue;
    const place = besideElement(item.points, height / 2 + gap + label.clearance);
    draft.add({ kind: 'text', layer: draft.on(STRUCTURAL_PLAN_LAYERS.names), at: place.at, height, text: label.text, align: 'middle-center', rotation: place.rotation });
  }
  return draft.scene();
}

/**
 * Where an element's name goes: along its longer side, as one reads it, beside it by `clearance` past its face, on
 * the side above it (or to its left, for one that stands up the plan).
 */
export function besideElement(points: readonly Point[], clearance: number): { at: Point; rotation: number } {
  const angle = readableAngle(mainAxisAngle([...points])), u = { x: Math.cos(angle), y: Math.sin(angle) }, n = { x: -u.y, y: u.x };
  const center = { x: points.reduce((sum, p) => sum + p.x, 0) / points.length, y: points.reduce((sum, p) => sum + p.y, 0) / points.length };
  const offset = Math.max(...points.map((p) => (p.x - center.x) * n.x + (p.y - center.y) * n.y)) + clearance;
  return { at: { x: center.x + n.x * offset, y: center.y + n.y * offset }, rotation: angle * 180 / Math.PI };
}

/** The general notes of the structure, as the project has its materials: each line that has what it needs. */
export function generalNotes(document: ProjectDocument): string[] {
  const { materials } = document.settings, kg = (value: number) => Math.round(modelValueIn(value, 'stress', 'kgf/cm2'));
  const line = (make: () => string): string[] => { try { return [make()]; } catch { return []; } };
  return [
    ...line(() => `CONCRETO ARMADO: f'c = ${kg(assignedMaterial(materials, 'concrete').compressiveStrength)} kg/cm² en columnas, soleras, dinteles y losas.`),
    ...line(() => { const masonry = assignedMaterial(materials, 'walls'); return `ALBAÑILERÍA: unidad clase ${masonry.unit.unitClass}, f'm = ${kg(masonry.compressiveStrength)} kg/cm², v'm = ${kg(masonry.shearStrength)} kg/cm².`; }),
    ...line(() => `ACERO DE REFUERZO: fy = ${kg(assignedMaterial(materials, 'reinforcement').yieldStrength)} kg/cm².`),
  ];
}

/** What is written beside an element of a plan sheet, and how far past its face it must stay (a footing under it). */
export type PlanLabel = (item: ModelPlanItem) => { text: string; clearance: number } | undefined;
/** What a plan sheet writes in the band left of its title block: from its upper left corner, in millimetres of paper. */
export type PlanBand = (at: (x: number, y: number) => Point, k: (mm: number) => number, width: number) => CadScene;
/** How a plan sheet is made beyond its plan, axes and dimensions: names beside elements, what goes over the plan, its band, and its place in the drawing. */
export interface PlanSheetParts { labelOf: PlanLabel; overlay?: (scale: number) => CadScene; band: PlanBand; slot: number }

/** The plan's names, where the plan asks for them, beside their elements. */
export const planNames = (settings: CadExportSettings): PlanLabel => (item) =>
  item.name && settings.plan.labels[item.key === 'wallsX' || item.key === 'wallsY' ? 'walls' : item.key] ? { text: item.name, clearance: 0 } : undefined;

/** The general notes, a heading and its lines numbered, from the band's corner down. */
export function notesScene(at: (x: number, y: number) => Point, k: (mm: number) => number, lines: readonly string[], x = 0): CadScene {
  const draft = new SceneDraft(), notes = draft.on(STRUCTURAL_PLAN_LAYERS.notes);
  draft.add({ kind: 'text', layer: notes, at: at(x, -MM.noteSpacing), height: k(MM.subtitle), text: 'NOTAS GENERALES', align: 'left' });
  lines.forEach((note, n) => draft.add({ kind: 'text', layer: notes, at: at(x, -MM.noteSpacing * (n + 2)), height: k(MM.note), text: `${n + 1}. ${note}`, align: 'left' }));
  return draft.scene();
}

/**
 * A plan on its sheet: the plan with its axes and their dimensions, what `parts` lays over it and writes beside its
 * elements, its title and scale below it, and the band left of the title block as `parts` fills it; at the scale given
 * or the largest the paper takes it at. The sheet set to the left of the origin, apart from the other drawings, each
 * sheet of the plan (`slot`) below the one before. What does not fit, said.
 */
export function planSheet(document: ProjectDocument, items: readonly ModelPlanItem[], settings: CadExportSettings, request: SheetRequest, decimals: number, parts: PlanSheetParts): { scene: CadScene; sheet: Omit<CadSheet, 'pdf'> } | { missing: string } {
  const grids = request.axes === false ? [] : gridsOf(document.settings), extent = planExtent(items, grids);
  if (!extent) return { missing: 'El plano está vacío.' };
  const width = extent.maxX - extent.minX, height = extent.maxY - extent.minY;
  const size = (scale: number) => ({ width: width * 1000 / scale + 2 * ROOM.side, height: height * 1000 / scale + 2 * ROOM.side + ROOM.bottom });
  const chosen = fittingSheet(request.paper, request.scale, size);
  if (!chosen) return { missing: request.scale ? `El plano no cabe a 1/${request.scale} en ${request.paper === 'auto' ? 'ningún papel hasta A0' : request.paper}: elige una escala menor.` : `El plano no cabe en ${request.paper === 'auto' ? 'A0' : request.paper} ni a 1/250: elige un papel mayor.` };
  const { scale } = chosen, spec: SheetSpec = { ...request, paper: chosen.paper, scale };
  const k = (mm: number) => onPaper(mm, scale), center = { x: (extent.minX + extent.maxX) / 2, y: (extent.minY + extent.maxY) / 2 + k(ROOM.bottom) / 2 };
  const draft = new SceneDraft(), notes = draft.on(STRUCTURAL_PLAN_LAYERS.notes);
  // Its title and scale under the plan, outside its dimensions.
  const below = extent.minY - k(ROOM.side + 4);
  draft.add({ kind: 'text', layer: notes, at: { x: center.x, y: below - k(MM.title) }, height: k(MM.title), text: spec.title.toUpperCase(), align: 'middle-center' });
  draft.add({ kind: 'text', layer: notes, at: { x: center.x, y: below - k(MM.title + MM.subtitle + 4) }, height: k(MM.subtitle), text: `ESC. 1/${scale}`, align: 'middle-center' });
  // The band left of the title block, from its top.
  const corner = notesCorner(spec.paper), at = (x: number, y: number) => paperPoint(spec.paper, scale, center, corner.x + x, corner.y + y);
  const sheet = sheetScene(spec, scale, center);
  // The linetypes' patterns of acadiso.lin are in millimetres of paper: at 1:scale, a millimetre is scale/1000 m.
  const scene = { ...mergeScenes([structuralContent(items, settings, scale, parts.labelOf), ...(parts.overlay ? [parts.overlay(scale)] : []), axesScene(grids, scale, settings, decimals),
    draft.scene(), parts.band(at, k, corner.width), sheet.scene]), linetypeScale: onPaper(1, scale) };
  // Left of the origin, its right edge a sheet's tenth from it: the other drawings start at the origin and go right.
  const frameWidth = sheet.frame.maxX - sheet.frame.minX, frameHeight = sheet.frame.maxY - sheet.frame.minY;
  const dx = -sheet.frame.maxX - frameWidth * 0.1, dy = -parts.slot * frameHeight * 1.15, moved = movedScene(scene, dx, dy);
  const frame = { minX: sheet.frame.minX + dx, maxX: sheet.frame.maxX + dx, minY: sheet.frame.minY + dy, maxY: sheet.frame.maxY + dy };
  return sceneExtent(moved) ? { scene: moved, sheet: { name: spec.code, paper: PAPERS[spec.paper], frame, scale } } : { missing: 'El plano está vacío.' };
}

/** The structural plan (E-01): the plan with the names asked for, and the general notes in its band. */
export function structuralPlanSheet(document: ProjectDocument, items: readonly ModelPlanItem[], settings: CadExportSettings, spec: SheetRequest, decimals: number) {
  return planSheet(document, items, settings, spec, decimals, { labelOf: planNames(settings), band: (at, k) => notesScene(at, k, generalNotes(document)), slot: 0 });
}
