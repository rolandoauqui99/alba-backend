import { sectionParts, type CageSpecification, type ReinforcementLayout, type SectionPart, type SectionShape } from '@rolandoauqui99/masonry-design';
import type { ConfinementTask } from './confinementPlan.js';
import type { ConfinementElementRecord } from './ProjectDocument.js';

/**
 * A section and cage for one element, in mm, in the frame of its first wall; an L, a T or a cross with the rectangle of
 * each other wall joined to the first's.
 */
export interface ConfinementEdit { section: SectionShape; cage: CageSpecification }

/**
 * How an element is seen from one of the walls it serves: its section turned when that wall runs the other way; of an
 * L, a T or a cross, the rectangle that is that wall's own, by the order of the walls.
 */
export interface CageFrame { task: ConfinementTask; turned: boolean; part?: number }
type Frame = Pick<CageFrame, 'turned' | 'part'>;

/**
 * The cage of a laid-out design: its bar and tie, how many bars on each face and the hoop spacing at ends and middle.
 * A face along the depth counts its corners, which the layout keeps on the faces across, set in at the hoop's bend.
 */
export function cageOf(layout: ReinforcementLayout): CageSpecification {
  if (layout.specification) return layout.specification;
  const bars = layout.bars;
  const zones = layout.stirrup.zones, middle = zones.find((zone) => zone.id === 'middle') ?? zones[0];
  return {
    bar: bars[0]!.catalogId, widthBars: bars.filter((bar) => bar.face === 'top').length, depthBars: bars.filter((bar) => bar.face === 'right').length + 2,
    tie: layout.stirrup.catalogId, endSpacing: zones[0]?.spacing ?? 0, middleSpacing: middle?.spacing ?? 0,
  };
}

/** Which rectangle a wall sees as its own: none other than the first in a section that has only one. */
const ownPart = (frame: Frame, parts: number) => frame.part !== undefined && frame.part < parts ? frame.part : 0;
/** The rectangles of a section in a frame, the frame's own first: turned, a mirror of them, as the rules see it alike. */
function framedParts<T>(parts: readonly T[], frame: Frame, turn: (part: T) => T): T[] {
  const turned = frame.turned ? parts.map(turn) : [...parts], own = ownPart(frame, parts.length);
  return [turned[own]!, ...turned.filter((_, n) => n !== own)];
}
const turnPart = (p: SectionPart): SectionPart => ({ x: p.y, y: p.x, width: p.depth, depth: p.width });
type Counts = { widthBars: number; depthBars: number };
const turnCounts = (c: Counts): Counts => ({ widthBars: c.depthBars, depthBars: c.widthBars });
const countsOf = (cage: CageSpecification): Counts[] => [{ widthBars: cage.widthBars, depthBars: cage.depthBars }, ...(cage.joined ?? [])];
const withCounts = (cage: CageSpecification, [own, ...joined]: readonly Counts[]): CageSpecification => {
  const { joined: _old, ...rest } = cage;
  return { ...rest, widthBars: own!.widthBars, depthBars: own!.depthBars, ...(joined.length ? { joined } : {}) };
};

/** A section as one wall sees it: width across it, depth along it, centred on its own rectangle. */
export function sectionInFrame(section: SectionShape, frame: Frame): SectionShape {
  const [own, ...joined] = framedParts(sectionParts(section), frame, turnPart);
  return { width: own!.width, depth: own!.depth, ...(joined.length ? { joined: joined.map((p) => ({ ...p, x: p.x - own!.x, y: p.y - own!.y })) } : {}) };
}
/** The section and cage as one wall sees them. */
export function inFrame(edit: ConfinementEdit, frame: Frame): ConfinementEdit {
  if (!frame.turned && !ownPart(frame, sectionParts(edit.section).length)) return edit;
  return { section: sectionInFrame(edit.section, frame), cage: withCounts(edit.cage, framedParts(countsOf(edit.cage), frame, turnCounts)) };
}
/** A cage as one wall saw it, back in the frame of the first wall. */
export function cageOutOfFrame(cage: CageSpecification, frame: Frame): CageSpecification {
  const counts = countsOf(cage), own = ownPart(frame, counts.length), back = counts.slice(1);
  back.splice(own, 0, counts[0]!);
  return withCounts(cage, frame.turned ? back.map(turnCounts) : back);
}

/**
 * The element a task designs, whatever variant of it: "N1/M1X/edge" for "N1/M1X/edge/uncracked". An edit is kept
 * by element, so that it holds for every variant.
 */
export const elementKey = (taskId: string) => taskId.split('/').slice(0, 3).join('/');

/** The tasks of one element: all its variants, each with its own demands. */
export const elementFrames = (tasks: readonly ConfinementTask[], key: string): CageFrame[] =>
  tasks.filter((task) => task.configuration && elementKey(task.id) === key).map((task) => ({ task, turned: false }));

/** Key of the element common to the walls that meet at a column of a level. */
export const commonKey = (levelId: string, column: string) => `${levelId}/comun/${column}`;

/** A column common to two or more walls of a level: the designs made for each, and how each wall sees it. */
export interface CommonColumn { key: string; column: string; levelId: string; walls: readonly string[]; frames: readonly CageFrame[]; designs: readonly ConfinementElementRecord[] }

/** Whether two walls run the same way in the plan. */
const parallel = (a: ConfinementTask, b: ConfinementTask) => !a.axis || !b.axis || Math.abs(a.axis.x * b.axis.x + a.axis.y * b.axis.y) > 0.5;

/**
 * The columns where walls meet (E.070 26.1 a): every column of the plan that the column designs of two or more
 * walls of a level stand for. The first wall, by name, sets the frame the common element is described in.
 */
export function commonColumns(tasks: readonly ConfinementTask[], records: readonly ConfinementElementRecord[]): CommonColumn[] {
  const columnTasks = tasks.filter((task) => task.kind === 'column' && task.configuration && task.columns?.length);
  const found = new Map<string, ConfinementTask[]>();
  for (const task of columnTasks) for (const column of task.columns!) {
    const key = commonKey(task.levelId, column);
    found.set(key, [...found.get(key) ?? [], task]);
  }
  return [...found].flatMap(([key, serving]) => {
    // One design per wall: a wall whose design was split by cracking regime serves through each of its variants.
    const walls = [...new Set(serving.map((task) => task.wallId))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    if (walls.length < 2) return [];
    const first = serving.find((task) => task.wallId === walls[0])!;
    const designs = serving.map((task) => records.find((record) => record.id === task.id)).filter((record): record is ConfinementElementRecord => !!record);
    return [{ key, column: key.slice(key.lastIndexOf('/') + 1), levelId: first.levelId, walls, frames: serving.map((task) => ({ task, turned: !parallel(task, first), part: walls.indexOf(task.wallId) })), designs }];
  }).sort((a, b) => a.key.localeCompare(b.key, undefined, { numeric: true }));
}

/** Each wall's verified design in the frame of the first wall; none while any wall lacks one. */
function framedDesigns(common: CommonColumn) {
  const frames = common.frames.map((frame) => ({ frame, record: common.designs.find((record) => record.id === frame.task.id) }));
  if (frames.some(({ record }) => record?.status !== 'VERIFIED' || !record.section || !record.cage)) return null;
  return frames.map(({ frame, record }) => ({ record: record!, edit: inFrame({ section: record!.section!, cage: record!.cage! }, { turned: frame.turned }) }));
}
/**
 * DEPURACIÓN, provisional: of the walls of a common column, those whose own design at it is missing or does not hold,
 * each with why, to find which one keeps the common column waiting. Taken away once the reasons are clear.
 */
export function missingDesigns(common: CommonColumn): string[] {
  return common.frames.flatMap((frame) => {
    const record = common.designs.find((item) => item.id === frame.task.id);
    if (!record) return [`${frame.task.wallId}: sin diseño de su columna`];
    if (record.status === 'VERIFIED') return record.section && record.cage ? [] : [`${frame.task.wallId}: su diseño no guardó sección`];
    const state = record.status === 'REJECTED' ? 'sin solución' : 'incompleto';
    return [`${frame.task.wallId} ${state}${record.message ? ` (${record.message.replace(/\.$/, '')})` : ''}`];
  });
}
const envelope = (seen: readonly { edit: ConfinementEdit }[]) => ({ width: Math.max(...seen.map(({ edit }) => edit.section.width)), depth: Math.max(...seen.map(({ edit }) => edit.section.depth)) });

/**
 * The section of the element common to the walls (E.070 26.1 a): along each direction of the plan, the larger size
 * any wall's own design asks. None while any wall lacks its design.
 */
export function commonSection(common: CommonColumn): ConfinementEdit['section'] | null {
  const seen = framedDesigns(common);
  return seen && envelope(seen);
}

/**
 * E.070 26.1 a: the element common to the walls is the larger of their independent designs in each of its parts.
 * The section takes, along each direction of the plan, the larger size any wall asks; the vertical steel is that of
 * the design with more of it; the hoops, the larger bar at the closer spacing. Null while any wall lacks a design.
 */
export function adoptedElement(common: CommonColumn, bars: readonly { id: string; diameter: number }[]): ConfinementEdit | null {
  const seen = framedDesigns(common);
  if (!seen) return null;
  const steel = [...seen].sort((a, b) => (b.record.steelArea ?? 0) - (a.record.steelArea ?? 0))[0]!.edit.cage;
  const diameter = (id: string) => bars.find((bar) => bar.id === id)?.diameter ?? 0;
  const tie = [...seen].sort((a, b) => diameter(b.edit.cage.tie) - diameter(a.edit.cage.tie))[0]!.edit.cage.tie;
  return {
    section: envelope(seen),
    cage: { ...steel, tie, endSpacing: Math.min(...seen.map(({ edit }) => edit.cage.endSpacing)), middleSpacing: Math.min(...seen.map(({ edit }) => edit.cage.middleSpacing)) },
  };
}
