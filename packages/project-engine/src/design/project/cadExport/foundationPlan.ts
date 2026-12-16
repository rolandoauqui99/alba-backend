import { mainAxisAngle, PolygonOps } from '@app-alba/analysis-core';
import type { CadLayer, CadScene, CadSheet } from '../../../shared/cadScene.js';
import { designIn, fromDesign } from '../designUnits.js';
import { sameTag } from '../geometry.js';
import type { ConfinementElementRecord, ProjectDocument } from '../ProjectDocument.js';
import type { CadExportSettings } from './cadExportSettings.js';
import { foundationTypes, type FoundationType } from './foundationScenes.js';
import { SceneDraft, type ModelPlanItem } from './planScenes.js';
import type { SheetRequest } from './sheet.js';
import { generalNotes, notesScene, planSheet } from './structuralPlan.js';

type Point = { x: number; y: number };

/** The footings of a foundation plan: under the cut, so in hidden line. */
export const FOUNDATION_PLAN_LAYERS = {
  footings: { name: 'ALBA_C_CIMIENTOS', color: 7, lineweight: 0.25, linetype: 'HIDDEN' }, table: { name: 'ALBA_C_CUADRO', color: 7, lineweight: 0.18 },
} as const satisfies Readonly<Record<string, CadLayer>>;

const isWall = (item: ModelPlanItem) => item.key === 'wallsX' || item.key === 'wallsY';
const mm = (value: number) => Math.round(designIn(value, 'mm'));

/** A wall's frame: its axis (along its longer side), across it, its middle and its extents along and across. */
function wallFrame(points: readonly Point[]) {
  const angle = mainAxisAngle([...points]), u = { x: Math.cos(angle), y: Math.sin(angle) }, n = { x: -u.y, y: u.x };
  const along = points.map((p) => p.x * u.x + p.y * u.y), across = points.map((p) => p.x * n.x + p.y * n.y);
  return { u, n, along: [Math.min(...along), Math.max(...along)] as const, across: [Math.min(...across), Math.max(...across)] as const };
}

/**
 * The footing under a wall: as wide as its type, centred on the wall, along all of it and past its ends by as much as
 * it is wider than the wall, so that at a corner the footings of the two walls meet.
 */
export function footingOutline(points: readonly Point[], width: number): Point[] {
  const { u, n, along, across } = wallFrame(points), thickness = across[1] - across[0], middle = (across[0] + across[1]) / 2, past = Math.max(0, (width - thickness) / 2);
  const corner = (a: number, c: number) => ({ x: u.x * a + n.x * c, y: u.y * a + n.y * c });
  return [corner(along[0] - past, middle - width / 2), corner(along[1] + past, middle - width / 2), corner(along[1] + past, middle + width / 2), corner(along[0] - past, middle + width / 2)];
}

/** The type of each wall's foundation, by the wall's name. */
const typeOfWall = (types: readonly FoundationType[]) => (name: string) => types.find((type) => type.walls.some((wall) => sameTag(wall, name)));

/** The footings under the walls that have a type, one outline where they meet, holes and all. */
function footingsScene(items: readonly ModelPlanItem[], types: readonly FoundationType[]): CadScene {
  const typeOf = typeOfWall(types), rings = items.filter(isWall).flatMap((item) => {
    const type = typeOf(item.name);
    return type && item.points.length > 2 ? [footingOutline(item.points, fromDesign(type.detail.footing.width, 'length'))] : [];
  });
  const draft = new SceneDraft(), layer = draft.on(FOUNDATION_PLAN_LAYERS.footings);
  for (const region of rings.length ? PolygonOps.unionRegions(rings) : []) for (const ring of [region.outer, ...region.holes]) draft.add({ kind: 'polyline', layer, points: ring, closed: true });
  return draft.scene();
}

/** A type's steel, as the table says it: the footing's bars, the sobrecimiento's bars and hoop. */
export function foundationSteel({ footing, plinth }: FoundationType['detail']): string {
  const parts = [footing.bar ? `Cimiento Ø ${mm(footing.bar.diameter)} mm @ ${mm(footing.bar.spacing)} mm` : footing.kind === 'plain' ? 'Cimiento simple' : '',
    plinth.bars ? `Sobrecim. ${plinth.bars.count} Ø ${mm(plinth.bars.diameter)} mm${plinth.stirrup && plinth.stirrupSpacing ? `, □ Ø ${mm(plinth.stirrup)} @ ${mm(plinth.stirrupSpacing)} mm` : ''}` : 'Sobrecim. simple'];
  return parts.filter(Boolean).join('; ');
}

/** The table's columns, their widths in millimetres of paper. */
const COLUMNS = [['TIPO', 18], ['MUROS', 92], ['CIMIENTO B x T (cm)', 38], ['SOBRECIMIENTO b x H (cm)', 44], ['REFUERZO', 96]] as const;
const ROW = 5, WALLS_PER_LINE = 12;

/**
 * The table of the foundation types, in the band left of the title block, from its corner: a row a type, the walls
 * that have it in as many lines as they take, its sizes in centimetres and its steel. Its width, in millimetres.
 */
function foundationTable(types: readonly FoundationType[], at: (x: number, y: number) => Point, k: (mm: number) => number): { scene: CadScene; width: number } {
  const draft = new SceneDraft(), layer = draft.on(FOUNDATION_PLAN_LAYERS.table), cm = (value: number) => (designIn(value, 'mm') / 10).toFixed(0);
  const width = COLUMNS.reduce((sum, [, w]) => sum + w, 0), lines = (type: FoundationType) => Math.max(1, Math.ceil(type.walls.length / WALLS_PER_LINE));
  const rows = types.map((type) => ({ type, height: ROW * lines(type) })), height = ROW + rows.reduce((sum, row) => sum + row.height, 0);
  const top = -ROW, line = (x1: number, y1: number, x2: number, y2: number) => draft.add({ kind: 'line', layer, from: at(x1, y1), to: at(x2, y2) });
  const text = (x: number, y: number, value: string) => draft.add({ kind: 'text', layer, at: at(x + 1.5, y), height: k(2), text: value, align: 'left' });
  draft.add({ kind: 'text', layer, at: at(0, top + 1.5), height: k(3), text: 'CUADRO DE CIMIENTOS', align: 'left' });
  let x = 0;
  for (const [title, w] of COLUMNS) { text(x, top - ROW + 1.5, title); line(x, top, x, top - height); x += w; }
  line(width, top, width, top - height); line(0, top, width, top); line(0, top - ROW, width, top - ROW);
  let y = top - ROW;
  for (const { type, height: rowHeight } of rows) {
    const { footing, plinth } = type.detail, values = [type.code, '', `${cm(footing.width)} x ${cm(footing.thickness)}`, `${cm(plinth.width)} x ${cm(plinth.height)}`, foundationSteel(type.detail)];
    let cx = 0;
    COLUMNS.forEach(([, w], c) => {
      if (c === 1) for (let n = 0; n < lines(type); n++) text(cx, y - ROW * (n + 1) + 1.5, type.walls.slice(n * WALLS_PER_LINE, (n + 1) * WALLS_PER_LINE).join(', '));
      else text(cx, y - rowHeight / 2 - 1, values[c]!);
      cx += w;
    });
    y -= rowHeight; line(0, y, width, y);
  }
  return { scene: draft.scene(), width };
}

/**
 * The foundation plan (C-01): the walls and columns of the first storey with their footings under them in hidden line,
 * one outline where they meet, each wall's type beside it past its footing; the axes and their dimensions; and, left of
 * the title block, the table of the types and the general notes. Below the structural plan's sheet in the drawing.
 */
export function foundationPlanSheet(document: ProjectDocument, items: readonly ModelPlanItem[], records: readonly ConfinementElementRecord[], settings: CadExportSettings, spec: SheetRequest, decimals: number):
  { scene: CadScene; sheet: Omit<CadSheet, 'pdf'> } | { missing: string } {
  const types = foundationTypes(records);
  if (!types.length) return { missing: 'Ejecuta Diseño de confinamientos con el diseño de cimentación.' };
  const typeOf = typeOfWall(types), plan = items.filter((item) => item.key !== 'slabs' && item.key !== 'lintels' && item.key !== 'sills');
  return planSheet(document, plan, settings, spec, decimals, {
    labelOf: (item) => {
      const type = isWall(item) ? typeOf(item.name) : undefined;
      if (!type) return undefined;
      const { across } = wallFrame(item.points), thickness = across[1] - across[0];
      return { text: type.code, clearance: Math.max(0, (fromDesign(type.detail.footing.width, 'length') - thickness) / 2) };
    },
    overlay: () => footingsScene(plan, types),
    band: (at, k) => {
      // The notes right of the table, never over it.
      const table = foundationTable(types, at, k), notes = notesScene(at, k, generalNotes(document), table.width + 10);
      return { layers: [...table.scene.layers, ...notes.layers], entities: [...table.scene.entities, ...notes.entities] };
    },
    slot: 1,
  });
}
