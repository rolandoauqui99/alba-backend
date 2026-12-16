import type { Point } from '@app-alba/editor-core';
import type { EditorTransaction } from './editor/ProjectEditor.js';
import { planObjects } from './geometry.js';
import type { ProjectSettings } from './ProjectDocument.js';
import { planPanels } from './slabPanels.js';

/**
 * A hole with a host. In a wall it stands at a distance along the wall, so it goes wherever the wall goes; in a slab
 * at a point of the plan, within its panel (panels are identified by their contour, which an edit may change).
 */
export type Opening =
  | { id: string; kind: 'wall'; host: string; label: string; position: number; width: number; height: number; sill: number }
  | { id: string; kind: 'slab'; host: string; label: string; center: Point; width: number; length: number };

export const openingsOf = (settings: ProjectSettings): readonly Opening[] => settings.openings ?? [];

const wallFrame = (points: readonly Point[]) => {
  const first = Math.hypot(points[1]!.x - points[0]!.x, points[1]!.y - points[0]!.y), second = Math.hypot(points[2]!.x - points[1]!.x, points[2]!.y - points[1]!.y);
  const [a, b, c] = first >= second ? [points[0]!, points[1]!, points[2]!] : [points[1]!, points[2]!, points[3]!];
  const length = Math.max(first, second), thickness = Math.min(first, second), axis = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
  const across = { x: (c.x - b.x) / thickness, y: (c.y - b.y) / thickness };
  return { origin: { x: a.x + across.x * thickness / 2, y: a.y + across.y * thickness / 2 }, axis, across, length, thickness };
};
export type WallFrame = ReturnType<typeof wallFrame>;

const contains = (ring: readonly Point[], point: Point) => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const a = ring[i]!, b = ring[j]!; if ((a.y > point.y) !== (b.y > point.y) && point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) inside = !inside; }
  return inside;
};

const hostWall = (settings: ProjectSettings, handle: string) => {
  const object = planObjects(settings).find((item) => item.handle === handle && !item.excluded);
  return object && object.category === 'wall' && object.points.length === 4 ? object : undefined;
};
const hostPanel = (settings: ProjectSettings, opening: Extract<Opening, { kind: 'slab' }>) => {
  const panels = planPanels(settings);
  return panels.find((panel) => panel.id === opening.host) ?? panels.find((panel) => contains(panel.points, opening.center));
};

export interface OpeningShape { frame?: WallFrame; center: Point; outline: readonly Point[] }

/** Where an opening is now, derived from its host; undefined when the host is gone. */
export function openingShape(settings: ProjectSettings, opening: Opening): OpeningShape | undefined {
  if (opening.kind === 'wall') {
    const wall = hostWall(settings, opening.host);
    if (!wall) return undefined;
    const frame = wallFrame(wall.points), center = { x: frame.origin.x + frame.axis.x * opening.position, y: frame.origin.y + frame.axis.y * opening.position };
    const corner = (s: number, t: number) => ({ x: center.x + frame.axis.x * s + frame.across.x * t, y: center.y + frame.axis.y * s + frame.across.y * t });
    const [a, b] = [opening.width / 2, frame.thickness / 2];
    return { frame, center, outline: [corner(-a, -b), corner(a, -b), corner(a, b), corner(-a, b)] };
  }
  if (!hostPanel(settings, opening)) return undefined;
  const { center } = opening, a = opening.width / 2, b = opening.length / 2;
  return { center, outline: [{ x: center.x - a, y: center.y - b }, { x: center.x + a, y: center.y - b }, { x: center.x + a, y: center.y + b }, { x: center.x - a, y: center.y + b }] };
}

/** What is wrong with an opening as it stands: reported; the host is not changed and the opening not moved to make it fit. */
export function openingProblem(settings: ProjectSettings, opening: Opening): string | undefined {
  const shape = openingShape(settings, opening);
  if (!shape) return `${opening.label}: su ${opening.kind === 'wall' ? 'muro' : 'losa'} ya no existe.`;
  if (!(opening.width > 0)) return `${opening.label}: ancho no válido.`;
  if (opening.kind === 'wall') {
    if (!(opening.height > 0) || opening.sill < 0) return `${opening.label}: altura o antepecho no válidos.`;
    if (opening.position - opening.width / 2 < -1e-9 || opening.position + opening.width / 2 > shape.frame!.length + 1e-9) return `${opening.label}: no cabe en su muro.`;
    const tall = settings.building.levels.find((level) => opening.sill + opening.height > level.wallHeight + 1e-9);
    return tall ? `${opening.label}: es más alto que el muro del nivel ${tall.id}.` : undefined;
  }
  if (!(opening.length > 0)) return `${opening.label}: largo no válido.`;
  const panel = hostPanel(settings, opening)!;
  return shape.outline.every((corner) => contains(panel.points, corner)) ? undefined : `${opening.label}: no cabe en su losa.`;
}

const withOpenings = (settings: ProjectSettings, openings: readonly Opening[]): ProjectSettings => { const { openings: _previous, ...rest } = settings; return openings.length ? { ...rest, openings } : rest; };
function save(base: ProjectSettings, openings: readonly Opening[], checked: Opening): EditorTransaction {
  const next = withOpenings(base, openings), problem = openingProblem(next, checked);
  if (problem) throw new Error(problem);
  return { base, next, sections: ['geometry'] };
}
const nextLabel = (settings: ProjectSettings, prefix: string) => { let n = 1; const used = new Set(openingsOf(settings).map((item) => item.label)); while (used.has(`${prefix}${n}`)) n++; return `${prefix}${n}`; };

/** A door-height opening in a wall, where it was clicked; its dimensions are edited after. */
export function prepareWallOpening(base: ProjectSettings, handle: string, at: Point, size: { width: number; height: number; sill: number } = { width: .9, height: 2.1, sill: 0 }, id: string = crypto.randomUUID()): EditorTransaction {
  const wall = hostWall(base, handle);
  if (!wall) throw new Error('Los vanos se abren en muros rectangulares.');
  const frame = wallFrame(wall.points), position = (at.x - frame.origin.x) * frame.axis.x + (at.y - frame.origin.y) * frame.axis.y;
  const opening: Opening = { id, kind: 'wall', host: handle, label: nextLabel(base, 'V'), position, ...size };
  return save(base, [...openingsOf(base), opening], opening);
}

export function prepareSlabOpening(base: ProjectSettings, at: Point, size: { width: number; length: number } = { width: 1, length: 1 }, id: string = crypto.randomUUID()): EditorTransaction {
  const panel = planPanels(base).find((item) => contains(item.points, at));
  if (!panel) throw new Error('Las aberturas se abren dentro de una losa.');
  const opening: Opening = { id, kind: 'slab', host: panel.id, label: nextLabel(base, 'H'), center: at, ...size };
  return save(base, [...openingsOf(base), opening], opening);
}

export function prepareOpeningUpdate(base: ProjectSettings, id: string, patch: Partial<Record<'position' | 'width' | 'height' | 'sill' | 'length', number>>): EditorTransaction {
  const current = openingsOf(base).find((item) => item.id === id);
  if (!current) throw new Error('La abertura ya no existe.');
  const updated = { ...current, ...patch } as Opening;
  return save(base, openingsOf(base).map((item) => item.id === id ? updated : item), updated);
}

/** A vano runs along its wall, whatever else the move asks; a slab opening stays within its panel. Refused if it no longer fits. */
export function prepareOpeningMove(base: ProjectSettings, id: string, delta: Point): EditorTransaction {
  const current = openingsOf(base).find((item) => item.id === id);
  if (!current) throw new Error('La abertura ya no existe.');
  const frame = openingShape(base, current)?.frame;
  if (current.kind === 'slab') {
    const moved: Opening = { ...current, center: { x: current.center.x + delta.x, y: current.center.y + delta.y } };
    return save(base, openingsOf(base).map((item) => item.id === id ? moved : item), moved);
  }
  if (!frame) throw new Error(openingProblem(base, current));
  const along = delta.x * frame.axis.x + delta.y * frame.axis.y;
  if (Math.abs(along) < 1e-9) throw new Error(`${current.label}: un vano solo se mueve a lo largo de su muro.`);
  return prepareOpeningUpdate(base, id, { position: current.position + along });
}

export function prepareOpeningRemove(base: ProjectSettings, id: string): EditorTransaction {
  return { base, next: withOpenings(base, openingsOf(base).filter((item) => item.id !== id)), sections: ['geometry'] };
}

/** What the metering discounts, from the openings that are valid now. Nothing for a project without openings. */
export function openingInputs(settings: ProjectSettings): { openings?: { walls: { handle: string; center: Point; width: number; height: number }[]; slabs: { center: Point; width: number; length: number }[] } } {
  const valid = openingsOf(settings).flatMap((opening) => { const shape = openingShape(settings, opening); return shape && !openingProblem(settings, opening) ? [{ opening, shape }] : []; });
  if (!valid.length) return {};
  return { openings: {
    walls: valid.flatMap(({ opening, shape }) => opening.kind === 'wall' ? [{ handle: opening.host, center: shape.center, width: opening.width, height: opening.height }] : []),
    slabs: valid.flatMap(({ opening, shape }) => opening.kind === 'slab' ? [{ center: shape.center, width: opening.width, length: opening.length }] : []),
  } };
}

/** A wall, in pieces around its openings: the prisms of its physical solid. */
export function wallPieces(settings: ProjectSettings, handle: string, height: number): { points: readonly Point[]; bottom: number; height: number }[] | undefined {
  const openings = openingsOf(settings).filter((item): item is Extract<Opening, { kind: 'wall' }> => item.kind === 'wall' && item.host === handle && !openingProblem(settings, item));
  if (!openings.length) return undefined;
  const wall = hostWall(settings, handle)!, frame = wallFrame(wall.points), half = frame.thickness / 2;
  const prism = (from: number, to: number) => [[from, -half], [to, -half], [to, half], [from, half]].map(([s, t]) => ({ x: frame.origin.x + frame.axis.x * s! + frame.across.x * t!, y: frame.origin.y + frame.axis.y * s! + frame.across.y * t! }));
  const sorted = [...openings].sort((a, b) => a.position - b.position), pieces: { points: readonly Point[]; bottom: number; height: number }[] = [];
  let cursor = 0;
  for (const item of sorted) {
    const from = item.position - item.width / 2, to = item.position + item.width / 2;
    if (from > cursor + 1e-9) pieces.push({ points: prism(cursor, from), bottom: 0, height });
    if (item.sill > 1e-9) pieces.push({ points: prism(from, to), bottom: 0, height: item.sill });
    const top = item.sill + item.height;
    if (top < height - 1e-9) pieces.push({ points: prism(from, to), bottom: top, height: height - top });
    cursor = to;
  }
  if (cursor < frame.length - 1e-9) pieces.push({ points: prism(cursor, frame.length), bottom: 0, height });
  return pieces;
}

/** The openings of a slab panel as holes of its solid. */
export const slabHoles = (settings: ProjectSettings, panelId: string): (readonly Point[])[] => openingsOf(settings).flatMap((item) => {
  if (item.kind !== 'slab' || openingProblem(settings, item)) return [];
  const panel = hostPanel(settings, item), shape = openingShape(settings, item);
  return panel?.id === panelId && shape ? [shape.outline] : [];
});
