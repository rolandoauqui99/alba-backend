import { PolygonOps } from '@app-alba/analysis-core/analysis/PolygonOps';
import { sectionArea, sectionParts, type SectionShape } from '@rolandoauqui99/masonry-design';
import { sectionInFrame } from './confinementCage.js';
import { confinementCriteria } from './confinementCriteria.js';
import { barsText, columnStart, stirrupNotation, type ConfinementDetail } from './confinementDetail.js';
import { fromDesign, modelDetail, toDesign } from './designUnits.js';
import { hoopLines, hoopsOf } from './hoopGeometry.js';
import { CONFINEMENT_KINDS, governing, isCommon } from './confinementResults.js';
import { measured, planObjects, sameTag } from './geometry.js';
import type { ConfinementElementRecord, ProjectSettings } from './ProjectDocument.js';

/**
 * Where the designs of step 8 stand in the plan, whatever draws them: the plan and the model on screen, and the
 * drawings sent to AutoCAD. In metres, in the plan's own coordinates.
 */

type Point = { x: number; y: number };
const centroid = (points: readonly Point[]): Point => ({ x: points.reduce((sum, p) => sum + p.x, 0) / points.length, y: points.reduce((sum, p) => sum + p.y, 0) / points.length });

/** One designed element type: every element of the same section and reinforcement takes the same code. */
export interface ConfinementType { code: string; kind: 'column' | 'solera' | 'lintel'; detail: ConfinementDetail; records: readonly ConfinementElementRecord[]; shape?: JointShape }
/** A column where walls cross, cast as one: an L, a T or a cross. */
export type JointShape = 'L' | 'T' | '+';

/** A column common to walls that meet is a column like any other once designed. */
const kindOf = (record: ConfinementElementRecord) => isCommon(record) ? 'column' : record.kind;
const signature = (record: ConfinementElementRecord) => { const d = record.detail!; return JSON.stringify([kindOf(record), record.shape ?? '', d.section, barsText(d.bars), d.stirrup.catalogId, stirrupNotation(d.stirrup.positions, d.length, d.stirrup.zones)]); };
/** Whether two designs are the same type: the same section and reinforcement. */
export const sameDesign = (a: ConfinementElementRecord, b: ConfinementElementRecord) => !!a.detail && !!b.detail && signature(a) === signature(b);

/** Codes C-1, C-2… for columns, S-1… for soleras and D-1… for lintels, in order of size, from the designs that have one. */
const KIND_ORDER = ['column', 'solera', 'lintel'];
export function confinementTypes(records: readonly ConfinementElementRecord[]): ConfinementType[] {
  const designed = records.filter((record) => record.status === 'VERIFIED' && record.detail && KIND_ORDER.includes(kindOf(record)));
  const groups = new Map<string, ConfinementElementRecord[]>();
  for (const record of designed) groups.set(signature(record), [...(groups.get(signature(record)) ?? []), record]);
  const area = (detail: ConfinementDetail) => sectionArea(detail.section);
  const ordered = [...groups.values()].sort((a, b) => KIND_ORDER.indexOf(kindOf(a[0]!)) - KIND_ORDER.indexOf(kindOf(b[0]!)) || area(a[0]!.detail!) - area(b[0]!.detail!) || (a[0]!.steelArea ?? 0) - (b[0]!.steelArea ?? 0));
  const count = new Map<string, number>();
  return ordered.map((group) => {
    const first = group[0]!, kind = kindOf(first) as ConfinementType['kind'], prefix = kind === 'solera' ? 'S' : kind === 'lintel' ? 'D' : first.shape ? `C${first.shape === '+' ? 'X' : first.shape}` : 'C';
    count.set(prefix, (count.get(prefix) ?? 0) + 1);
    return { code: `${prefix}-${count.get(prefix)}`, kind, detail: first.detail!, records: group, ...(first.shape ? { shape: first.shape } : {}) };
  });
}
/** The code of a design among the types: none without a design. */
export const codeOf = (types: readonly ConfinementType[], record: ConfinementElementRecord) => record.detail ? types.find((type) => sameDesign(type.records[0]!, record))?.code : undefined;
/** The design of the end columns of a wall, as the plan names it. */
const isEnd = (record: ConfinementElementRecord) => CONFINEMENT_KINDS.find((kind) => kind.key === 'edge')!.match(record);

/** What the layout reads of the plan: each wall with its axis, each column where it stands. */
export interface ConfinementPlan { walls: readonly { name: string; points: readonly Point[]; axis: Point }[]; columns: readonly { name: string; points: readonly Point[] }[]; lintels?: readonly { name: string; points: readonly Point[] }[] }
/** The walls and confinement columns of the plan, as the layout reads them. */
export function confinementPlanOf(settings: ProjectSettings): ConfinementPlan {
  const all = planObjects(settings), known = plansByObjects.get(all);
  if (known) return known;
  const objects = all.filter((object) => !object.excluded);
  const built: ConfinementPlan = {
    walls: objects.filter((object) => object.category === 'wall').flatMap((object) => { const axis = measured(object)?.axis; return axis ? [{ name: object.name, points: object.points, axis }] : []; }),
    columns: objects.filter((object) => object.category === 'column').map((object) => ({ name: object.name, points: object.points })),
    lintels: objects.filter((object) => object.category === 'lintel').map((object) => ({ name: object.name, points: object.points })),
  };
  // The same plan as the last one is that one: what was laid out on it stays laid out, whatever else of the project changed.
  const key = JSON.stringify(built), plan = lastPlan?.key === key ? lastPlan.plan : built;
  lastPlan = { key, plan }; plansByObjects.set(all, plan);
  return plan;
}
const plansByObjects = new WeakMap<object, ConfinementPlan>();
let lastPlan: { key: string; plan: ConfinementPlan } | undefined;

/** The types of a set of designs, worked out once for it. */
const typesByRecords = new WeakMap<readonly ConfinementElementRecord[], ConfinementType[]>();
export function confinementTypesOf(records: readonly ConfinementElementRecord[]): ConfinementType[] {
  const known = typesByRecords.get(records);
  if (known) return known;
  const types = confinementTypes(records);
  typesByRecords.set(records, types);
  return types;
}
/** The layout of one storey of a set of designs on a plan, worked out once for them; the codes those of the whole set. */
const layoutsByPlan = new WeakMap<ConfinementPlan, WeakMap<readonly ConfinementElementRecord[], Map<string, ConfinementLayout>>>();
export function storeyLayout(plan: ConfinementPlan, records: readonly ConfinementElementRecord[], levelId: string): ConfinementLayout {
  let byRecords = layoutsByPlan.get(plan);
  if (!byRecords) { byRecords = new WeakMap(); layoutsByPlan.set(plan, byRecords); }
  let byLevel = byRecords.get(records);
  if (!byLevel) { byLevel = new Map(); byRecords.set(records, byLevel); }
  const known = byLevel.get(levelId);
  if (known) return known;
  const layout = confinementLayout(plan, records.filter((record) => record.levelId === levelId), confinementTypesOf(records));
  byLevel.set(levelId, layout);
  return layout;
}

/** A designed column where it stands in the plan: its centre, the way of its wall, its half sizes and its outline. */
export interface PlacedColumn { middle: Point; axis: Point; across: Point; along: number; wide: number; outline: readonly Point[] }

const placed = (middle: Point, axis: Point, along: number, wide: number): PlacedColumn => {
  const across = { x: -axis.y, y: axis.x };
  const corner = (s: number, t: number) => ({ x: middle.x + axis.x * along * s + across.x * wide * t, y: middle.y + axis.y * along * s + across.y * wide * t });
  return { middle, axis, across, along, wide, outline: [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)] };
};
/** Where the walls of the plan gather: what tells the inside of the building from its outside. */
const insideOf = (plan: ConfinementPlan): Point | undefined => { const points = plan.walls.flatMap((wall) => wall.points); return points.length ? centroid(points) : undefined; };
/**
 * Where a section `width` wide lies across its wall, along the wall's normal: from the wall's outer face inward, so
 * that nothing wider than the wall stands out of the building; centred on a wall with no side nearer the inside.
 */
function acrossBand(plan: ConfinementPlan, wall: ConfinementPlan['walls'][number], width: number): readonly [number, number] {
  const normal = { x: -wall.axis.y, y: wall.axis.x }, at = (p: Point) => p.x * normal.x + p.y * normal.y;
  const sides = wall.points.map(at), from = Math.min(...sides), to = Math.max(...sides), middle = (from + to) / 2, inside = insideOf(plan);
  const way = inside ? Math.sign(at(inside) - middle) : 0;
  return way > 0 ? [from, from + width] : way < 0 ? [to - width, to] : [middle - width / 2, middle + width / 2];
}
/** A point from its place along a wall and across it. */
const pointAt = (axis: Point, along: number, normal: Point, across: number): Point => ({ x: axis.x * along + normal.x * across, y: axis.y * along + normal.y * across });

/**
 * Where a column's design stands: along its wall an end column closes it, flush with the end rather than centred on
 * the column drawn in the plan, and an interior one stays centred on it; across, from the wall's outer face inward.
 * The end is the wall's, or the drawn column's where it stands out past the wall: under a lintel that crosses there, so
 * the column covers it from its outer face.
 */
export function placedColumn(plan: ConfinementPlan, column: ConfinementPlan['columns'][number], record: ConfinementElementRecord): PlacedColumn | undefined {
  const detail = record.detail;
  if (!detail) return undefined;
  const wall = plan.walls.find((item) => sameTag(item.name, record.wallId)), axis = wall?.axis ?? { x: 1, y: 0 }, normal = { x: -axis.y, y: axis.x }, drawn = centroid(column.points);
  const along = fromDesign(detail.section.depth, 'length') / 2, wide = fromDesign(detail.section.width, 'length') / 2;
  const lengthwise = (p: Point) => p.x * axis.x + p.y * axis.y, reach = wall ? [...wall.points, ...column.points].map(lengthwise) : [], ends = wall ? [Math.min(...reach), Math.max(...reach)] as const : undefined;
  const s = ends ? ends[0] + columnStart(lengthwise(drawn) - ends[0], 2 * along, ends[1] - ends[0], isEnd(record)) + along : lengthwise(drawn);
  const band = wall ? acrossBand(plan, wall, 2 * wide) : undefined, t = band ? (band[0] + band[1]) / 2 : drawn.x * normal.x + drawn.y * normal.y;
  return placed(pointAt(axis, s, normal, t), axis, along, wide);
}

/** A rectangle of the plan, square to it, in metres. */
interface Box { x0: number; x1: number; y0: number; y1: number }
/**
 * How large one wall's rectangle of a joint is, in the units of the designs: across, its width; along, its depth, the whole of it, or, past
 * the block, as far as a wall's own design reaches beyond the joint.
 */
export interface JointSize { wallId: string; width: number; depth: number; past?: boolean }

/**
 * The rectangles of a column where walls cross, one along each wall, all from the walls' outer faces inward: across,
 * each wall's band at its width; along, from the outer face of the block where the bands meet for a wall that ends
 * there, or centred on the block for one that runs on past it, never short of the block; faces a few centimetres apart
 * made one. Walls that do not run square to the plan give none, nor does a rectangle that lies within another as
 * drawn: that column is a rectangle.
 */
function jointBoxes(plan: ConfinementPlan, sizes: readonly JointSize[]) {
  const items = sizes.flatMap((size) => {
    const wall = plan.walls.find((item) => sameTag(item.name, size.wallId));
    if (!wall || Math.min(Math.abs(wall.axis.x), Math.abs(wall.axis.y)) > 1e-6) return [];
    const normal = { x: -wall.axis.y, y: wall.axis.x }, band = acrossBand(plan, wall, fromDesign(size.width, 'length'));
    // The band in the plan's own coordinate across the wall: y for a wall along x, x for one along y.
    const sign = Math.abs(normal.y) > .5 ? Math.sign(normal.y) : Math.sign(normal.x);
    return [{ size, wall, plain: [Math.min(band[0] * sign, band[1] * sign), Math.max(band[0] * sign, band[1] * sign)] as const, alongX: Math.abs(wall.axis.x) > .5 }];
  });
  const ys = items.filter((item) => item.alongX).map((item) => item.plain), xs = items.filter((item) => !item.alongX).map((item) => item.plain);
  if (items.length !== sizes.length || !ys.length || !xs.length) return undefined;
  const block: Box = { x0: Math.min(...xs.map(([p]) => p)), x1: Math.max(...xs.map(([, q]) => q)), y0: Math.min(...ys.map(([p]) => p)), y1: Math.max(...ys.map(([, q]) => q)) };
  const boxes = items.map(({ size, wall, plain, alongX }): { wallId: string; axis: Point; box: Box } => {
    const [from, to] = alongX ? [block.x0, block.x1] : [block.y0, block.y1];
    const ends = wall.points.map((p) => alongX ? p.x : p.y), first = Math.min(...ends), last = Math.max(...ends), tolerance = 1e-6;
    // A wall ends at the joint when the block reaches one of its ends; it runs on the way its body lies.
    const end = from <= first + tolerance || to >= last - tolerance, onward = (first + last) / 2 > (from + to) / 2;
    const depth = fromDesign(size.depth, 'length'), length = end && size.past ? to - from + depth : Math.max(depth, to - from);
    const [p, q] = !end ? [(from + to) / 2 - length / 2, (from + to) / 2 + length / 2] : onward ? [from, from + length] : [to - length, to];
    return { wallId: size.wallId, axis: wall.axis, box: alongX ? { x0: p, x1: q, y0: plain[0], y1: plain[1] } : { x0: plain[0], x1: plain[1], y0: p, y1: q } };
  });
  // One already within another is a rectangle column. One that the alignment puts within another stays: the hoops of
  // both go round the block, their bars where they meet one.
  const within = (a: Box, b: Box) => a.x0 >= b.x0 - 1e-6 && a.x1 <= b.x1 + 1e-6 && a.y0 >= b.y0 - 1e-6 && a.y1 <= b.y1 + 1e-6;
  if (boxes.some((a, n) => boxes.some((b, m) => n !== m && within(a.box, b.box)))) return undefined;
  return alignedBoxes(boxes);
}

/**
 * Faces of the rectangles of a joint this close are one face, at the outer of them (E.070 26.1 a, the larger of the
 * sections): a few centimetres apart, the corner bars of each rectangle would leave less than the clear spacing
 * E.060 7.6.3 asks between them.
 */
const ALIGN = 75;
function alignedBoxes<T extends { box: Box }>(boxes: readonly T[]): T[] {
  const gap = fromDesign(ALIGN, 'length'), aligned = boxes.map((item) => ({ ...item, box: { ...item.box } }));
  for (const [low, high] of [['x0', 'x1'], ['y0', 'y1']] as const) for (const a of aligned) for (const b of aligned) {
    if (a === b) continue;
    if (a.box[low] !== b.box[low] && Math.abs(a.box[low] - b.box[low]) < gap) a.box[low] = b.box[low] = Math.min(a.box[low], b.box[low]);
    if (a.box[high] !== b.box[high] && Math.abs(a.box[high] - b.box[high]) < gap) a.box[high] = b.box[high] = Math.max(a.box[high], b.box[high]);
  }
  return aligned;
}


/** A joint as one element: its section in the frame of the first wall, where that wall's rectangle stands, its outline. */
export interface Joint { section: SectionShape; placed: PlacedColumn; outline: readonly (readonly Point[])[] }
/** A length of the plan as a design's section takes it, to a tenth of the designs' unit. */
const tenth = (length: number) => Math.round(toDesign(length, 'length') * 10) / 10;
/** A joint from the size of each wall's rectangle, the first wall's first. */
export function jointOf(plan: ConfinementPlan, sizes: readonly JointSize[]): Joint | undefined {
  const boxes = jointBoxes(plan, sizes);
  if (!boxes) return undefined;
  const middle = (box: Box) => ({ x: (box.x0 + box.x1) / 2, y: (box.y0 + box.y1) / 2 }), [own] = boxes, axis = own!.axis, across = { x: -axis.y, y: axis.x };
  const origin = middle(own!.box);
  const part = (box: Box) => {
    const c = middle(box), d = { x: c.x - origin.x, y: c.y - origin.y }, sx = box.x1 - box.x0, sy = box.y1 - box.y0;
    return { x: tenth(d.x * across.x + d.y * across.y), y: tenth(d.x * axis.x + d.y * axis.y),
      width: tenth(Math.abs(across.x) * sx + Math.abs(across.y) * sy), depth: tenth(Math.abs(axis.x) * sx + Math.abs(axis.y) * sy) };
  };
  const [first, ...joined] = boxes.map(({ box }) => part(box));
  const ring = (box: Box) => [{ x: box.x0, y: box.y0 }, { x: box.x1, y: box.y0 }, { x: box.x1, y: box.y1 }, { x: box.x0, y: box.y1 }];
  return { section: { width: first!.width, depth: first!.depth, joined }, placed: placed(origin, axis, fromDesign(first!.depth, 'length') / 2, fromDesign(first!.width, 'length') / 2), outline: outlineOf(boxes.map(({ box }) => ring(box))) };
}
/** Whether two walls of the plan run the same way. */
const parallelWalls = (plan: ConfinementPlan, a: string, b: string) => {
  const axis = (name: string) => plan.walls.find((wall) => sameTag(wall.name, name))?.axis;
  const p = axis(a), q = axis(b);
  return !p || !q || Math.abs(p.x * q.x + p.y * q.y) > .5;
};
/** How long a column runs along one of the walls it serves, in the units of the designs: of an L or a T, that wall's rectangle. */
export function lengthAlong(record: ConfinementElementRecord, wallId: string): number | undefined {
  const section = record.detail?.section ?? record.section;
  if (!section) return undefined;
  const part = Math.max(0, (record.walls ?? []).findIndex((wall) => sameTag(wall, wallId)));
  return sectionInFrame(section, { turned: !!record.turned?.some((wall) => sameTag(wall, wallId)), part }).depth;
}

/**
 * The joint walls crossing at a column are designed as, an L, a T or a cross: the block where they meet, and along
 * each wall its own verified design, past the block for a wall that ends there; none while a wall lacks one, or where
 * the walls do not run square to the plan.
 */
export function commonJoint(plan: ConfinementPlan, common: { walls: readonly string[]; designs: readonly ConfinementElementRecord[] }): SectionShape | undefined {
  const sizes = common.walls.map((wallId): JointSize | undefined => {
    const own = governing(common.designs.filter((record) => record.wallId === wallId));
    return own?.status === 'VERIFIED' && own.section ? { wallId, width: own.section.width, depth: own.section.depth, past: true } : undefined;
  });
  return sizes.every((size): size is JointSize => !!size) ? jointOf(plan, sizes)?.section : undefined;
}

/** How the criteria have walls that cross designed: an L, a T or a cross as one, or a rectangle when they say so. */
export function confinementJoints(settings: ProjectSettings): ((common: { walls: readonly string[]; designs: readonly ConfinementElementRecord[] }) => SectionShape | undefined) | undefined {
  if (confinementCriteria(settings).intersections !== 'legs') return undefined;
  const plan = confinementPlanOf(settings);
  return (common) => commonJoint(plan, common);
}

/** Where a joint designed as one stands: each wall's rectangle as its section gives it. */
export function placedJoint(plan: ConfinementPlan, record: ConfinementElementRecord): Joint | undefined {
  const section = record.detail?.section ?? record.section, walls = record.walls ?? [];
  if (!section?.joined?.length || walls.length !== sectionParts(section).length) return undefined;
  return jointOf(plan, walls.map((wallId, part) => {
    const own = sectionInFrame(section, { turned: !parallelWalls(plan, walls[0]!, wallId), part });
    return { wallId, width: own.width, depth: own.depth };
  }));
}

/** Where a column's code goes: beside it, across its wall, `gap` past its face. */
export const labelPoint = ({ middle, across, wide }: PlacedColumn, gap: number) => ({ x: middle.x + across.x * (wide + gap), y: middle.y + across.y * (wide + gap) });
/** A point of a design's section, across and along its wall in the units of the model, where it lies in the plan. */
export const inPlan = ({ middle, axis, across }: PlacedColumn, x: number, y: number) => ({ x: middle.x + across.x * x + axis.x * y, y: middle.y + across.y * x + axis.y * y });

/** Outlines as one, each ring open: a closed polyline or path closes itself. */
export const outlineOf = (rings: Point[][]) => PolygonOps.unionAll(rings).map((ring) => { const [a, b] = [ring[0]!, ring.at(-1)!]; return ring.length > 3 && a.x === b.x && a.y === b.y ? ring.slice(0, -1) : ring; });

export const shapeName = (shape: JointShape) => shape === '+' ? 'En cruz' : `En ${shape}`;

/**
 * The section of a joint at true size, in metres, centred on the origin and turned as it stands in the plan: its
 * outline as one, the hoop of each of its rectangles with its hooks, every bar, and its extent.
 */
export interface BuiltSectionDrawing {
  rings: readonly (readonly Point[])[];
  hoops: readonly (readonly Point[])[];
  hooks: readonly (readonly Point[])[];
  bars: readonly { x: number; y: number; radius: number; catalogId: string }[];
  box: { minX: number; maxX: number; minY: number; maxY: number };
  /** The design it draws, as the design keeps it: what its notes are written from. */
  detail: ConfinementDetail;
}
export function builtSectionDrawing(plan: ConfinementPlan, record: ConfinementElementRecord): BuiltSectionDrawing | undefined {
  const joint = placedJoint(plan, record), kept = record.detail, detail = kept && modelDetail(kept);
  if (!joint || !kept || !detail) return undefined;
  const all = joint.outline.flat(), xs = all.map((p) => p.x), ys = all.map((p) => p.y), centre = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
  const at = (x: number, y: number) => { const p = inPlan(joint.placed, x, y); return { x: p.x - centre.x, y: p.y - centre.y }; };
  const shapes = hoopsOf(detail.stirrup).map((hoop) => hoopLines(hoop));
  return {
    rings: joint.outline.map((ring) => ring.map((p) => ({ x: p.x - centre.x, y: p.y - centre.y }))),
    hoops: shapes.filter((shape) => shape.loop.length).map((shape) => shape.loop.map(([x, y]) => at(x, y))),
    hooks: shapes.flatMap((shape) => shape.hooks.map((hook) => hook.map(([x, y]) => at(x, y)))),
    bars: detail.bars.map((bar) => ({ ...at(bar.x, bar.y), radius: bar.diameter / 2, catalogId: bar.catalogId })),
    box: { minX: Math.min(...xs) - centre.x, maxX: Math.max(...xs) - centre.x, minY: Math.min(...ys) - centre.y, maxY: Math.max(...ys) - centre.y }, detail: kept,
  };
}

/** An element of step 8 by what it is, wherever it is picked: a column or a lintel of the plan, or the solera of a wall. */
export type ConfinementElementRef = { levelId: string } & ({ column: string } | { solera: string } | { lintel: string } | { foundation: string });

/** A column of the plan as it is built: its final design, whatever it was found from, with its code and the walls it confines. */
export interface FinalColumn { name: string; levelId: string; record: ConfinementElementRecord; walls: readonly string[]; code?: string }
/** A solera as it is built, along its wall. */
export interface FinalSolera { wallId: string; levelId: string; record: ConfinementElementRecord; code?: string }
/** A wall's foundation as it is built. */
export interface FinalFoundation { wallId: string; levelId: string; record: ConfinementElementRecord; code?: string }
/** A lintel as it is built, between the walls at its ends. */
export interface FinalLintel { name: string; levelId: string; record: ConfinementElementRecord; walls: readonly string[]; code?: string }

/**
 * What is built: every column once, by the element common to the walls it confines (E.070 26.1 a), an L or a T cast
 * as one among them, or else by its wall's own design; every solera once. The designs of each wall and their variants are what
 * these are found from, not what is built.
 */
export function finalDesigns(records: readonly ConfinementElementRecord[], types: readonly ConfinementType[]): { columns: FinalColumn[]; soleras: FinalSolera[]; lintels: FinalLintel[]; foundations: FinalFoundation[] } {
  const verifiedCode = (record: ConfinementElementRecord) => { const code = codeOf(types, record); return code && record.status === 'VERIFIED' ? { code } : {}; };
  const soleras = records.filter((item) => item.kind === 'solera').map((record): FinalSolera => ({ wallId: record.wallId, levelId: record.levelId, record, ...verifiedCode(record) }));
  const lintels = records.filter((item) => item.kind === 'lintel' && item.lintel).map((record): FinalLintel => ({ name: record.lintel!, levelId: record.levelId, record, walls: record.walls ?? [record.wallId], ...verifiedCode(record) }));
  const groups = new Map<string, ConfinementElementRecord[]>();
  for (const record of records.filter((item) => item.kind === 'column')) for (const name of record.columns ?? []) { const key = `${record.levelId}/${name}`; groups.set(key, [...(groups.get(key) ?? []), record]); }
  const commons = records.filter(isCommon);
  const columns = [...groups].flatMap(([key, candidates]): FinalColumn[] => {
    const levelId = key.slice(0, key.indexOf('/')), name = key.slice(key.indexOf('/') + 1);
    const common = commons.filter((record) => record.levelId === levelId && record.columns?.[0] === name);
    const record = common.length ? governing(common) : governing(candidates);
    if (!record) return [];
    const code = codeOf(types, record);
    const walls = record.walls ?? [...new Set(candidates.map((item) => item.wallId))];
    return [{ name, levelId, record, walls, ...(code && record.status === 'VERIFIED' ? { code } : {}) }];
  });
  const foundations = records.filter((item) => item.kind === 'footing').map((record): FinalFoundation => ({ wallId: record.wallId, levelId: record.levelId, record }));
  return { columns, soleras, lintels, foundations };
}

/** A column of the plan as designed: its outline (an L or a T as one), where its own rectangle stands, its code and its result. */
export interface DesignedColumn extends FinalColumn { placed?: PlacedColumn; outline: readonly (readonly Point[])[]; drawn: readonly Point[] }
/** A lintel as designed: where it is drawn in the plan. */
export interface DesignedLintel extends FinalLintel { outline: readonly Point[] }
/** A solera as designed: the pieces of its band along the wall that the columns leave. */
export interface DesignedSolera extends FinalSolera { pieces: readonly (readonly Point[])[]; axis: Point }
/** The masonry of a wall: what of it the columns leave. */
export interface DesignedMasonry { wallId: string; pieces: readonly (readonly Point[])[] }
export interface ConfinementLayout { columns: DesignedColumn[]; soleras: DesignedSolera[]; lintels: DesignedLintel[]; masonry: DesignedMasonry[] }

/** A ring without its closing vertex: a closed polyline or path closes itself. */
const open = (ring: readonly Point[]) => { const [a, b] = [ring[0]!, ring.at(-1)!]; return ring.length > 3 && a.x === b.x && a.y === b.y ? ring.slice(0, -1) : [...ring]; };

/** What is left of an outline once the columns are taken out of it: every place belongs to one element only. */
export function withoutColumns(outline: readonly Point[], columns: readonly DesignedColumn[]): Point[][] {
  const taken = columns.flatMap((column) => column.outline.map((ring) => [...ring]));
  return PolygonOps.difference([...outline], taken).map(open).filter((ring) => ring.length >= 3);
}

/**
 * The designs of a level where they stand, none over another: every column once, at its designed size and with its
 * code, an L or a T as one outline; every solera along its wall, at its designed width from the wall's outer face,
 * between the columns; and the masonry of every wall between them.
 */
export function confinementLayout(plan: ConfinementPlan, records: readonly ConfinementElementRecord[], types: readonly ConfinementType[]): ConfinementLayout {
  const final = finalDesigns(records, types);
  const columns = final.columns.flatMap((item): DesignedColumn[] => {
    const column = plan.columns.find((candidate) => candidate.name === item.name);
    if (!column) return [];
    // An L or a T as one outline, where its walls' rectangles stand.
    const joint = item.record.shape ? placedJoint(plan, item.record) : undefined, placed = joint?.placed ?? placedColumn(plan, column, item.record);
    return [{ ...item, ...(placed ? { placed } : {}), outline: joint?.outline ?? (placed ? [placed.outline] : []), drawn: column.points }];
  });
  const soleras = final.soleras.flatMap((item): DesignedSolera[] => {
    const wall = plan.walls.find((candidate) => sameTag(candidate.name, item.wallId));
    if (!wall) return [];
    const width = item.record.detail?.section.width;
    const band = width ? soleraBand(plan, wall, fromDesign(width, 'length')) : wall.points;
    return [{ ...item, wallId: wall.name, axis: wall.axis, pieces: withoutColumns(band, columns.filter((column) => column.levelId === item.levelId)) }];
  });
  const masonry = plan.walls.map((wall): DesignedMasonry => ({ wallId: wall.name, pieces: withoutColumns(wall.points, columns) }));
  const lintels = final.lintels.flatMap((item): DesignedLintel[] => { const drawn = plan.lintels?.find((lintel) => lintel.name === item.name); return drawn ? [{ ...item, outline: drawn.points }] : []; });
  return { columns, soleras, lintels, masonry };
}

/** A solera's band: its wall from end to end, at the solera's width from the wall's outer face inward. */
export function soleraBand(plan: ConfinementPlan, wall: ConfinementPlan['walls'][number], width: number): Point[] {
  const axis = wall.axis, normal = { x: -axis.y, y: axis.x }, lengthwise = (p: Point) => p.x * axis.x + p.y * axis.y;
  const ends = wall.points.map(lengthwise), from = Math.min(...ends), to = Math.max(...ends), [a, b] = acrossBand(plan, wall, width);
  return [pointAt(axis, from, normal, a), pointAt(axis, to, normal, a), pointAt(axis, to, normal, b), pointAt(axis, from, normal, b)];
}
