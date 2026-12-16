import { measured, sameTag, type PlanObject } from '../geometry.js';
import { boxOf, touches } from '../wallJunctions.js';
import type { baseRows } from './wallBases.js';

type Row = ReturnType<typeof baseRows>[number];

/** A wall of a strip: its row, and where its centre stands from the centre of the strip, along it. */
export interface StripMember { row: Row; offset: number }
/**
 * A strip footing as it is built: one footing along an axis, under the walls in line on it and under the columns,
 * doors and windows between them, its sobrecimiento interrupted at the doors but not the footing.
 */
export interface Strip { walls: readonly string[]; members: readonly StripMember[]; length: number; /** Its ends in the plan, on its axis. */ from: { x: number; y: number }; to: { x: number; y: number } }

/** Two walls are on one axis when their centre lines are this close across them, besides half the thicker one. */
const IN_LINE = 0.02;

/**
 * The strips of the first storey: walls of one direction on one axis, joined by what runs on the axis between them,
 * each touching the next: walls in line, lintels over doors and windows, columns, and walls across, whose footings the
 * strip crosses. A wall alone on its axis has no strip here: it is founded on its own footing with those of the walls
 * across it. Each strip runs from the first end of what joins its walls to the last.
 */
export function wallStrips(walls: readonly PlanObject[], columns: readonly PlanObject[], lintels: readonly PlanObject[], rows: readonly Row[]): Map<string, Strip> {
  return axisLines(walls, columns, lintels, rows, false);
}

/**
 * Every footing line of the first storey, as a strip: those of walls in line, and those of a wall alone on its axis whose
 * footing runs on past it, under a door or a window, to a wall across. What a foundation beam can tie a wall's end to.
 */
export function footingLines(walls: readonly PlanObject[], columns: readonly PlanObject[], lintels: readonly PlanObject[], rows: readonly Row[]): readonly Strip[] {
  return [...new Set(axisLines(walls, columns, lintels, rows, true).values())];
}

function axisLines(walls: readonly PlanObject[], columns: readonly PlanObject[], lintels: readonly PlanObject[], rows: readonly Row[], alone: boolean): Map<string, Strip> {
  const own = walls.flatMap((wall) => { const row = rows.find((item) => sameTag(item.tag, wall.name)), measure = measured(wall); return row && measure ? [{ wall, row, measure }] : []; });
  const strips = new Map<string, Strip>(), done = new Set<string>();
  for (const first of own) {
    if (done.has(first.wall.handle)) continue;
    const axis = first.measure.axis, normal = { x: -axis.y, y: axis.x };
    const across = (point: { x: number; y: number }) => point.x * normal.x + point.y * normal.y, along = (point: { x: number; y: number }) => point.x * axis.x + point.y * axis.y;
    const line = across(first.measure.center);
    const parallel = (object: PlanObject) => { const m = measured(object); return !!m && Math.abs(m.axis.x * axis.x + m.axis.y * axis.y) > 0.99; };
    // On the axis: walls and lintels the same way, centred on it; columns and walls across that the axis passes through.
    const centredOn = (object: PlanObject) => { const m = measured(object)!; return Math.abs(across(m.center) - line) <= Math.max(m.thickness, first.measure.thickness) / 2 + IN_LINE; };
    const crossedBy = (object: PlanObject) => { const sides = object.points.map(across); return Math.min(...sides) <= line + IN_LINE && Math.max(...sides) >= line - IN_LINE; };
    const pieces = [
      ...walls.filter((wall) => parallel(wall) ? centredOn(wall) : !!measured(wall) && crossedBy(wall)),
      ...lintels.filter((lintel) => parallel(lintel) && centredOn(lintel)), ...columns.filter(crossedBy),
    ];
    // From the first wall, what touches what it has reached, piece by piece.
    const reached = new Set<PlanObject>([first.wall]);
    for (let grown = true; grown;) {
      grown = false;
      for (const piece of pieces) if (!reached.has(piece) && [...reached].some((other) => touches(boxOf(other), boxOf(piece)))) { reached.add(piece); grown = true; }
    }
    const group = own.filter((item) => reached.has(item.wall) && parallel(item.wall) && centredOn(item.wall));
    group.forEach((item) => done.add(item.wall.handle));
    const ends = [...reached].flatMap((piece) => piece.points.map(along)), start = Math.min(...ends), end = Math.max(...ends), centre = (start + end) / 2;
    // A wall alone on its axis is founded on its own footing, with those of the walls across it; as a line, only where
    // its footing runs on past it.
    if (group.length < 2 && (!alone || end - start <= first.measure.length + 2 * IN_LINE)) continue;
    const point = (s: number) => ({ x: axis.x * s + normal.x * line, y: axis.y * s + normal.y * line });
    const strip: Strip = { walls: group.map((item) => item.row.tag), length: end - start, members: group.map((item) => ({ row: item.row, offset: along(item.measure.center) - centre })), from: point(start), to: point(end) };
    for (const item of group) strips.set(item.row.tag, strip);
  }
  return strips;
}

/**
 * The earthquake on a strip in each case: the moments of its walls together, and the moment their axial forces make
 * about its centre, all as magnitudes, the worst way they can add. The axial forces of walls that share a strip balance
 * each other in it, as the lintels between them pass them; a wall alone on its strip keeps its own.
 */
export function stripActions(strip: Strip, actionsOf: (row: Row) => readonly { caseId: string; axial: number; moment: number }[]): { caseId: string; axial: number; moment: number }[] {
  const byCase = new Map<string, { axial: number; moment: number }>();
  for (const { row, offset } of strip.members) for (const { caseId, axial, moment } of actionsOf(row)) {
    const sum = byCase.get(caseId) ?? { axial: 0, moment: 0 };
    byCase.set(caseId, { axial: sum.axial + Math.abs(axial), moment: sum.moment + Math.abs(moment) + Math.abs(axial) * Math.abs(offset) });
  }
  const balanced = strip.members.length > 1;
  return [...byCase].map(([caseId, { axial, moment }]) => ({ caseId, axial: balanced ? 0 : axial, moment }));
}

/** The moment about a strip's centre of its walls' gravity loads, each at its own centre, with the factors given. */
export const gravityMoment = (strip: Strip, dead: number, live: number) =>
  Math.abs(strip.members.reduce((sum, { row, offset }) => sum + (dead * row.serviceDeadLoad + live * row.serviceLiveLoad) * offset, 0));
