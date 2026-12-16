import type { RawGeometry } from '../contracts/GeometrySource.js';
import { toRing, ringArea } from './geometryMath.js';
import { PolygonOps, type Ring } from './PolygonOps.js';

/**
 * Area enclosed by the outline of a floor plan: the union of its elements and slab panels, with
 * anything they surround counted as plan. Without panels the elements enclose nothing that can be
 * told from the outside, and their own area would wrongly pass for that of the plan.
 */
export function planOutlineArea(elements: readonly RawGeometry[], panels: readonly Ring[]): number {
    if (!panels.length) throw new Error('No hay losas cerradas para medir el área de planta Ap.');
    return PolygonOps.unionAll([...elements.map(toRing), ...panels]).reduce((sum, ring) => sum + Math.abs(ringArea(ring)), 0);
}
