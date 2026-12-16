import type { CadLayer, CadScene } from '../../../shared/cadScene.js';
import { barsText, columnStart, sectionSize, stirrupNotation } from '../confinementDetail.js';
import { fromDesign, modelDetail } from '../designUnits.js';
import type { ConfinementElementRecord } from '../ProjectDocument.js';
import { hoopLines } from '../hoopGeometry.js';
import { builtSectionDrawing, codeOf, confinementLayout, confinementTypes, labelPoint, lengthAlong, shapeName,
  type ConfinementPlan, type ConfinementType } from '../confinementLayout.js';
import { CONFINEMENT_LAYERS, dimensionStyle, type CadExportSettings } from './cadExportSettings.js';
import { SceneDraft, centroid, linearDimension, wallHatch } from './planScenes.js';
import type { TitledScene } from './layout.js';

export { confinementTypes, type ConfinementType } from '../confinementLayout.js';

type Point = { x: number; y: number };

/** How long a piece runs along its wall. */
const span = (piece: readonly Point[], axis: Point) => { const along = piece.map((p) => p.x * axis.x + p.y * axis.y); return Math.max(...along) - Math.min(...along); };

/** The plan as the drawings read it: as the layout does, and the layer each object has in the model. */
export interface ConfinementDrawingPlan extends ConfinementPlan { layerOf?: ModelLayer }
/** The layer an object of the model is on, by its name; none for what the model has no object for. */
export type ModelLayer = (name: string) => CadLayer | undefined;
/** Where a column or wall goes: on its layer of the model, or on layer 0 when the model lacks it. */
const onModel = (draft: SceneDraft, layerOf: ModelLayer | undefined, name: string | undefined) => draft.on((name && layerOf?.(name)) || { name: '0' });

/**
 * The plan of one level: every column at its designed size, oriented with its wall, and every solera along its
 * wall, each with its code, where the layout places them. Columns go on their layers of the model; soleras and texts
 * on those of step 8.
 */
export function confinementPlanScene(plan: ConfinementDrawingPlan, records: readonly ConfinementElementRecord[], types: readonly ConfinementType[], settings: CadExportSettings): CadScene {
  const draft = new SceneDraft(), h = settings.textHeight, layout = confinementLayout(plan, records, types);
  const solerasLayer = draft.on(CONFINEMENT_LAYERS.soleras), text = draft.on(CONFINEMENT_LAYERS.texts);
  for (const solera of layout.soleras) {
    // Between the columns, in pieces; its code on the longest.
    const longest = [...solera.pieces].sort((a, b) => b.length && a.length ? span(b, solera.axis) - span(a, solera.axis) : 0)[0];
    for (const piece of solera.pieces) draft.add({ kind: 'polyline', layer: solerasLayer, points: piece, closed: true });
    if (!longest) continue;
    const middle = centroid(longest), vertical = Math.abs(solera.axis.x) < .5;
    draft.add({ kind: 'text', layer: text, at: { x: middle.x + (vertical ? h : 0), y: middle.y + (vertical ? 0 : h) }, height: h * .8, text: solera.code ?? 'Sin diseño', align: 'middle-center', ...(vertical ? { rotation: 90 } : {}) });
  }
  for (const column of layout.columns) {
    for (const ring of column.outline) draft.add({ kind: 'polyline', layer: onModel(draft, plan.layerOf, column.name), points: ring, closed: true });
    draft.add({ kind: 'text', layer: text, at: column.placed ? labelPoint(column.placed, h) : centroid(column.drawn), height: h * .8, text: column.code ?? 'Sin diseño', align: 'middle-center' });
  }
  return draft.scene();
}

/**
 * The section of an L, a T or a cross at true size, turned as it stands in the plan: its outline as one, the hoop of
 * each of its rectangles, its bars, its overall sizes and what its steel is.
 */
export function jointDetailScene(type: ConfinementType, plan: ConfinementDrawingPlan, settings: CadExportSettings): CadScene | undefined {
  const [first] = type.records, name = first?.columns?.[0];
  const drawing = first && builtSectionDrawing(plan, first);
  if (!drawing) return undefined;
  const draft = new SceneDraft(), layers = CONFINEMENT_LAYERS, h = settings.textHeight * .3, outline = onModel(draft, plan.layerOf, name), hoop = draft.on(layers.hoops), barLayer = draft.on(layers.bars);
  for (const ring of drawing.rings) draft.add({ kind: 'polyline', layer: outline, points: ring, closed: true });
  for (const loop of drawing.hoops) draft.add({ kind: 'polyline', layer: hoop, points: loop, closed: true });
  for (const hook of drawing.hooks) draft.add({ kind: 'polyline', layer: hoop, points: hook });
  for (const bar of drawing.bars) draft.add({ kind: 'circle', layer: barLayer, center: { x: bar.x, y: bar.y }, radius: bar.radius });
  const { box, detail } = drawing;
  const dims = draft.on(layers.dimensions), gap = Math.max(box.maxX - box.minX, box.maxY - box.minY) * .15;
  linearDimension(draft, dims, { x: box.minX, y: box.minY }, { x: box.maxX, y: box.minY }, -gap, dimensionStyle(settings, h, 3));
  linearDimension(draft, dims, { x: box.minX, y: box.minY }, { x: box.minX, y: box.maxY }, gap, dimensionStyle(settings, h, 3));
  const text = draft.on(layers.texts);
  [barsText(detail.bars), `□ ${detail.stirrup.catalogId}: ${stirrupNotation(detail.stirrup.positions, detail.length, detail.stirrup.zones)}`].forEach((line, n) =>
    draft.add({ kind: 'text', layer: text, at: { x: box.maxX + gap, y: box.maxY - n * h * 2 }, height: h, text: line, align: 'left' }));
  return draft.scene();
}

/** The schedule: code, section, longitudinal bars, hoops and how many elements take it; an L or a T by its overall sizes. */
export function confinementSchedule(types: readonly ConfinementType[], settings: CadExportSettings): CadScene {
  const draft = new SceneDraft(), layer = draft.on(CONFINEMENT_LAYERS.table), h = settings.textHeight * .7, row = h * 2.2;
  const rows = [['Código', 'Sección (mm)', 'Longitudinal', 'Estribo', 'Elementos'],
    ...types.map((type) => [type.code, `${type.shape ? `${shapeName(type.shape)} ` : ''}${sectionSize(type.detail.section).replace('×', ' × ')}`, barsText(type.detail.bars),
      `□ ${type.detail.stirrup.catalogId}: ${stirrupNotation(type.detail.stirrup.positions, type.detail.length, type.detail.stirrup.zones)}`, String(type.records.length)])];
  const widths = rows[0]!.map((_, column) => Math.max(...rows.map((cells) => cells[column]!.length)) * h * .75 + h * 2);
  const total = widths.reduce((sum, width) => sum + width, 0);
  rows.forEach((cells, n) => {
    let x = 0;
    const y = -n * row;
    cells.forEach((cell, column) => { draft.add({ kind: 'text', layer, at: { x: x + h, y: y - row * .65 }, height: h, text: cell, align: 'left' }); x += widths[column]!; });
    draft.add({ kind: 'line', layer, from: { x: 0, y }, to: { x: total, y } });
  });
  draft.add({ kind: 'line', layer, from: { x: 0, y: -rows.length * row }, to: { x: total, y: -rows.length * row } });
  let x = 0;
  for (const width of [0, ...widths]) { x += width; draft.add({ kind: 'line', layer, from: { x, y: 0 }, to: { x, y: -rows.length * row } }); }
  return draft.scene();
}

/**
 * The section of a type at true size, in metres: concrete, hoop with its hooks, bars, dimensions and call-outs. A
 * column's outline is on the layer its columns have in the model.
 */
export function sectionDetailScene(type: ConfinementType, settings: CadExportSettings, layerOf?: ModelLayer): CadScene {
  // Drawn from the design in the units of the model; its texts written from it as the design keeps it.
  const draft = new SceneDraft(), layers = CONFINEMENT_LAYERS, kept = type.detail, d = modelDetail(kept), w = d.section.width, t = d.section.depth, h = settings.textHeight * .3;
  const m = ([x, y]: readonly [number, number]) => ({ x, y });
  const outline = type.kind === 'solera' ? draft.on(layers.soleras) : onModel(draft, layerOf, type.records.flatMap((record) => record.columns ?? [])[0]);
  draft.add({ kind: 'polyline', layer: outline, points: [{ x: -w / 2, y: -t / 2 }, { x: w / 2, y: -t / 2 }, { x: w / 2, y: t / 2 }, { x: -w / 2, y: t / 2 }], closed: true });
  const { loop, hooks } = hoopLines(d.stirrup), hoop = draft.on(layers.hoops);
  if (loop.length) draft.add({ kind: 'polyline', layer: hoop, points: loop.map(m), closed: true });
  for (const hook of hooks) draft.add({ kind: 'polyline', layer: hoop, points: hook.map(m) });
  for (const bar of d.bars) draft.add({ kind: 'circle', layer: draft.on(layers.bars), center: { x: bar.x, y: bar.y }, radius: bar.diameter / 2 });
  const dims = draft.on(layers.dimensions), gap = Math.max(w, t) * .15;
  // To the millimetre, in the unit of the drawing; below for the width, on the left for the depth.
  linearDimension(draft, dims, { x: -w / 2, y: -t / 2 }, { x: w / 2, y: -t / 2 }, -gap, dimensionStyle(settings, h, 3));
  linearDimension(draft, dims, { x: -w / 2, y: -t / 2 }, { x: -w / 2, y: t / 2 }, gap, dimensionStyle(settings, h, 3));
  const text = draft.on(layers.texts), right = w / 2 + gap;
  const top = d.bars.reduce((best, bar) => bar.y > best.y ? bar : best, d.bars[0] ?? { x: 0, y: 0 });
  draft.add({ kind: 'line', layer: text, from: { x: top.x, y: top.y }, to: { x: right, y: t / 2 } });
  draft.add({ kind: 'text', layer: text, at: { x: right + h * .3, y: t / 2 }, height: h, text: barsText(d.bars), align: 'left' });
  draft.add({ kind: 'line', layer: text, from: { x: d.stirrup.centerline[2]?.x ?? w / 2, y: -t / 4 }, to: { x: right, y: -t / 2 } });
  draft.add({ kind: 'text', layer: text, at: { x: right + h * .3, y: -t / 2 }, height: h, text: `□ ${kept.stirrup.catalogId}: ${stirrupNotation(kept.stirrup.positions, kept.length, kept.stirrup.zones)}`, align: 'left' });
  return draft.scene();
}

/** One confined wall seen from the front, in metres: panel, columns and solera at their designed size and every hoop. */
export function wallElevationScene(cells: readonly (ConfinementElementRecord | undefined)[], types: readonly ConfinementType[], settings: CadExportSettings, wallId?: string, layerOf?: ModelLayer): CadScene | undefined {
  const [solera, ...columns] = cells, place = (solera ?? columns.find(Boolean))?.place;
  if (!place) return undefined;
  const draft = new SceneDraft(), layers = CONFINEMENT_LAYERS, h = settings.textHeight * .6, H = place.clearHeight, L = place.wallLength;
  const wall = onModel(draft, layerOf, wallId ?? (solera ?? columns.find(Boolean))?.wallId), soleraLayer = draft.on(layers.soleras), hoop = draft.on(layers.hoops), text = draft.on(layers.texts);
  const panel = [{ x: 0, y: 0 }, { x: L, y: 0 }, { x: L, y: H }, { x: 0, y: H }];
  draft.add({ kind: 'polyline', layer: wall, points: panel, closed: true });
  if (settings.wallHatch.enabled) draft.add(wallHatch(wall, panel, settings));
  const soleraDetail = solera?.detail && modelDetail(solera.detail), top = soleraDetail?.section.depth ?? 0;
  if (soleraDetail) {
    draft.add({ kind: 'polyline', layer: soleraLayer, points: [{ x: 0, y: H }, { x: L, y: H }, { x: L, y: H + top }, { x: 0, y: H + top }], closed: true });
    for (const position of soleraDetail.stirrup.positions) draft.add({ kind: 'line', layer: hoop, from: { x: position, y: H }, to: { x: position, y: H + top } });
    draft.add({ kind: 'text', layer: text, at: { x: L / 2, y: H + top + h }, height: h, text: codeOf(types, solera) ?? 'Solera', align: 'middle-center' });
  }
  // In the order of the cells: end columns first, then interior ones.
  columns.forEach((record, kind) => {
    if (!record?.place) return;
    record.place.along.forEach((along, n) => {
      const lengthwise = wallId ? lengthAlong(record, wallId) : record.detail?.section.depth;
      const depth = lengthwise !== undefined ? fromDesign(lengthwise, 'length') : record.place!.depths?.[n] ?? .25, x = columnStart(along, depth, L, kind === 0);
      draft.add({ kind: 'polyline', layer: onModel(draft, layerOf, record.columns?.[n] ?? record.columns?.[0]), points: [{ x, y: 0 }, { x: x + depth, y: 0 }, { x: x + depth, y: H }, { x, y: H }], closed: true });
      for (const position of (record.detail ? modelDetail(record.detail).stirrup.positions : [])) draft.add({ kind: 'line', layer: hoop, from: { x, y: position }, to: { x: x + depth, y: position } });
      draft.add({ kind: 'text', layer: text, at: { x: x + depth / 2, y: -h * 1.6 }, height: h, text: (record.status === 'VERIFIED' && codeOf(types, record)) || 'Sin diseño', align: 'middle-center' });
    });
  });
  const dims = draft.on(layers.dimensions);
  linearDimension(draft, dims, { x: 0, y: 0 }, { x: L, y: 0 }, -h * 4, dimensionStyle(settings, h, 2));
  linearDimension(draft, dims, { x: L, y: 0 }, { x: L, y: H }, -h * 3, dimensionStyle(settings, h, 2));
  return draft.scene();
}

/** Every drawing of step 8 for the levels given, titled: plans, schedule, sections and elevations. */
export function confinementDrawings(input: { plan: ConfinementDrawingPlan; records: readonly ConfinementElementRecord[]; levels: readonly string[]; walls: (levelId: string) => readonly { wallId: string; cells: readonly (ConfinementElementRecord | undefined)[] }[] }, settings: CadExportSettings):
  { plans: TitledScene[]; schedule?: TitledScene; sections: TitledScene[]; elevations: TitledScene[] } {
  const { confinement } = settings, records = input.records.filter((record) => input.levels.includes(record.levelId)), types = confinementTypes(records);
  return {
    plans: confinement.plan ? input.levels.map((levelId) => ({ title: `Plano de confinamiento ${levelId}`, scene: confinementPlanScene(input.plan, records.filter((record) => record.levelId === levelId), types, settings) })) : [],
    ...(confinement.schedule && types.length ? { schedule: { title: 'Cuadro de columnas y soleras', scene: confinementSchedule(types, settings) } } : {}),
    sections: confinement.sections ? types.flatMap((type) => {
      const scene = type.shape ? jointDetailScene(type, input.plan, settings) : sectionDetailScene(type, settings, input.plan.layerOf);
      return scene ? [{ title: `${type.code} ${type.shape ? `${shapeName(type.shape).toLowerCase()} ` : ''}${sectionSize(type.detail.section).replace('×', ' × ')}`, scene }] : [];
    }) : [],
    elevations: confinement.elevations ? input.levels.flatMap((levelId) => input.walls(levelId).flatMap(({ wallId, cells }) => {
      const scene = wallElevationScene(cells, types, settings, wallId, input.plan.layerOf);
      return scene ? [{ title: `${wallId} ${levelId}`, scene }] : [];
    })) : [],
  };
}
