import type { CreatedObject } from '@app-alba/analysis-core/geometry/ProjectGeometry';
import { createLevel } from '../../features/building-checks/defaults.js';
import { confinementProposal } from '../confinementProposal.js';
import type { ObjectLevels } from '../objectLevels.js';
import { emptyGeometry, withLayerFor } from '../planDefinitions.js';
import type { ProjectSettings } from '../ProjectDocument.js';
import { withSlabRegime } from '../slabPanels.js';
import { slabProposal } from '../slabs/slabProposal.js';
import type { HouseLayout, HouseWall } from './houseLayout.js';
import { slabPanelId } from '@app-alba/analysis-core/analysis/tributary/SlabPanelAssignments';
import { HOUSE_NORMS, flight } from './houseNorms.js';
import { prepareStair, prepareStairUpdate, stairsOf } from '../stairs.js';
import { modelValueFrom } from '../../../shared/units.js';
import { houseArchitecture } from './houseArchitecture.js';
import { layoutOf, viewsOf } from '../views/projectViews.js';
import { drawingLayers, roleDrawingLayer } from '../drawingLayers.js';
import { PARAPET_SPACING, withParapetBracing } from '../parapets.js';
import { perimeterParapets } from './houseParapets.js';

/** The colours the house is drawn with, by the role of its layers: as ALBA's plans are drawn; the slabs see-through. */
const HOUSE_LAYERS: Readonly<Record<string, { color: string; opacity?: number }>> = {
  wallsX: { color: '#1f5fd6' }, wallsY: { color: '#e02424' }, parapets: { color: '#b45309' }, columns: { color: '#e6c200' }, lintels: { color: '#16a34a' }, sills: { color: '#0891b2' },
  frameColumns: { color: '#e6c200' }, beams: { color: '#7c3aed' }, slabs: { color: '#9fc5e8', opacity: 0.35 }, Losas: { color: '#9fc5e8', opacity: 0.35 },
};

/** The view the architecture is drawn in, opened when the house is created. */
export const ARCHITECTURE_VIEW = 'house-architecture';

/**
 * How a generated house is built: confined masonry, its walls load-bearing; or a concrete frame, columns and beams on
 * the walls' axes, the walls only partitions (they do not take part in the structure, and are not drawn in it).
 */
export type HouseSystem = 'masonry' | 'concrete';

type Box = { x0: number; y0: number; x1: number; y1: number };
const rectangle = ({ x0, y0, x1, y1 }: Box) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
/** A frame column's side and a beam's width; a beam's depth a twelfth of its span, never less than 0.40 m. */
const COLUMN = 0.3, BEAM = 0.25, SHORTEST_PIECE = 0.1;
const beamDepth = (span: number) => Math.max(0.4, Math.ceil(span / 12 / 0.05 - 1e-9) * 0.05);

/** A wall's pieces between its gaps, as rectangles: none shorter than twice its thickness, which would not be a wall. */
function pieces(wall: HouseWall): Box[] {
  const thickness = wall.direction === 'x' ? wall.y1 - wall.y0 : wall.x1 - wall.x0, shortest = Math.max(SHORTEST_PIECE, 2 * thickness);
  const along = wall.direction === 'x' ? [wall.x0, wall.x1] : [wall.y0, wall.y1];
  const cuts = [...wall.gaps].sort((a, b) => a.from - b.from), out: Box[] = [];
  let from = along[0]!;
  for (const gap of [...cuts, { from: along[1]!, to: along[1]! }]) {
    if (gap.from - from >= shortest - 1e-9) out.push(wall.direction === 'x' ? { x0: from, x1: gap.from, y0: wall.y0, y1: wall.y1 } : { x0: wall.x0, x1: wall.x1, y0: from, y1: gap.from });
    from = Math.max(from, gap.to);
  }
  return out;
}

/** Runs of storeys alike, as the levels they span. */
function runs(flags: readonly boolean[], levels: readonly string[]): ObjectLevels[] {
  const out: ObjectLevels[] = [];
  flags.forEach((flag, n) => {
    if (!flag) return;
    const last = out.at(-1);
    if (last && levels.indexOf(last.top) === n - 1) out[out.length - 1] = { ...last, top: levels[n]! };
    else out.push({ base: levels[n]!, top: levels[n]! });
  });
  return out;
}

/**
 * The project with the house in it, in place of its plan: its storeys; its walls cut at their doors and windows, a
 * sill under each window, then the confinement columns and lintels Completar confinamiento proposes (masonry), or its
 * frame of columns and beams (concrete); its slabs, aligerados sized by Predimensionar losas. What the project had
 * besides its plan (materials, loads, seismic data) is kept.
 */
export function houseSettings(base: ProjectSettings, layout: HouseLayout, system: HouseSystem): ProjectSettings {
  // Its storeys, and with a stair box on the roof one more, the box's: the house's objects on theirs, the box's on its own.
  const { input } = layout, floors = input.floors, storeys = floors + (layout.roofBox ? 1 : 0);
  // The box's level marked: no storey of the building, carried to the roof (E.030 art. 31 d; E.070, N).
  const levels = Array.from({ length: storeys }, (_, n) => ({ ...createLevel(n), wallHeight: input.storey, ...(n === floors ? { stairBox: true } : {}) })), ids = levels.map((level) => level.id);
  const created: CreatedObject[] = [], boxed: CreatedObject[] = [], objectLevels: Record<string, ObjectLevels> = {}, sillHeights: Record<string, number> = {}, lintelDepths: Record<string, number> = {};
  const frameSections: Record<string, { kind: 'rectangular'; depth: number }> = {}, parapets: string[] = [];
  const count: Record<string, number> = {};
  // The storeys an object stands on, by their order; absent, the house's: all of them but the box's.
  const placeOn = (key: string, only?: readonly number[]) => {
    const from = only ? Math.min(...only) : 0, to = only ? Math.max(...only) : floors - 1;
    if (from !== 0 || to !== storeys - 1) objectLevels[key] = { base: ids[from]!, top: ids[to]! };
  };
  const add = (role: string, prefix: string, box: Box, suffix = '', only?: readonly number[]) => {
    const n = (count[prefix + suffix] = (count[prefix + suffix] ?? 0) + 1), handle = `house-${prefix.toLowerCase()}${suffix.toLowerCase()}-${n}`;
    (only?.includes(floors) ? boxed : created).push({ handle, role, name: `${prefix}${n}${suffix}`, closed: true, points: rectangle(box) });
    placeOn(handle, only);
    return handle;
  };
  if (system === 'masonry') {
    for (const wall of layout.walls) {
      for (const piece of pieces(wall)) add(wall.direction === 'x' ? 'wallsX' : 'wallsY', 'M', piece, wall.direction.toUpperCase(), wall.only);
      // A sill under each window, on the storeys it is a window (A.020 12.5 c: 1.00 m high).
      for (const gap of wall.gaps) for (const range of runs(gap.kinds.map((kind, floor) => kind === 'window' && floor < floors && (!wall.only || wall.only.includes(floor))), ids)) {
        const handle = add('sills', 'A', wall.direction === 'x' ? { x0: gap.from, x1: gap.to, y0: wall.y0, y1: wall.y1 } : { x0: wall.x0, x1: wall.x1, y0: gap.from, y1: gap.to });
        sillHeights[handle] = HOUSE_NORMS.sill;
        if (range.base !== ids[0] || range.top !== ids.at(-1)) objectLevels[handle] = range; else delete objectLevels[handle];
      }
    }
    // With a stair box the roof is walked on: parapets round its edges and its wells, on the walls of the last storey.
    if (layout.roofBox) for (const piece of perimeterParapets(layout)) parapets.push(add('parapets', 'PP', piece, '', [floors - 1]));
  } else {
    // Columns where the axes cross; beams along them between the columns' faces: the house's frame and its wings',
    // each column and beam once where they share an axis.
    const half = COLUMN / 2, width = BEAM / 2, key = (...values: number[]) => values.map((value) => value.toFixed(3)).join(':');
    // The house's frame and its wings' on the house's storeys; the box's on its own, its columns over the house's.
    const frames: { axes: { xs: readonly number[]; ys: readonly number[] }; only?: readonly number[] }[] = [layout.axes, ...(layout.wings ?? [])].map((axes) => ({ axes }));
    if (layout.boxFrame) frames.push({ axes: layout.boxFrame, only: [floors] });
    const placed = new Set<string>(), once = (only: readonly number[] | undefined, ...values: number[]) => { const id = `${only?.join(',') ?? ''}|${key(...values)}`; return !placed.has(id) && !!placed.add(id); };
    for (const { axes: { xs, ys }, only } of frames) {
      for (const y of ys) for (const x of xs) if (once(only, x, y)) add('frameColumns', 'CP', { x0: x - half, x1: x + half, y0: y - half, y1: y + half }, '', only);
      for (const y of ys) xs.slice(1).forEach((x, n) => { const from = xs[n]! + half, to = x - half; if (to - from > SHORTEST_PIECE && once(only, from, to, y)) frameSections[add('beams', 'VP', { x0: from, x1: to, y0: y - width, y1: y + width }, '', only)] = { kind: 'rectangular', depth: beamDepth(x - xs[n]!) }; });
      for (const x of xs) ys.slice(1).forEach((y, n) => { const from = ys[n]! + half, to = y - half; if (to - from > SHORTEST_PIECE && once(only, x, from, to)) frameSections[add('beams', 'VP', { x0: x - width, x1: x + width, y0: from, y1: to }, '', only)] = { kind: 'rectangular', depth: beamDepth(y - ys[n]!) }; });
    }
  }
  // The slabs, each on the storeys whose top it is: a slab's storeys are kept by its panel, named after its outline.
  for (const slab of layout.slabs) { const handle = add('slabs', 'L', slab, '', slab.only); delete objectLevels[handle]; placeOn(slabPanelId(rectangle(slab)), slab.only); }

  // The plan replaced: the storeys, the layers its roles are read from, the objects; slabs only those drawn.
  let building: ProjectSettings['building'] = { ...base.building, levels, typicalFloor: { ...base.building.typicalFloor, slabAssignments: [], sillHeights, lintelDepths } };
  for (const role of new Set(created.map((object) => object.role))) building = withLayerFor(building, role);
  // Masonry confined storey by storey: the house first, its walls alone; the box's after, on its own storey.
  let settings: ProjectSettings = {
    ...base, building, geometry: emptyGeometry(building), planEdits: { edits: [], created: system === 'masonry' ? created.filter((object) => object.role !== 'slabs') : [...created, ...boxed] }, objectLevels, deletedSlabPanels: [], autoDetectSlabs: false,
    architecture: houseArchitecture(layout),
    structuralSystem: system === 'masonry' ? { x: 'masonry', y: 'masonry' } : { x: 'concrete-frame', y: 'concrete-frame' },
    ...(Object.keys(frameSections).length ? { frameSections } : {}),
  };
  if (system === 'masonry') {
    // Columns at the ends and crossings of the walls and lintels over their gaps, as Completar confinamiento proposes;
    // each lintel from the head of the doors to the slab (A.020 12.2 a).
    const more: CreatedObject[] = [], depths: Record<string, number> = { ...lintelDepths };
    const confine = (walls: readonly CreatedObject[], only?: readonly number[]) => {
      const proposal = confinementProposal({ ...settings, planEdits: { edits: [], created: [...walls] } });
      for (const points of proposal.columns) { const n = more.filter((object) => object.role === 'columns').length + 1, handle = `house-c-${n}`; more.push({ handle, role: 'columns', name: `C${n}`, closed: true, points }); placeOn(handle, only); }
      for (const points of proposal.lintels) { const n = more.filter((object) => object.role === 'lintels').length + 1, handle = `house-d-${n}`; more.push({ handle, role: 'lintels', name: `D${n}`, closed: true, points }); placeOn(handle, only); depths[handle] = Math.max(0.2, input.storey - HOUSE_NORMS.doorHeight); }
    };
    confine(created.filter((object) => object.role !== 'slabs' && object.role !== 'parapets'));
    if (boxed.some((object) => object.role !== 'slabs')) confine(boxed.filter((object) => object.role !== 'slabs'), [floors]);
    let next = settings.building;
    for (const role of new Set(more.map((object) => object.role))) next = withLayerFor(next, role);
    next = { ...next, typicalFloor: { ...next.typicalFloor, lintelDepths: depths } };
    settings = { ...settings, building: next, geometry: emptyGeometry(next), planEdits: { edits: [], created: [...created, ...boxed, ...more] }, objectLevels };
  }
  // The slabs sized as Predimensionar losas proposes them: aligerados over masonry, as built in it; solid over a frame.
  for (const row of slabProposal(settings, system === 'masonry' ? 'ribbed' : 'solid')) settings = withSlabRegime(settings, row.id, row.proposed);
  // Each object on the layer its role is read from: one left without, the store puts on the current layer.
  const named = new Set(drawingLayers(settings).layers.map((layer) => layer.name));
  const layered = settings;
  settings = { ...settings, planEdits: { ...settings.planEdits, created: settings.planEdits.created.map((object) => { const name = roleDrawingLayer(layered, object.role); return name && named.has(name) ? { ...object, layer: name } : object; }) } };
  const catalog = drawingLayers(settings);
  // By the layer each role is read from (MUROS_X, COLS...), the one its objects are drawn on.
  const styles = new Map<string, { color: string; opacity?: number }>();
  for (const [role, style] of Object.entries(HOUSE_LAYERS)) {
    styles.set(role.toLowerCase(), style);
    for (const value of settings.building.typicalFloor.sources[role as keyof typeof settings.building.typicalFloor.sources]?.values ?? []) styles.set((typeof value === 'string' ? value : value.name).toLowerCase(), style);
  }
  settings = { ...settings, drawingLayers: { ...catalog, layers: catalog.layers.map((layer) => { const style = styles.get(layer.name.toLowerCase()); return style ? { ...layer, ...style } : layer; }) } };
  settings = withHouseStair(settings, layout);
  // Its parapets confined: between columns, under a solera.
  if (parapets.length) settings = withParapetBracing(settings, parapets, { support: 'columns-solera', spacing: PARAPET_SPACING });
  // Its plan of architecture, a view of its own, opened: with no level of its own, it shows the active one.
  const views = viewsOf(settings).filter((view) => view.id !== ARCHITECTURE_VIEW), open = layoutOf(settings).open.filter((id) => id !== ARCHITECTURE_VIEW);
  return { ...settings, views: [...views, { id: ARCHITECTURE_VIEW, name: 'Planta de arquitectura', kind: 'plan', content: 'architecture' }], viewLayout: { open: [...open, ARCHITECTURE_VIEW] } };
}

/**
 * The house's stair as the Escalera tool draws one, for the metering and the model to take: its flights as the house
 * lays them out, one straight or two in U turning on a landing the tool makes between them; as wide as a flight, its
 * risers those of one storey (A.010 23.2), its treads 0.25 m. The stairs of the plan it replaces go with it.
 */
function withHouseStair(base: ProjectSettings, layout: HouseLayout): ProjectSettings {
  const { stairs: _stairs, ...rest } = base, settings: ProjectSettings = rest;
  if (!layout.stairRuns?.length) return settings;
  const drawn = prepareStair(settings, layout.stairRuns.map(({ start, end }) => ({ start: { ...start }, end: { ...end } }))).next, stair = stairsOf(drawn).at(-1)!;
  const { risers } = flight(layout.input.storey);
  return prepareStairUpdate(drawn, stair.id, {
    width: modelValueFrom(HOUSE_NORMS.stairWidth, 'length', 'm'),
    riser: modelValueFrom(layout.input.storey / risers, 'length', 'm'), tread: modelValueFrom(HOUSE_NORMS.tread, 'length', 'm'),
  }).next;
}
