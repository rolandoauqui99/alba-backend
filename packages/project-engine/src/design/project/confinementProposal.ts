import { measureRectangle } from '@app-alba/analysis-core/geometry/ProjectGeometry';
import { E070MinimumRequirements2006 } from '@app-alba/peru-rne';
import { planObjects, type PlanObject } from './geometry.js';
import type { ProjectSettings } from './ProjectDocument.js';
import type { EditorTransaction } from './editor/ProjectEditor.js';
import { newObjects } from './objectCreation.js';
import { behaviorOf, withLayerFor } from './planDefinitions.js';
import { newImmediateError } from './planValidation.js';

type Point = { x: number; y: number };

/** What confines the masonry and is not drawn yet: contours in metres, as the plan's, to be created as they are. */
export interface ConfinementProposal { columns: readonly Point[][]; lintels: readonly Point[][] }

/** How near, in metres, two faces are to be taken as touching. */
const TOUCH = 0.02;
const E070 = new E070MinimumRequirements2006();

/** Walls in line and touching, taken as one: its axis from `o` along `u`, `n` across it, from `start` to `end`. */
interface Run { o: Point; u: Point; n: Point; start: number; end: number; thickness: number }

const add = (p: Point, q: Point, k = 1): Point => ({ x: p.x + q.x * k, y: p.y + q.y * k });
const dot = (p: Point, q: Point) => p.x * q.x + p.y * q.y;
const along = (run: Run, p: Point) => dot({ x: p.x - run.o.x, y: p.y - run.o.y }, run.u);
const across = (run: Run, p: Point) => dot({ x: p.x - run.o.x, y: p.y - run.o.y }, run.n);
const at = (run: Run, s: number, c = 0) => add(add(run.o, run.u, s), run.n, c);
/** The piece of a run from `s0` to `s1` along it, `c0` to `c1` across it. */
const piece = (run: Run, s0: number, s1: number, c0: number, c1: number): Point[] => [at(run, s0, c0), at(run, s1, c0), at(run, s1, c1), at(run, s0, c1)];
const centroid = (points: readonly Point[]): Point => ({ x: points.reduce((sum, p) => sum + p.x, 0) / points.length, y: points.reduce((sum, p) => sum + p.y, 0) / points.length });
const parallel = (a: Run, b: Run) => Math.abs(a.u.x * b.u.y - a.u.y * b.u.x) < 1e-6;
/** Where the axes of two runs not parallel cross. */
const crossingOf = (a: Run, b: Run): Point => add(b.o, b.u, -across(a, b.o) / dot(b.u, a.n));

function inside(ring: readonly Point[], p: Point): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!, b = ring[j]!;
    if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) hit = !hit;
  }
  return hit;
}

/** Each wall as a run, then those in line and touching merged into one. */
function runsOf(walls: readonly PlanObject[], touch: number): Run[] {
  const runs: Run[] = [];
  for (const wall of walls) {
    const measure = measureRectangle({ points: wall.points.map((p) => ({ x: p.x, y: p.y, z: 0 })) }, wall.axis);
    if (!measure) continue;
    const u = measure.axis, n = { x: -u.y, y: u.x }, o = add(measure.center, u, -measure.length / 2);
    runs.push({ o, u, n, start: 0, end: measure.length, thickness: measure.thickness });
  }
  for (let merged = true; merged;) {
    merged = false;
    for (let i = 0; i < runs.length && !merged; i++) for (let j = i + 1; j < runs.length && !merged; j++) {
      const a = runs[i]!, b = runs[j]!;
      if (!parallel(a, b) || Math.abs(across(a, b.o)) > touch) continue;
      const [s0, s1] = [along(a, at(b, b.start)), along(a, at(b, b.end))].sort((p, q) => p - q) as [number, number];
      if (s0 > a.end + touch || s1 < a.start - touch) continue;
      runs[i] = { ...a, start: Math.min(a.start, s0), end: Math.max(a.end, s1), thickness: Math.max(a.thickness, b.thickness) };
      runs.splice(j, 1);
      merged = true;
    }
  }
  return runs;
}

/**
 * The confinement a plan of confined masonry lacks, under E.070 20: a column where walls meet, at each free end of a
 * wall, as at the side of an opening, and between them wherever they stand farther apart than 20.2 allows; and a lintel
 * over each opening between two walls in line, a window's above its sill. Where a column or a lintel is already drawn,
 * nothing is proposed; a gap another wall crosses is two bays, not an opening.
 */
export function confinementProposal(settings: ProjectSettings): ConfinementProposal {
  const touch = TOUCH;
  const objects = planObjects(settings).filter((object) => !object.excluded);
  const runs = runsOf(objects.filter((object) => object.category === 'wall'), touch);
  const existing = objects.filter((object) => object.category === 'column').map((object) => object.points);
  const columns: Point[][] = [];
  const covered = (contour: readonly Point[]) => {
    const middle = centroid(contour);
    return [...existing, ...columns].some((other) => inside(other, middle) || inside(contour, centroid(other)));
  };
  const propose = (contour: Point[]) => { if (!covered(contour)) columns.push(contour); };

  // Where two runs cross or meet: a column over the crossing of their thicknesses, square or, at an angle, slanted.
  const meets = (a: Run, p: Point) => Math.abs(across(a, p)) <= a.thickness / 2 + touch && along(a, p) >= a.start - touch && along(a, p) <= a.end + touch;
  for (let i = 0; i < runs.length; i++) for (let j = i + 1; j < runs.length; j++) {
    const a = runs[i]!, b = runs[j]!;
    if (parallel(a, b)) continue;
    const crossing = crossingOf(a, b);
    if (!meets(a, crossing) || !meets(b, crossing)) continue;
    const alongA = b.thickness / 2 / Math.abs(dot(a.u, b.n)), alongB = a.thickness / 2 / Math.abs(dot(b.u, a.n));
    propose([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([p, q]) => add(add(crossing, a.u, p! * alongA), b.u, q! * alongB)));
  }
  // A free end: a column as deep as the wall is thick, inside its end.
  for (const run of runs) for (const [end, inward] of [[run.start, 1], [run.end, -1]] as const) {
    const point = at(run, end);
    if (runs.some((other) => other !== run && !parallel(other, run) && meets(other, point))) continue;
    propose(piece(run, end, end + inward * run.thickness, -run.thickness / 2, run.thickness / 2));
  }
  // Between columns farther apart than 20.2 allows, as many more as it takes, evenly.
  const storey = Math.min(...settings.building.levels.map((level) => level.wallHeight));
  const widest = E070.maximumConfinedSpacing(Number.isFinite(storey) ? storey : 2.4);
  for (const run of runs) {
    const stations = [...existing, ...columns].map(centroid).filter((p) => meets(run, p)).map((p) => along(run, p)).sort((p, q) => p - q);
    for (let k = 1; k < stations.length; k++) {
      const gap = stations[k]! - stations[k - 1]!, more = Math.ceil(gap / widest - 1e-9) - 1;
      for (let m = 1; m <= more; m++) {
        const s = stations[k - 1]! + gap * m / (more + 1);
        propose(piece(run, s - run.thickness / 2, s + run.thickness / 2, -run.thickness / 2, run.thickness / 2));
      }
    }
  }

  // An opening between two runs in line; a sill in it does not take the place of its lintel.
  const occupied = objects.filter((object) => ['lintel', 'wall', 'column'].includes(object.category)).map((object) => object.points);
  const lintels: Point[][] = [];
  for (const a of runs) for (const b of runs) {
    if (a === b || !parallel(a, b) || Math.abs(across(a, b.o)) > touch) continue;
    const [b0, b1] = [along(a, at(b, b.start)), along(a, at(b, b.end))].sort((p, q) => p - q) as [number, number];
    const gap = b0 - a.end;
    if (gap <= touch) continue;
    // Only the next run along: none other lies between them.
    if (runs.some((c) => c !== a && c !== b && parallel(a, c) && Math.abs(across(a, c.o)) <= touch && along(a, at(c, c.start)) > a.end && along(a, at(c, c.start)) < b0)) continue;
    // A wall across the gap parts it into two bays.
    if (runs.some((c) => !parallel(a, c) && (() => { const p = crossingOf(a, c), s = along(a, p); return s > a.end + touch && s < b0 - touch && meets(c, p); })())) continue;
    const thickness = Math.min(a.thickness, b.thickness), opening = piece(a, a.end, b0, -thickness / 2, thickness / 2);
    const middle = centroid(opening);
    if (occupied.some((contour) => inside(contour, middle)) || b1 < b0) continue;
    lintels.push(opening);
  }
  return { columns, lintels };
}

/** The proposal made, in one edit undone at once: each column and lintel named as the next free of its type. */
export function prepareConfinement(base: ProjectSettings, proposal: ConfinementProposal): EditorTransaction {
  const objects = planObjects(base), made = [...base.planEdits.created];
  for (const [category, role, contours] of [['column', 'columns', proposal.columns], ['lintel', 'lintels', proposal.lintels]] as const) {
    const creation = behaviorOf(category)!.creation!;
    made.push(...newObjects(contours.map((points) => ({ role, points, length: 0 })), creation, category, objects, made));
  }
  const next: ProjectSettings = { ...base, planEdits: { ...base.planEdits, created: made }, building: withLayerFor(withLayerFor(base.building, 'columns'), 'lintels') };
  const refused = newImmediateError(base, next);
  if (refused) throw new Error(refused);
  return { base, next, sections: ['geometry'] };
}
