import type { Point } from '@app-alba/editor-core';
import { physicalLevels } from '../buildingLevels.js';
import { buildingSolids, solidEntityRef } from '../editor/SceneAdapter.js';
import type { EntityRef } from '../editor/EditorContracts.js';
import type { ProjectSettings } from '../ProjectDocument.js';
import { gridsOf } from '../references/structuralGrids.js';
import type { ProjectView } from './projectViews.js';

/** How strongly what lies beyond the cut is filled: the nearer, the fuller, fading with its distance up to the depth seen. */
export const BACKGROUND_SHADE = { near: 0.6, far: 0.12 } as const;
export function backgroundShade(distance: number, depth: number): number {
  const share = depth > 0 ? Math.min(Math.max(distance / depth, 0), 1) : 0;
  return BACKGROUND_SHADE.near + (BACKGROUND_SHADE.far - BACKGROUND_SHADE.near) * share;
}

export interface SectionItem { id: string; ref: EntityRef; levelId: string; category: string; color: string; cut: boolean; distance: number; outline: readonly Point[] }
export interface SectionScene { items: readonly SectionItem[]; levels: readonly { id: string; z: number }[]; grids: readonly { label: string; u: number }[]; span: readonly [number, number] }

/**
 * A section or an elevation of the model, from the solids every 3D view draws. A solid the plane crosses shows its
 * cut, from its real contour; what lies behind, within the depth, its outline. Coordinates: u along the line, z up.
 */
export function sectionScene(settings: ProjectSettings, view: Pick<ProjectView, 'kind' | 'cut' | 'categories'>): SectionScene {
  if (!view.cut) throw new Error('La vista no tiene línea de corte.');
  const { a, b, depth } = view.cut, length = Math.hypot(b.x - a.x, b.y - a.y), axis = { x: (b.x - a.x) / length, y: (b.y - a.y) / length }, normal = { x: -axis.y, y: axis.x };
  const along = (p: Point) => (p.x - a.x) * axis.x + (p.y - a.y) * axis.y, across = (p: Point) => (p.x - a.x) * normal.x + (p.y - a.y) * normal.y;
  const cuts = view.kind === 'section', items: SectionItem[] = [];
  for (const solid of buildingSolids(settings)) {
    if (view.categories && !view.categories.includes(solid.category)) continue;
    const common = { id: solid.id, ref: solidEntityRef(solid), levelId: solid.levelId, category: solid.category, color: solid.color };
    if (solid.member) {
      const { start, end, depth: size } = solid.member, s = across(start), e = across(end), su = along(start), eu = along(end), zs = start.z, ze = end.z;
      const seen = (s > 0 && s <= depth) || (e > 0 && e <= depth) || (s <= 0 && e > 0) || (e <= 0 && s > 0);
      if (!seen) continue;
      const crosses = cuts && (s <= 0) !== (e <= 0), t = crosses ? s / (s - e) : 0;
      if (crosses) { const u = su + t * (eu - su), z = zs + t * (ze - zs), half = size / 2; items.push({ ...common, cut: true, distance: 0, outline: [{ x: u - half, y: z - half }, { x: u + half, y: z - half }, { x: u + half, y: z + half }, { x: u - half, y: z + half }] }); continue; }
      const du = eu - su, dz = ze - zs, l = Math.hypot(du, dz), nu = -dz / l * size / 2, nz = du / l * size / 2;
      items.push({ ...common, cut: false, distance: Math.min(Math.max(s, 0), Math.max(e, 0)), outline: [{ x: su + nu, y: zs + nz }, { x: eu + nu, y: ze + nz }, { x: eu - nu, y: ze - nz }, { x: su - nu, y: zs - nz }] });
      continue;
    }
    const box = (u0: number, u1: number) => [{ x: u0, y: solid.elevation }, { x: u1, y: solid.elevation }, { x: u1, y: solid.elevation + solid.height }, { x: u0, y: solid.elevation + solid.height }];
    const distances = solid.points.map(across), us = solid.points.map(along);
    const crossings: number[] = [];
    solid.points.forEach((_, index) => { const next = (index + 1) % solid.points.length, d0 = distances[index]!, d1 = distances[next]!; if ((d0 <= 0) !== (d1 <= 0)) crossings.push(us[index]! + (us[next]! - us[index]!) * d0 / (d0 - d1)); });
    if (cuts && crossings.length >= 2) { items.push({ ...common, cut: true, distance: 0, outline: box(Math.min(...crossings), Math.max(...crossings)) }); continue; }
    const inside = solid.points.flatMap((point, index) => distances[index]! > 0 && distances[index]! <= depth ? [us[index]!] : []);
    // An elevation stands before the building: what its line crosses is also seen whole.
    const seenFrom = !cuts && crossings.length ? us : inside;
    if (!seenFrom.length) continue;
    items.push({ ...common, cut: false, distance: Math.min(...distances.filter((value) => value > 0), depth), outline: box(Math.min(...seenFrom), Math.max(...seenFrom)) });
  }
  items.sort((p, q) => Number(p.cut) - Number(q.cut) || q.distance - p.distance);
  const levels = physicalLevels(settings), xs = items.flatMap((item) => item.outline.map((point) => point.x));
  const grids = gridsOf(settings).filter((grid) => !grid.hidden).flatMap((grid) => {
    const dx = grid.end.x - grid.start.x, dy = grid.end.y - grid.start.y, cross = axis.x * dy - axis.y * dx;
    if (Math.abs(cross) < 1e-9) return [];
    const t = ((grid.start.x - a.x) * dy - (grid.start.y - a.y) * dx) / cross;
    return [{ label: grid.label, u: t }];
  });
  return { items, levels: [{ id: 'Base', z: levels[0]?.bottom ?? 0 }, ...levels.map(({ level, top }) => ({ id: level.id, z: top }))], grids,
    span: xs.length ? [Math.min(...xs), Math.max(...xs)] : [0, length] };
}
