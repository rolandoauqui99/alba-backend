import { transformEntity, editVertex, validateEntity, Transform2D, type GeometryEntity, type Point } from '@app-alba/editor-core';
import { planObjects, withObjectEdit } from '../geometry.js';
import type { ProjectSettings,ProjectDocument } from '../ProjectDocument.js';
import type { PlanEdits } from '@app-alba/analysis-core/geometry/ProjectGeometry';
/** APP-ALBA owns roles, names, units and invalidation. The editor sees only geometry. */
export function editorEntities(settings: ProjectSettings, hiddenLayers: readonly string[] = []): GeometryEntity[] { return planObjects(settings).filter(o => !o.excluded).map(o => ({ id: o.handle, category: o.category, layer: o.layer, points: o.points, closed: o.closed, ...(hiddenLayers.includes(o.layer) ? { hidden: true } : {}) })); }
export function changeGeometry(settings: ProjectSettings, ids: readonly string[], operation: (e: GeometryEntity) => GeometryEntity): PlanEdits { let edits = settings.planEdits;
// Objects and entities looked up by id once, not searched (and the entities rebuilt) for each id.
const objects = new Map<string, ReturnType<typeof planObjects>[number]>(), entities = new Map<string, GeometryEntity>();
for (const o of planObjects(settings)) if (!objects.has(o.handle)) objects.set(o.handle, o);
for (const e of editorEntities(settings)) if (!entities.has(e.id)) entities.set(e.id, e);
for (const id of ids) {
    const source = objects.get(id);
    if (!source || source.excluded)
        throw new Error('Entidad no disponible');
    const entity = entities.get(id)!;
    const changed = operation(entity);
    edits = withObjectEdit(edits, { category: source.edit.category, key: source.edit.key, ...(source.edit.name ? { name: source.edit.name } : {}), points: changed.points });
} return edits; }
export const transformedGeometry = (settings: ProjectSettings, ids: readonly string[], t: Transform2D) => changeGeometry(settings, ids, e => transformEntity(e, t));
export type EditOperation = 'move' | 'copy' | 'rotate' | 'scale' | 'mirror';
/** The points each operation is picked by, as AutoCAD asks for them: a base point and a second one; scaling also a
 * reference between them, whose length grows to the last one's. */
export const PICKED_POINTS: Readonly<Record<EditOperation, number>> = { move: 2, copy: 2, rotate: 2, scale: 3, mirror: 2 };
/**
 * The change the picked points stand for: a move or a copy from the base to the second point, a turn about the base by
 * the angle of the second from the X axis, a scale about the base, or a reflection about the line through both points.
 * None while they fix nothing, as two points on one spot.
 */
export function pickedTransform(operation: EditOperation, points: readonly Point[]): Transform2D | undefined {
    const [base, second, third] = points;
    if (!base || !second) return undefined;
    const dx = second.x - base.x, dy = second.y - base.y, length = Math.hypot(dx, dy);
    if (length === 0) return undefined;
    if (operation === 'move' || operation === 'copy') return Transform2D.translation(dx, dy);
    if (operation === 'rotate') return Transform2D.rotation(Math.atan2(dy, dx), base);
    if (operation === 'mirror') {
        const c = (dx * dx - dy * dy) / (length * length), s = 2 * dx * dy / (length * length);
        return new Transform2D(c, s, s, -c, base.x - c * base.x - s * base.y, base.y - s * base.x + c * base.y);
    }
    const to = third ? Math.hypot(third.x - base.x, third.y - base.y) : 0;
    return to > 0 ? Transform2D.scaling(to / length, to / length, base) : undefined;
}
/** What the transform would leave on the plan, without changing it. */
export function editContours(settings: ProjectSettings, ids: readonly string[], t: Transform2D): readonly GeometryEntity[] { return editorEntities(settings).filter(e => ids.includes(e.id)).map(e => transformEntity(e, t)); }
export function copiedGeometry(settings: ProjectSettings, ids: readonly string[], t: Transform2D): PlanEdits {
    const selected = new Set(ids);
    const changed = planObjects(settings).filter(object => selected.has(object.handle) && !object.excluded);
    if (changed.length !== selected.size) throw new Error('La selección ya no está disponible.');
    const copies = changed.map(object => {
        const contour = transformEntity({
            id: object.handle, category: object.category, layer: object.layer,
            points: object.points, closed: object.closed,
        }, t);
        return { handle: crypto.randomUUID(), name: object.name + '-' + crypto.randomUUID().slice(0, 6),
            role: object.role, layer: object.layer, closed: contour.closed, points: contour.points };
    });
    return { ...settings.planEdits, created: [...settings.planEdits.created, ...copies] };
}
/** The object with a new contour, as long as it is still a valid one. */
export const contourGeometry = (settings: ProjectSettings, id: string, points: readonly Point[]) => changeGeometry(settings, [id], e => { const next = { ...e, points }; validateEntity(next); return next; });
export const vertexGeometry = (settings: ProjectSettings, id: string, index: number, operation: 'move' | 'insert' | 'remove', point?: Point) => changeGeometry(settings, [id], e => editVertex(e, index, operation, point));

/** Picking geometry is independent of editability, snapping and structural function. */
