import type { MultiPolygon, Polygon as ClipPolygon } from 'polygon-clipping';
import { Polygon } from '@rolandoauqui99/geometry-ts';
import { toRing, maxWidth } from '../geometryMath.js';
import type { Ring } from '../PolygonOps.js';
import type { AreaWeightItem, FloorMassContribution, FloorMassGeometry } from './types.js';
import { PlanarPolygonBoolean } from '../PlanarPolygonBoolean.js';
import { requiredSillHeight } from './SillHeight.js';

/** Physical surfaces only. Each item claims shared plan area once across all selected hosts. */
export function areaWeightContributions(geometry: FloorMassGeometry, items: readonly AreaWeightItem[]): FloorMassContribution[] {
    const result: FloorMassContribution[] = [];
    const clipping = new PlanarPolygonBoolean();
    const names = new Set<string>();
    const hosts = [...geometry.walls, ...(geometry.ownedLintelPlans ? [] : geometry.lintels)].sort((a, b) => (a.tag ?? a.geometry.handle).localeCompare(b.tag ?? b.geometry.handle, 'es', { numeric: true }));
    const polygon = (ring: { x: number; y: number }[]): ClipPolygon => [ring.map(p => [p.x, p.y])];
    for (const item of items) {
        if (!item.name.trim() || names.has(item.name)) throw new Error(`Duplicate or empty area-weight item: ${item.name}`);
        names.add(item.name);
        if (!Number.isFinite(item.weightPerArea) || item.weightPerArea < 0) throw new Error(`Invalid weightPerArea: ${item.name}`);
        if (!item.surfaces.length && !item.additionalAreas?.length) throw new Error(`Select surfaces or additional areas: ${item.name}`);
        if (item.surfaces.some(surface => !['internal-tributary', 'solera-plan', 'lintel-plan', 'sill-plan', 'sill-faces'].includes(surface))) throw new Error(`Invalid surface: ${item.name}`);
        let claimed: MultiPolygon = [];
        const selected = hosts.filter(host => (!item.targets?.categories || (item.targets.categories as readonly string[]).includes(host.category!))
            && (!item.targets?.tags || item.targets.tags.includes(host.tag ?? '')));
        if (!selected.length) throw new Error(`Area-weight item ${item.name} matches no hosts.`);
        if (item.targets?.tags?.some(tag => !selected.some(host => host.tag === tag))) throw new Error(`Unknown or excluded target tag in ${item.name}`);
        for (const host of selected) {
            // Each ring with the lintel that carries it to the wall, if one does.
            const rings: { ring: Ring; lintel?: string }[] = item.surfaces.includes('internal-tributary')
                ? (geometry.tributaryAreas ?? []).filter(cell => cell.wallHandle === host.geometry.handle).map(cell => ({ ring: cell.polygon, ...(cell.lintelHandle ? { lintel: cell.lintelHandle } : {}) })) : [];
            const isWall = geometry.walls.includes(host);
            const sillPlans = geometry.ownedSillPlans?.get(host.geometry.handle) ?? (host.role === 'sill' ? [{ ring: toRing(host.geometry), sill: host.sourceHandle ?? host.geometry.handle }] : []);
            if ((isWall && item.surfaces.includes('solera-plan')) || (!isWall && host.role !== 'sill' && item.surfaces.includes('lintel-plan'))) rings.push({ ring: toRing(host.geometry) });
            if (geometry.ownedLintelPlans && item.surfaces.includes('lintel-plan')) rings.push(...(geometry.ownedLintelPlans.get(host.geometry.handle) ?? []));
            if (item.surfaces.includes('sill-plan')) rings.push(...sillPlans.map(plan => ({ ring: plan.ring })));
            if (rings.length) {
                const merged = clipping.union(...rings.map(({ ring }) => [polygon(ring)]));
                const net = claimed.length ? clipping.difference(merged, claimed) : merged;
                claimed = claimed.length ? clipping.union(claimed, merged) : merged;
                // What lies on a lintel is that lintel's, within the wall's: the wall's total does not change.
                let rest = net;
                for (const lintel of new Set(rings.flatMap(entry => entry.lintel ? [entry.lintel] : []))) {
                    const share = clipping.intersection(rest, clipping.union(...rings.filter(entry => entry.lintel === lintel).map(({ ring }) => [polygon(ring)])));
                    if (!share.length) continue;
                    appendNet(share, lintel);
                    rest = clipping.difference(rest, share);
                }
                appendNet(rest);
            }
            if (item.surfaces.includes('sill-faces')) {
                for (const { ring, sill } of sillPlans) {
                    const origin = ring[0]!;
                    const p = new Polygon(ring.map(point => ({ x: point.x - origin.x, y: point.y - origin.y })));
                    append(2 * maxWidth(ring) * requiredSillHeight(sill, geometry), { x: origin.x + p.Cx(), y: origin.y + p.Cy() }, (p.Ix() + p.Iy()) / Math.abs(p.A()));
                }
            }
            for (const extra of item.additionalAreas?.filter(extra => extra.tag === host.tag) ?? []) {
                const physical = new Polygon(toRing(host.geometry));
                append(extra.area, extra.centroid ?? { x: physical.Cx(), y: physical.Cy() });
            }
            /** A net surface by its area, centroid and polar moment; holes subtract both area and first moments. */
            function appendNet(net: MultiPolygon, lintel?: string) {
                let area = 0, mx = 0, my = 0, polar = 0;
                // Work near the origin to avoid cancellation at distant CAD coordinates.
                const [originX, originY] = net[0]?.[0]?.[0] ?? [0, 0];
                for (const part of net) for (let i = 0; i < part.length; i++) {
                    const p = new Polygon(part[i]!.map(([x, y]) => ({ x: x - originX, y: y - originY })));
                    const a = Math.abs(p.A()) * (i === 0 ? 1 : -1);
                    if (!Number.isFinite(a)) throw new Error(`Invalid surface area: ${item.name}, ${host.tag ?? host.geometry.handle}`);
                    // Clipping can leave slivers below the existing net-area tolerance.
                    // Their centroid can be undefined; never multiply it by zero.
                    if (Math.abs(a) <= 1e-10) continue;
                    area += a; mx += a * p.Cx(); my += a * p.Cy();
                    // Polar moment about the local origin, holes subtracted like the area.
                    polar += Math.sign(a) * (p.Ix() + p.Iy()) + a * (p.Cx() ** 2 + p.Cy() ** 2);
                }
                if (area > 1e-10) {
                    const cx = mx / area, cy = my / area;
                    append(area, { x: originX + cx, y: originY + cy }, Math.max(0, polar / area - cx * cx - cy * cy), lintel);
                }
            }
            function append(area: number, centroid: { x: number; y: number }, gyrationRadiusSquared?: number, lintel?: string) {
                if (!Number.isFinite(area) || area < 0 || !Number.isFinite(centroid.x) || !Number.isFinite(centroid.y)) throw new Error(`Invalid area or centroid: ${item.name}, ${host.tag ?? host.geometry.handle}`);
                result.push({ kind: 'area-load', itemName: item.name, sourceHandle: host.geometry.handle, sourceTag: host.tag, ...(lintel ? { lintel } : {}),
                    planArea: area, centroid, ...(gyrationRadiusSquared !== undefined ? { gyrationRadiusSquared } : {}),
                    loadPerArea: item.weightPerArea, weight: area * item.weightPerArea,
                    calculation: { formula: 'area_neta * peso_por_area', factors: [
                        { name: 'area_neta', value: area, dimension: 'area' }, { name: 'peso_por_area', value: item.weightPerArea, dimension: 'areaLoad' },
                    ] } });
            }
        }
        for (const extra of item.additionalAreas ?? []) {
            if (selected.filter(host => host.tag === extra.tag).length !== 1) throw new Error(`Additional area needs one selected host for tag ${extra.tag}: ${item.name}`);
        }
    }
    return result;
}
