import type { Point } from '@app-alba/editor-core';
import { changeGeometry } from './editor/GeometryAdapter.js';
import type { EditorTransaction } from './editor/ProjectEditor.js';
import { planObjects } from './geometry.js';
import type { ProjectSettings } from './ProjectDocument.js';
import { objectCenter } from './references/structuralGrids.js';

/**
 * A constructive relation, explicit: this end of a member rests on this host, and follows it. That two elements
 * touch does not make one (the analytical connectivity is the model's own, derived where it is assembled).
 */
export interface ObjectRelation {
  id: string;
  kind: 'end-on-host';
  member: string;
  end: 'start' | 'end';
  host: string;
  /** Where the host stood when last followed: its displacement since is what the end must follow. */
  anchor: Point;
}

const axisEnds = (points: readonly Point[]) => {
  const first = Math.hypot(points[1]!.x - points[0]!.x, points[1]!.y - points[0]!.y), second = Math.hypot(points[2]!.x - points[1]!.x, points[2]!.y - points[1]!.y);
  const [a, b, c, d] = first >= second ? [points[1]!, points[2]!, points[0]!, points[3]!] : [points[0]!, points[1]!, points[2]!, points[3]!];
  return { start: { x: (c.x + d.x) / 2, y: (c.y + d.y) / 2 }, end: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
};
const contains = (ring: readonly Point[], point: Point, tolerance: number) => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const a = ring[i]!, b = ring[j]!; if ((a.y > point.y) !== (b.y > point.y) && point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) inside = !inside; }
  if (inside) return true;
  return ring.some((a, index) => { const b = ring[(index + 1) % ring.length]!, dx = b.x - a.x, dy = b.y - a.y, squared = dx * dx + dy * dy, t = squared ? Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / squared)) : 0; return Math.hypot(point.x - a.x - t * dx, point.y - a.y - t * dy) <= tolerance; });
};

const MEMBERS = new Set(['beam', 'lintel', 'brace']), HOSTS = new Set(['frame-column', 'column', 'wall']);

/** Ties the ends of these members to what they rest on now. Only an end on a host is tied, and the engineer asked for it. */
export function prepareEndRelations(base: ProjectSettings, members: readonly string[], tolerance = .02): EditorTransaction {
  const objects = planObjects(base).filter((item) => !item.excluded), relations = [...(base.objectRelations ?? [])];
  for (const handle of members) {
    const member = objects.find((item) => item.handle === handle);
    if (!member || !MEMBERS.has(member.category) || member.points.length !== 4) continue;
    const ends = axisEnds(member.points);
    for (const end of ['start', 'end'] as const) {
      const host = objects.find((item) => item.handle !== handle && HOSTS.has(item.category) && contains(item.points, ends[end], tolerance));
      if (!host || relations.some((item) => item.member === handle && item.end === end)) continue;
      relations.push({ id: crypto.randomUUID(), kind: 'end-on-host', member: handle, end, host: host.handle, anchor: objectCenter(host) });
    }
  }
  if (relations.length === (base.objectRelations?.length ?? 0)) throw new Error('Ningún extremo seleccionado apoya en una columna o un muro.');
  return { base, next: { ...base, objectRelations: relations }, sections: ['references'] };
}

export function prepareRelationRemove(base: ProjectSettings, id: string): EditorTransaction {
  const remaining = (base.objectRelations ?? []).filter((item) => item.id !== id), { objectRelations: _previous, ...rest } = base;
  return { base, next: (remaining.length ? { ...rest, objectRelations: remaining } : rest) as ProjectSettings, sections: ['references'] };
}

/** Each end whose host moved goes with it, and nothing else: the only automatic displacement, and only of a declared relation. */
export function followRelations(settings: ProjectSettings): ProjectSettings {
  const relations = settings.objectRelations;
  if (!relations?.length) return settings;
  let next = settings, changed = false;
  const updated = relations.map((relation) => {
    const objects = planObjects(next), host = objects.find((item) => item.handle === relation.host && !item.excluded), member = objects.find((item) => item.handle === relation.member && !item.excluded);
    if (!host || !member) return relation;
    const center = objectCenter(host), dx = center.x - relation.anchor.x, dy = center.y - relation.anchor.y;
    if (Math.hypot(dx, dy) < 1e-9) return relation;
    changed = true;
    const ends = axisEnds(member.points), own = ends[relation.end], other = ends[relation.end === 'start' ? 'end' : 'start'];
    const axis = { x: own.x - other.x, y: own.y - other.y }, length = Math.hypot(axis.x, axis.y), u = { x: axis.x / length, y: axis.y / length };
    // The end's corners take the displacement; the other end stays, so the member stretches or turns with its host.
    const planEdits = changeGeometry(next, [member.handle], (entity) => ({ ...entity, points: entity.points.map((point) => ((point.x - other.x) * u.x + (point.y - other.y) * u.y) > length / 2 ? { x: point.x + dx, y: point.y + dy } : point) }));
    next = { ...next, planEdits };
    return { ...relation, anchor: center };
  });
  return changed ? { ...next, objectRelations: updated } : settings;
}

/** Undo and redo put the plan back themselves: the hosts are where they are, and nothing follows. */
export function rebasedRelations(settings: ProjectSettings): ProjectSettings {
  const objects = planObjects(settings);
  return { ...settings, objectRelations: (settings.objectRelations ?? []).map((relation) => { const host = objects.find((item) => item.handle === relation.host); return host ? { ...relation, anchor: objectCenter(host) } : relation; }) };
}

/** Relations no longer true: a party is gone, or the end left its host. Said; the plan is not altered to hide it. */
export function relationProblems(settings: ProjectSettings): { id: string; member: string; message: string }[] {
  const objects = new Map(planObjects(settings).filter((item) => !item.excluded).map((item) => [item.handle, item]));
  return (settings.objectRelations ?? []).flatMap((relation) => {
    const member = objects.get(relation.member), host = objects.get(relation.host);
    if (!member || !host) return [{ id: relation.id, member: relation.member, message: `La relación de ${member?.name ?? relation.member} perdió a ${host ? 'su elemento' : 'su apoyo'}.` }];
    return contains(host.points, axisEnds(member.points)[relation.end], .05) ? [] : [{ id: relation.id, member: relation.member, message: `${member.name} ya no apoya en ${host.name}.` }];
  });
}
