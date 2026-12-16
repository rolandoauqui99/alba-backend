import { measureRectangle } from '@app-alba/analysis-core/geometry/ProjectGeometry';
import { planObjects } from './geometry.js';
import type { ProjectSettings } from './ProjectDocument.js';
import type { EditorTransaction } from './editor/ProjectEditor.js';
import { contourGeometry } from './editor/GeometryAdapter.js';
import { withInheritedProperties } from './editor/GeometryCopy.js';
import { newObjects } from './objectCreation.js';
import { behaviorOf, withLayerFor } from './planDefinitions.js';
import { newImmediateError } from './planValidation.js';

type Point = { x: number; y: number };
/** An opening as masonry is built: a door, or a window, which also has a sill. */
export type MasonryOpeningKind = 'door' | 'window';
/** What an opening of this width at this point would be: the stretch of the wall it takes, in metres. */
export interface MasonryOpening { handle: string; gap: Point[]; pieces: Point[][] }

/** The wall's own frame: from one end along its axis, its thickness across it. */
function frameOf(settings: ProjectSettings, handle: string) {
  const wall = planObjects(settings).find((object) => object.handle === handle && object.category === 'wall' && !object.excluded);
  const measure = wall && measureRectangle({ points: wall.points.map((p) => ({ x: p.x, y: p.y, z: 0 })) }, wall.axis);
  if (!wall || !measure) return undefined;
  const u = measure.axis, n = { x: -u.y, y: u.x }, half = measure.thickness / 2;
  const o = { x: measure.center.x - u.x * measure.length / 2, y: measure.center.y - u.y * measure.length / 2 };
  const piece = (s0: number, s1: number): Point[] => [[s0, -half], [s1, -half], [s1, half], [s0, half]].map(([s, c]) => ({ x: o.x + u.x * s! + n.x * c!, y: o.y + u.y * s! + n.y * c! }));
  const along = (p: Point) => (p.x - o.x) * u.x + (p.y - o.y) * u.y;
  return { wall, length: measure.length, thickness: measure.thickness, piece, along };
}

/**
 * The opening of a width centred where the wall was picked, kept whole inside it: the gap it takes, and the pieces of
 * wall left at either side, one of them none when it reaches an end.
 */
export function masonryOpening(settings: ProjectSettings, handle: string, at: Point, width: number): MasonryOpening | undefined {
  const frame = frameOf(settings, handle);
  if (!frame || !(width > 0) || width >= frame.length) return undefined;
  const middle = Math.min(Math.max(frame.along(at), width / 2), frame.length - width / 2), s0 = middle - width / 2, s1 = middle + width / 2;
  const pieces = [[0, s0], [s1, frame.length]].filter(([from, to]) => to! - from! > 1e-6).map(([from, to]) => frame.piece(from!, to!));
  return { handle, gap: frame.piece(s0, s1), pieces };
}

/**
 * The opening made in one edit, undone at once: the wall kept to one side of it, a new wall like it on the other, a
 * lintel over the gap and, for a window, its sill.
 */
export function prepareMasonryOpening(base: ProjectSettings, handle: string, at: Point, width: number, kind: MasonryOpeningKind): EditorTransaction {
  const opening = masonryOpening(base, handle, at, width), frame = frameOf(base, handle);
  if (!opening || !frame) throw new Error('El vano no entra en ese muro.');
  const [kept, other] = opening.pieces as [Point[], Point[] | undefined];
  let settings: ProjectSettings = { ...base, planEdits: contourGeometry(base, handle, kept) };
  const objects = planObjects(base), made = [...base.planEdits.created];
  const add = (category: string, role: string, contours: readonly Point[][], layer?: string) => {
    const created = newObjects(contours.map((points) => ({ role, points, length: 0 })), behaviorOf(category)!.creation!, category, objects, made)
      .map((object) => layer ? { ...object, layer } : object);
    made.push(...created);
    return created;
  };
  const [copy] = other ? add('wall', frame.wall.role, [other], frame.wall.layer) : [];
  add('lintel', 'lintels', [opening.gap]);
  if (kind === 'window') add('sill', 'sills', [opening.gap]);
  settings = { ...settings, planEdits: { ...settings.planEdits, created: made }, building: withLayerFor(withLayerFor(settings.building, 'lintels'), 'sills') };
  if (copy) settings = withInheritedProperties(settings, [[handle, copy.handle]]);
  const refused = newImmediateError(base, settings);
  if (refused) throw new Error(refused);
  return { base, next: settings, sections: ['geometry', 'materials'] };
}
