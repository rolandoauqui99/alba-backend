import { createHash } from 'node:crypto';
import type { ElementInput, Mutation, RebarCurve, ScheduleFieldKey } from 'revit-ts';
import type { BimData, BimModel, BimMaterial, BimRebar, Point3, RevitChoice } from '../shared/bim.js';
import { modelValueIn } from '../shared/units.js';
import { ribbedFill } from '../shared/ribbedSlab.js';
import { METRADOS_2010 } from '@app-alba/peru-rne';

/** What an item is in Revit: it decides how one already in the project is found again and changed. */
export type RevitItemKind = 'material' | 'level' | 'grid' | 'type' | 'element';
/** How an item reaches another it is built on: the element already in the project, or the one created with its key. */
export type Resolve = (key: string) => ElementInput;

/**
 * Something the export puts in Revit, apart from whether the project has it already: its key, the Revit name it goes
 * by (what an element left by an earlier export without tags is found by), a signature of everything it is built
 * from, and the operations that create it (the first one keyed with its key) or bring one that exists up to date.
 */
export interface RevitItem {
  key: string;
  kind: RevitItemKind;
  name?: string;
  /** A level's, in metres: one the project has by its name is taken only when it is there. */
  elevation?: number;
  signature: string;
  build(resolve: Resolve): Mutation[];
  revise?(target: ElementInput, resolve: Resolve): Mutation[];
}

const METRES = 'autodesk.unit.unit:meters-1.0.1';
const mm = (metres: number) => Math.round(metres * 1000);
const MATERIAL_NAMES: Readonly<Record<BimMaterial, string>> = { masonry: 'ALBA Albañilería', concrete: 'ALBA Concreto', steel: 'ALBA Acero de refuerzo' };
/** Shaded, each apart from the others: brick red masonry, grey concrete, dark red steel. */
const MATERIAL_COLORS: Readonly<Record<BimMaterial, readonly [number, number, number]>> = { masonry: [196, 120, 84], concrete: [170, 170, 170], steel: [150, 30, 30] };
/**
 * What an item is built from, to tell later whether it changed. It travels in the item's tag, a text Revit keeps up to
 * 4096 characters: one too long (the outline of the whole foundation, say) goes as its SHA-256, still telling change.
 */
const SIGNATURE_LIMIT = 3000;
const signature = (value: unknown) => { const text = JSON.stringify(value); return text.length <= SIGNATURE_LIMIT ? text : `sha256:${createHash('sha256').update(text).digest('hex')}`; };

const INTEGER = 'autodesk.spec:spec.int64-2.0.0', TEXT = 'autodesk.spec:spec.string-2.0.0', STRESS = 'autodesk.spec.aec.structural:stress-2.0.0', MEGAPASCALS = 'autodesk.unit.unit:megapascals-1.0.1';
/** As Revit 2024's SpecTypeId.Mass and UnitTypeId.Kilograms name them. */
const MASS = 'autodesk.spec.aec.structural:mass-2.0.0', KILOGRAMS = 'autodesk.unit.unit:kilograms-1.0.0';
/**
 * What each element is, as project parameters of the elements the export makes, shared so that a schedule or another
 * project reads them by the same definition: its kind, its item of the bill of quantities, its design's code and
 * outcome, and its f'c and fy in MPa.
 */
export const ALBA_PARAMETERS: readonly { name: string; spec: string; read(data: BimData): string | number | undefined }[] = [
  { name: 'ALBA Elemento', spec: TEXT, read: (data) => data.element },
  { name: 'ALBA Partida', spec: TEXT, read: (data) => data.item },
  { name: 'ALBA Código de partida', spec: TEXT, read: (data) => data.itemCode },
  { name: 'ALBA Nivel', spec: TEXT, read: (data) => data.storey },
  { name: 'ALBA Código', spec: TEXT, read: (data) => data.code },
  { name: 'ALBA Estado', spec: TEXT, read: (data) => data.status },
  { name: "ALBA f'c", spec: STRESS, read: (data) => data.concrete },
  { name: 'ALBA fy', spec: STRESS, read: (data) => data.steel },
  { name: 'ALBA Ladrillos', spec: INTEGER, read: (data) => data.blocks },
  // Revit weighs no bar: a set's steel as ALBA meters it, for a schedule to total.
  { name: 'ALBA Peso', spec: MASS, read: (data) => data.weight },
];
/** The categories of what the export makes: walls, columns, beams, floors, footings and bars. */
const PARAMETER_CATEGORIES = ['OST_Walls', 'OST_StructuralColumns', 'OST_StructuralFraming', 'OST_Floors', 'OST_StructuralFoundation', 'OST_Rebar'];
/** The parameters defined in the project, in the shared parameter file given, bound to every element of those categories. */
export const parameterDefinitions = (sharedFile: string): Mutation[] => ALBA_PARAMETERS.map(({ name, spec }) => ({ type: 'parameters.define', data: { name, spec, categories: PARAMETER_CATEGORIES, instance: true, sharedFile, sharedGroup: 'ALBA' } }));
/** An element's data, set on it. */
const dataOf = (target: ElementInput, data: BimData | undefined): Mutation[] => !data ? [] : ALBA_PARAMETERS.flatMap(({ name, spec, read }): Mutation[] => {
  const value = read(data);
  if (value === undefined) return [];
  return [{ type: 'parameters.set', data: { element: target, parameter: { name }, value: spec === STRESS ? { storage: 'double', value: modelValueIn(Number(value), 'stress', 'MPa'), unit: MEGAPASCALS }
    : spec === MASS ? { storage: 'double', value: Number(value), unit: KILOGRAMS }
    : spec === INTEGER ? { storage: 'integer', value: Math.round(Number(value)) } : { storage: 'string', value: String(value) } } }];
});

/** A schedule's fields: the item first, by its code and name, then what is totalled of it. */
const byItem = (...totals: readonly ({ builtIn: string } | { name: string })[]) => [{ name: 'ALBA Código de partida', heading: 'Partida' }, { name: 'ALBA Partida', heading: 'Descripción' },
  ...totals.map((field) => ({ ...field, total: true }))];
const VOLUME = { builtIn: 'HOST_VOLUME_COMPUTED', heading: 'Volumen' }, AREA = { builtIn: 'HOST_AREA_COMPUTED', heading: 'Área' };
/**
 * The schedules the export leaves in Revit, one for each category it makes, grouped by item, each its own row, and the
 * whole: the volumes of concrete; the masonry walls by their area, as masonry is measured, apart from the concrete ones;
 * the bars by size, their count, length and weight. Only what ALBA made: what has its item code.
 */
const MASONRY = METRADOS_2010.confinedMasonry.code;
interface ScheduleSpec { category: string; name: string; fields: readonly ScheduleFieldKey[]; sortBy?: number; only?: { type: 'equals' | 'notEquals'; value: string } }
const SPECS: readonly ScheduleSpec[] = [
  { category: 'OST_StructuralFoundation', name: 'ALBA Metrado - Cimientos', fields: byItem(VOLUME) },
  { category: 'OST_Walls', name: 'ALBA Metrado - Muros de albañilería', fields: byItem(AREA), only: { type: 'equals', value: MASONRY } },
  { category: 'OST_Walls', name: 'ALBA Metrado - Sobrecimientos y muros de concreto', fields: byItem(VOLUME), only: { type: 'notEquals', value: MASONRY } },
  { category: 'OST_StructuralColumns', name: 'ALBA Metrado - Columnas', fields: byItem(VOLUME) },
  { category: 'OST_StructuralFraming', name: 'ALBA Metrado - Vigas', fields: byItem(VOLUME) },
  { category: 'OST_Floors', name: 'ALBA Metrado - Losas', fields: byItem(VOLUME) },
  { category: 'OST_Rebar', name: 'ALBA Metrado - Acero', fields: [...byItem(), { builtIn: 'REBAR_BAR_DIAMETER', heading: 'Diámetro' },
    { builtIn: 'REBAR_ELEM_QUANTITY_OF_BARS', heading: 'Barras', total: true }, { builtIn: 'REBAR_ELEM_TOTAL_LENGTH', heading: 'Longitud', total: true }, { name: 'ALBA Peso', heading: 'Peso', total: true }],
    sortBy: 2 },
];
const SCHEDULES = SPECS.map(({ sortBy, only, ...schedule }) => ({ ...schedule,
  sort: [{ field: 0, footer: sortBy !== undefined }, ...(sortBy !== undefined ? [{ field: sortBy }] : [])],
  filters: [{ field: 0, type: 'hasValue' as const }, ...(only ? [{ field: 0, ...only }] : [])] }));

/** Keys of what the export puts in Revit, the same from one export to the next. */
export const keys = {
  material: (material: BimMaterial) => `material:${material}`,
  level: (id: string) => `level:${id}`,
  grid: (name: string) => `grid:${name}`,
  wallType: (thickness: number, material: BimMaterial, role?: 'sobrecimiento' | 'alfeizar') => `wall-type:${mm(thickness)}:${material}${role ? `:${role}` : ''}`,
  footingType: (thickness: number) => `footing-type:${mm(thickness)}`,
  floorType: (thickness: number) => `floor-type:${mm(thickness)}`,
  columnType: (size: { x: number; y: number }) => `column-type:${mm(size.x)}x${mm(size.y)}`,
  beamType: (width: number, depth: number) => `beam-type:${mm(width)}x${mm(depth)}`,
  element: (kind: 'wall' | 'column' | 'beam' | 'floor' | 'footing' | 'rebar', id: string) => `${kind}:${id}`,
  barType: (name: string) => `rebar-bar:${name}`,
  hookType: (style: BimRebar['style'], degrees: number, extension: number) => `rebar-hook:${style}:${degrees}:${extension}`,
  coverType: (millimetres: number) => `rebar-cover:${millimetres}`,
};

/** A hook's straight tail in bar diameters, as Revit keeps it, to a tenth. */
const extensionOf = (tail: number, diameter: number) => Math.round(tail / diameter * 10) / 10;
/**
 * Which way a hook turns, as Revit sets it out from the normal of the bar's plane: into the loop of a closed path,
 * to the left of a path that winds anticlockwise about the normal, to the right of one that winds the other way.
 */
function inward(path: readonly Point3[], normal: Point3): 'left' | 'right' {
  let x = 0, y = 0, z = 0;
  path.forEach((p, n) => { const q = path[(n + 1) % path.length]!; x += p.y * q.z - p.z * q.y; y += p.z * q.x - p.x * q.z; z += p.x * q.y - p.y * q.x; });
  return x * normal.x + y * normal.y + z * normal.z >= 0 ? 'left' : 'right';
}
/** A point to the tenth of a millimetre, a direction to the millionth: closer than Revit draws, and a smaller request. */
const tenth = (p: Point3) => ({ x: Math.round(p.x * 1e4) / 1e4, y: Math.round(p.y * 1e4) / 1e4, z: Math.round(p.z * 1e4) / 1e4 });
const unit = (p: Point3) => ({ x: Math.round(p.x * 1e6) / 1e6, y: Math.round(p.y * 1e6) / 1e6, z: Math.round(p.z * 1e6) / 1e6 });
const curvesOf = (path: readonly Point3[]) => path.slice(1).map((end, n) => ({ kind: 'line' as const, start: tenth(path[n]!), end: tenth(end) }));
const minus = (a: Point3, b: Point3): Point3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const along = (p: Point3, v: Point3, by: number): Point3 => ({ x: p.x + v.x * by, y: p.y + v.y * by, z: p.z + v.z * by });
const dot = (a: Point3, b: Point3) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a: Point3, b: Point3): Point3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const towards = (from: Point3, to: Point3): Point3 => { const v = minus(to, from), length = Math.hypot(v.x, v.y, v.z); return { x: v.x / length, y: v.y / length, z: v.z / length }; };
/** How far a turn's leg may be off a bend's diameter and still be the half circle it is drawn for: m. */
const HALF_TURN = 1e-3;
/** The longest tail a half turn at an end of a bar is a hook with, in bar diameters: past it, a leg of a hairpin. */
const HOOK_TAIL = 12;
/** What a hairpin's turn is widened by past its two bends' radii, for Revit to fit a straight between them: m. */
const HAIRPIN_GAP = 1e-3;
/** A 180° hook at an end of a bar, as Revit makes one: the straight tail past its bend, and the side it turns to. */
interface HalfTurn { tail: number; orientation: 'left' | 'right' }
/**
 * A bar whose path ends turning back on itself a bend's diameter on, two right angles as a 180° hook is drawn, as Revit
 * makes it: straight to the outer face of its bend, half a bar past the corner, as Revit measures a hooked bar, and a
 * hook of 180° there whose tail is the return less R, turned as the path turns. The same bar, as long; Revit fits no two bends of radius R into a leg of 2R. A turn
 * whose return is longer than a hook's is a hairpin's: its two bends stay, a millimetre further apart than their radii.
 */
function halfTurns(path: readonly Point3[], radius: number, normal: Point3, diameter: number): { path: Point3[]; start?: HalfTurn; end?: HalfTurn } {
  // The end of a path, from its tip inwards: whether its last three points make the half turn, and the hook they are.
  const turn = (tip: Point3, corner: Point3, foot: Point3, before: Point3): HalfTurn | undefined => {
    const travel = towards(before, foot), across = minus(corner, foot), width = Math.hypot(across.x, across.y, across.z), back = towards(corner, tip);
    if (Math.abs(width - 2 * radius) >= HALF_TURN || dot(travel, back) > -1 + 1e-6 || Math.abs(dot(travel, across)) > 1e-6) return undefined;
    const hook = towards(foot, corner), length = Math.hypot(tip.x - corner.x, tip.y - corner.y, tip.z - corner.z);
    if (length - radius > HOOK_TAIL * diameter) return undefined;
    return { tail: length - radius, orientation: dot(cross(normal, travel), hook) >= 0 ? 'left' : 'right' };
  };
  let points = [...path];
  const face = diameter / 2;
  const end = points.length >= 4 ? turn(points.at(-1)!, points.at(-2)!, points.at(-3)!, points.at(-4)!) : undefined;
  if (end) points = [...points.slice(0, -3), along(points.at(-3)!, towards(points.at(-4)!, points.at(-3)!), face)];
  const start = points.length >= 4 ? turn(points[0]!, points[1]!, points[2]!, points[3]!) : undefined;
  if (start) points = [along(points[2]!, towards(points[3]!, points[2]!), face), ...points.slice(3)];
  // The hairpins' turns: what follows each moved off, so that the leg between its bends is a little longer than 2R.
  for (let n = 1; n + 2 < points.length; n++) {
    const a = points[n - 1]!, at = points[n]!, next = points[n + 1]!, after = points[n + 2]!, leg = minus(next, at), width = Math.hypot(leg.x, leg.y, leg.z);
    if (Math.abs(width - 2 * radius) >= HALF_TURN || dot(towards(a, at), towards(next, after)) > -1 + 1e-6) continue;
    const by = 2 * radius + HAIRPIN_GAP - width, out = towards(at, next);
    points = [...points.slice(0, n + 1), ...points.slice(n + 1).map((point) => along(point, out, by))];
  }
  // A hook at the start turns as seen along the bar from its start, the way its path runs.
  return { path: points, ...(start ? { start: { ...start, orientation: start.orientation === 'left' ? 'right' : 'left' } } : {}), ...(end ? { end } : {}) };
}

/**
 * Everything the model puts in Revit, each item after the ones it is built on: materials, levels and grids; one type
 * per size, copied from the ones chosen; the walls, columns, beams and slabs. The signature of an element carries the
 * signatures of its level and type, so it is rebuilt when they change.
 */
export function revitItems(model: BimModel, choice: RevitChoice): RevitItem[] {
  const items = new Map<string, RevitItem>();
  const add = (item: RevitItem) => { if (!items.has(item.key)) items.set(item.key, item); };
  const of = (key: string) => items.get(key)!.signature;

  // Concrete always: the slabs are of it; steel when there is reinforcement.
  for (const material of new Set<BimMaterial>([...model.walls.map((wall) => wall.material), 'concrete', ...(model.rebars.length ? ['steel' as const] : [])])) {
    const name = MATERIAL_NAMES[material], key = keys.material(material);
    add({ key, kind: 'material', name, signature: signature({ name }),
      build: () => [{ type: 'materials.create', key, data: { name, color: MATERIAL_COLORS[material] } }],
      revise: (target) => [{ type: 'elements.rename', data: { element: target, name } }] });
  }
  for (const level of model.levels) {
    const key = keys.level(level.id);
    add({ key, kind: 'level', name: level.name, elevation: level.elevation, signature: signature({ name: level.name, elevation: level.elevation }),
      build: () => [{ type: 'levels.create', key, data: { name: level.name, elevation: level.elevation } }],
      revise: (target) => [
        { type: 'elements.rename', data: { element: target, name: level.name } },
        { type: 'parameters.set', data: { element: target, parameter: { builtIn: 'LEVEL_ELEV' }, value: { storage: 'double', value: level.elevation, unit: METRES } } },
      ] });
  }
  for (const grid of model.grids) {
    const key = keys.grid(grid.name), line = { start: { ...grid.start, z: 0 }, end: { ...grid.end, z: 0 } };
    add({ key, kind: 'grid', name: grid.name, signature: signature({ name: grid.name, ...line }),
      build: () => [{ type: 'grids.create', key, data: { name: grid.name, ...line } }] });
  }

  // A type is a copy of the one chosen with its sizes: building it copies and sizes it, revising it only sizes it.
  // A copy keeps the type mark of the one it is copied from, and Revit warns of types that share one: each its own, its name.
  const own = (target: ElementInput, name: string): Mutation[] => [{ type: 'parameters.set', data: { element: target, parameter: { builtIn: 'ALL_MODEL_TYPE_MARK' }, value: { storage: 'string', value: name } } }];
  const type = (key: string, name: string, base: RevitChoice['wallType'], sizes: (target: ElementInput, resolve: Resolve) => Mutation[], from: unknown) => add({
    key, kind: 'type', name, signature: signature({ name, base: base.uniqueId, from }),
    build: (resolve) => [{ type: 'types.duplicate', key, data: { type: base, name } }, ...own({ $ref: key }, name), ...sizes({ $ref: key }, resolve)],
    revise: (target, resolve) => [...own(target, name), ...sizes(target, resolve)],
  });
  const layered = (thickness: number, material: BimMaterial) => (target: ElementInput, resolve: Resolve): Mutation[] =>
    [{ type: 'types.structure.set', data: { type: target, layers: [{ function: 'structure', thickness, material: resolve(keys.material(material)) }] } }];
  // A column or a beam is of concrete: given it on its type when the family keeps its material there.
  const section = (width: number, depth: number, concrete: boolean) => (target: ElementInput, resolve: Resolve): Mutation[] => [
    { type: 'parameters.set', data: { element: target, parameter: { name: choice.width }, value: { storage: 'double', value: width, unit: METRES } } },
    { type: 'parameters.set', data: { element: target, parameter: { name: choice.depth }, value: { storage: 'double', value: depth, unit: METRES } } },
    ...(concrete ? [{ type: 'parameters.set', data: { element: target, parameter: { builtIn: 'STRUCTURAL_MATERIAL_PARAM' }, value: { storage: 'elementId', value: resolve(keys.material('concrete')) } } } as Mutation] : []),
  ];
  const concrete = { column: choice.materialOn?.column === 'type', beam: choice.materialOn?.beam === 'type' };
  // Where the family keeps it on each element instead, each column or beam is given it as it is made.
  const ownMaterial = (kind: 'column' | 'beam', key: string, resolve: Resolve): Mutation[] => choice.materialOn?.[kind] === 'instance'
    ? [{ type: 'parameters.set', data: { element: { $ref: key }, parameter: { builtIn: 'STRUCTURAL_MATERIAL_PARAM' }, value: { storage: 'elementId', value: resolve(keys.material('concrete')) } } }] : [];
  const materialOf = (kind: 'column' | 'beam') => choice.materialOn?.[kind] === 'instance' ? [keys.material('concrete')] : [];
  for (const wall of model.walls) type(keys.wallType(wall.thickness, wall.material, wall.role), wall.role === 'sobrecimiento' ? `ALBA Sobrecimiento ${mm(wall.thickness)}` : wall.role === 'alfeizar' ? `ALBA Alféizar ${mm(wall.thickness)}` : `ALBA Muro ${mm(wall.thickness)} ${MATERIAL_NAMES[wall.material].slice(5)}`, choice.wallType, layered(wall.thickness, wall.material), { material: of(keys.material(wall.material)) });
  // A footing is a copy of the foundation slab type chosen, as thick as designed.
  if (model.footings.length && !choice.foundationType) throw new Error('Elige el tipo de losa de cimentación del que se copian los cimientos.');
  for (const footing of model.footings) type(keys.footingType(footing.thickness), `ALBA Cimiento ${mm(footing.thickness)}`, choice.foundationType!, layered(footing.thickness, 'concrete'), { material: of(keys.material('concrete')) });
  // An aligerado's fill, what its blocks leave of its bays, is a slab of its own under its topping.
  // It keeps clear of the columns that reach the slab: Revit would cut them where it ran into them.
  const footprint = (column: BimModel['columns'][number]) => [-1, 1].flatMap((sx) => [-1, 1].map((sy) => ({ x: column.at.x + sx * column.size.x / 2, y: column.at.y + sx * sy * column.size.y / 2 })));
  const fills = model.floors.flatMap((floor) => { const fill = ribbedFill(floor, model.beams, model.columns.filter((column) => column.top === floor.level).map(footprint)); return fill ? [{ floor, fill }] : []; });
  for (const thickness of [...model.floors.map((floor) => floor.thickness), ...fills.map(({ fill }) => fill.thickness)]) type(keys.floorType(thickness), `ALBA Losa ${mm(thickness)}`, choice.floorType, layered(thickness, 'concrete'), { material: of(keys.material('concrete')) });
  for (const column of model.columns) type(keys.columnType(column.size), `ALBA Columna ${mm(column.size.x)}x${mm(column.size.y)}`, choice.columnType, section(column.size.x, column.size.y, concrete.column), { width: choice.width, depth: choice.depth, ...(concrete.column ? { material: of(keys.material('concrete')) } : {}) });
  for (const beam of model.beams) type(keys.beamType(beam.width, beam.depth), `ALBA Viga ${mm(beam.width)}x${mm(beam.depth)}`, choice.beamType, section(beam.width, beam.depth, concrete.beam), { width: choice.width, depth: choice.depth, ...(concrete.beam ? { material: of(keys.material('concrete')) } : {}) });

  const elevation = new Map(model.levels.map((level) => [level.id, level.elevation]));
  const at = (point: { x: number; y: number }, level: string) => ({ x: point.x, y: point.y, z: elevation.get(level)! });
  const open = (points: readonly { x: number; y: number }[]) => { const last = points.at(-1), first = points[0]; return last && first && last.x === first.x && last.y === first.y ? points.slice(0, -1) : points; };
  // A cover type for each cover the design gave its elements, by its distance.
  for (const millimetres of new Set([...model.walls, ...model.columns, ...model.beams.filter((beam) => beam.role !== 'vigueta'), ...model.footings].flatMap((host) => host.cover === undefined ? [] : [mm(host.cover)]))) {
    const key = keys.coverType(millimetres), name = `ALBA Recubrimiento ${millimetres} mm`;
    add({ key, kind: 'type', name, signature: signature({ name }), build: () => [{ type: 'rebar.coverType.set', key, data: { name, length: millimetres / 1000 } }] });
  }
  // An element, with what it is set on it as it is made (ALBA_PARAMETERS); one with a cover designed has it on all its
  // faces before its bars are made, so that Revit keeps them where they are drawn instead of moving them to its own.
  // Slabs and their ribs keep Revit's: their bars anchor beyond them in the supports and run below a topping, a shape
  // Revit cannot solve held to a cover.
  const element = (key: string, on: readonly string[], data: unknown, build: (key: string, resolve: Resolve) => Mutation[]) => {
    const { cover, role } = data as { cover?: number; role?: string }, held = cover !== undefined && !key.startsWith('floor:') && role !== 'vigueta';
    const coverKey = held ? keys.coverType(mm(cover)) : undefined;
    const needs = coverKey ? [...on, coverKey] : on;
    add({ key, kind: 'element', signature: signature({ data, on: needs.map(of) }), build: (resolve) => [...build(key, resolve),
      ...(coverKey ? [{ type: 'rebar.hostCover.set', data: { host: { $ref: key }, coverType: resolve(coverKey) } } as Mutation] : []),
      ...dataOf({ $ref: key }, (data as { data?: BimData }).data)] });
  };
  for (const wall of model.walls) {
    const level = keys.level(wall.base), kind = keys.wallType(wall.thickness, wall.material, wall.role);
    // Its openings cut through it, each from one lower corner to the opposite upper one, in the plane of its axis.
    const z = elevation.get(wall.base)!;
    element(keys.element('wall', wall.id), [level, kind], wall, (key, resolve) => [{ type: 'structure.wall.create', key, data: {
      start: at(wall.start, wall.base), end: at(wall.end, wall.base), level: resolve(level), type: resolve(kind), height: wall.height, offset: 0, structural: wall.structural ?? true,
    } },
    // Each piece ends at the face of a column or at a joint: Revit would join its ends to the walls they meet and carry
    // them to where the axes cross, through the column. They stay where they are drawn.
    { type: 'structure.wall.joinEnds', data: { wall: { $ref: key }, start: false, end: false } },
    ...(wall.comment ? [{ type: 'parameters.set', data: { element: { $ref: key }, parameter: { builtIn: 'ALL_MODEL_INSTANCE_COMMENTS' }, value: { storage: 'string', value: wall.comment } } } as Mutation] : []),
    ...(wall.openings ?? []).map((opening): Mutation => ({ type: 'structure.opening.wall', data: { wall: { $ref: key }, start: { ...opening.start, z: z + opening.bottom }, end: { ...opening.end, z: z + opening.top } } }))]);
  }
  // A column is placed on its base level and runs to the level above.
  for (const column of model.columns) {
    const base = keys.level(column.base), top = keys.level(column.top), kind = keys.columnType(column.size);
    element(keys.element('column', column.id), [base, top, kind, ...materialOf('column')], column, (key, resolve) => [
      { type: 'structure.frame.create', key, data: { symbol: resolve(kind), level: resolve(base), start: at(column.at, column.base), role: 'column' } },
      { type: 'parameters.set', data: { element: { $ref: key }, parameter: { builtIn: 'FAMILY_TOP_LEVEL_PARAM' }, value: { storage: 'elementId', value: resolve(top) } } },
      { type: 'parameters.set', data: { element: { $ref: key }, parameter: { builtIn: 'FAMILY_TOP_LEVEL_OFFSET_PARAM' }, value: { storage: 'double', value: 0, unit: METRES } } },
      ...ownMaterial('column', key, resolve),
    ]);
  }
  // A beam hangs from its level: its top at the height given.
  for (const beam of model.beams) {
    const level = keys.level(beam.level), kind = keys.beamType(beam.width, beam.depth);
    // Its ends stay where they are drawn: Revit would carry them on into the columns and walls they meet.
    element(keys.element('beam', beam.id), [level, kind, ...materialOf('beam')], beam, (key, resolve) => [{ type: 'structure.frame.create', key, data: {
      symbol: resolve(kind), level: resolve(level), start: { ...beam.start, z: beam.top }, end: { ...beam.end, z: beam.top }, role: 'beam',
    } }, { type: 'structure.frame.joinEnds', data: { frame: { $ref: key }, start: false, end: false } }, ...ownMaterial('beam', key, resolve)]);
  }
  // Bar sizes and hooks are made by name when the project has none of them: copied from nothing.
  const sizes = new Map(model.barTypes.map((bar) => [bar.name, bar]));
  for (const bar of model.barTypes) {
    const key = keys.barType(bar.name), name = `ALBA ${bar.name}`;
    add({ key, kind: 'type', name, signature: signature({ name, bar, material: of(keys.material('steel')) }),
      build: (resolve) => [{ type: 'rebar.barType.set', key, data: { name, diameter: bar.diameter, standardBend: bar.bend, stirrupBend: bar.tieBend, deformed: true, material: resolve(keys.material('steel')) } }] });
  }
  // The radius a bar is bent round, to its centreline: of a bar or of a hoop of its size.
  const bendRadius = (rebar: BimRebar) => { const size = sizes.get(rebar.bar)!; return ((rebar.style === 'tie' ? size.tieBend : size.bend) + size.diameter) / 2; };
  // Each bar as Revit makes it: the hooks of its design, or the 180° ones its path ends turning back in.
  const shapes = new Map(model.rebars.map((rebar) => [rebar.id, rebar.hooks ? { path: [...rebar.path] } : halfTurns(rebar.path, bendRadius(rebar), rebar.normal, sizes.get(rebar.bar)!.diameter)] as const));
  // A hook is of the style of the reinforcement it closes: Revit puts none of another style on it.
  const hookType = (style: BimRebar['style'], angle: number, tail: number, diameter: number) => {
    const extension = extensionOf(tail, diameter), key = keys.hookType(style, angle, extension), name = `ALBA Gancho ${style === 'tie' ? 'de estribo ' : ''}${angle}° ${extension} db`;
    add({ key, kind: 'type', name, signature: signature({ name }),
      build: () => [{ type: 'rebar.hookType.set', key, data: { name, angle: angle * Math.PI / 180, extension, style: style === 'tie' ? 'stirrupTie' : 'standard' } }] });
    return key;
  };
  // The hooks of each bar, at its start and at its end: their type and the side they turn to.
  const hooksOf = new Map(model.rebars.map((rebar) => {
    const diameter = sizes.get(rebar.bar)!.diameter, shape = shapes.get(rebar.id)!;
    if (rebar.hooks) {
      const closed = rebar.path.length > 2 && JSON.stringify(rebar.path[0]) === JSON.stringify(rebar.path.at(-1));
      const hook = { type: hookType(rebar.style, rebar.hooks.angle, rebar.hooks.tail, diameter), orientation: closed ? inward(rebar.path.slice(0, -1), rebar.normal) : 'left' as const };
      return [rebar.id, { start: hook, end: hook }] as const;
    }
    const half = (end: HalfTurn | undefined) => end && { type: hookType(rebar.style, 180, end.tail, diameter), orientation: end.orientation };
    return [rebar.id, { start: half('start' in shape ? shape.start : undefined), end: half('end' in shape ? shape.end : undefined) }] as const;
  }));
  // A footing with its top at its level, the holes of the rooms it closes left out.
  for (const footing of model.footings) {
    const level = keys.level(footing.level), kind = keys.footingType(footing.thickness);
    element(keys.element('footing', footing.id), [level, kind], footing, (key, resolve) => [{ type: 'structure.floor.create', key, data: {
      loops: [footing.outline, ...footing.holes].map((loop) => open(loop).map((point) => at(point, footing.level))), level: resolve(level), type: resolve(kind), structural: true,
    } }]);
  }
  for (const floor of model.floors) {
    const level = keys.level(floor.level), kind = keys.floorType(floor.thickness);
    element(keys.element('floor', floor.id), [level, kind], floor, (key, resolve) => [{ type: 'structure.floor.create', key, data: {
      loops: [floor.outline, ...floor.holes].map((loop) => open(loop).map((point) => at(point, floor.level))), level: resolve(level), type: resolve(kind), structural: true,
    } }]);
  }
  for (const { floor, fill } of fills) {
    const level = keys.level(floor.level), kind = keys.floorType(fill.thickness);
    element(keys.element('floor', `${floor.id}/relleno`), [level, kind], { ...fill, data: floor.data }, (key, resolve) => [{ type: 'structure.floor.create', key, data: {
      loops: fill.loops.map((loop) => loop.map((point) => unit(at(point, floor.level)))), level: resolve(level), type: resolve(kind), structural: true,
    } }, { type: 'parameters.set', data: { element: { $ref: key }, parameter: { builtIn: 'FLOOR_HEIGHTABOVELEVEL_PARAM' }, value: { storage: 'double', value: -floor.thickness, unit: METRES } } }]);
  }
  // Reinforcement after its host, rebuilt with it: a hoop closed on itself has its hooks turned into it.
  for (const rebar of model.rebars) {
    const host = keys.element(rebar.host.kind, rebar.host.id), bar = keys.barType(rebar.bar), { start, end } = hooksOf.get(rebar.id)!;
    if (!items.has(host)) continue;
    element(keys.element('rebar', rebar.id), [host, bar, ...[start, end].flatMap((hook) => hook ? [hook.type] : [])], rebar, (key, resolve) => {
      const made = (hook: typeof start) => hook && { type: resolve(hook.type), orientation: hook.orientation };
      return [{ type: 'rebar.create', key, data: {
        host: resolve(host), barType: resolve(bar), style: rebar.style === 'tie' ? 'stirrupTie' : 'standard', curves: curvesOf(shapes.get(rebar.id)!.path), normal: unit(rebar.normal),
        ...(start ? { startHook: made(start)! } : {}), ...(end ? { endHook: made(end)! } : {}),
        layout: rebar.repeat ? { rule: 'numberWithSpacing', count: rebar.repeat.count, spacing: rebar.repeat.spacing } : { rule: 'single' },
        // Seen through the concrete in the 3D views, as it is checked there.
        views: { unobscured: true },
      } }];
    });
  }
  // The bill of each category, by item: its concrete, the masonry by its area, and the steel by size, kg as ALBA meters it.
  for (const schedule of SCHEDULES) add({ key: `schedule:${schedule.name}`, kind: 'element', signature: signature(schedule),
    build: () => [{ type: 'schedules.create', key: `schedule:${schedule.name}`, data: { ...schedule, itemize: false, grandTotal: true } }] });
  return [...items.values()];
}
