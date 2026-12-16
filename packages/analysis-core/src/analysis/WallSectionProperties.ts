import { Polygon } from '@rolandoauqui99/geometry-ts';
import type { Pair, Polygon as ClipPolygon } from 'polygon-clipping';
import { robustUnion } from './RobustPolygonClipping.js';
import type { WallFusionResult } from './WallFusionService.js';
import { mainAxisAngle, rotateRing } from './geometryMath.js';
/** Wall identity followed by scalar geometric properties from @rolandoauqui99/geometry-ts. */
export const wallSectionCsvColumns = [
    'tag', 'A', 'Cx', 'Cy', 'Ix', 'Iy', 'Ip', 'rx', 'ry', 'p',
    'kx', 'ky',
] as const;

export type WallSectionProperties = Record<Exclude<typeof wallSectionCsvColumns[number], 'tag'>, number>;

/** Delegate every section-property calculation to @rolandoauqui99/geometry-ts. */
export function wallSectionProperties(result: WallFusionResult, coordinateOrigin?: { x: number; y: number }): WallSectionProperties {
    try {
        if (!result.polygons.length) throw new Error('The wall has no section polygons.');
        const inputs: ClipPolygon[] = result.polygons.map(ring => {
            if (ring.length < 3 || ring.some(p => !Number.isFinite(p.x) || !Number.isFinite(p.y))) {
                throw new Error('A contour requires at least three finite points.');
            }
            const points: Pair[] = ring.map(p => [p.x, p.y]);
            const first = points[0], last = points[points.length - 1];
            if (first[0] !== last[0] || first[1] !== last[1]) points.push([...first]);
            return [points];
        });
        // Union is a geometry operation only; all properties come from Polygon.
        const merged = robustUnion(inputs[0], ...inputs.slice(1));
        if (merged.length !== 1 || merged[0].length !== 1) {
            throw new Error('@rolandoauqui99/geometry-ts Polygon requires one connected contour without holes.');
        }
        const contour = merged[0][0];
        const polygon = new Polygon(contour.slice(0, -1).map(([x, y]) => ({ x, y })));
        const origin = result.reference.points[0];
        if (!origin) throw new Error('The wall has no reference geometry.');
        const angle = mainAxisAngle(result.reference.points);
        const localPolygon = new Polygon(rotateRing(
            contour.slice(0, -1).map(([x, y]) => ({ x: x - origin.x, y: y - origin.y })),
            -angle, { x: 0, y: 0 },
        ));
        // Local origin: lower-left bound of the transformed section in the wall's axes.
        const properties: WallSectionProperties = {
            A: polygon.A(),
            Cx: coordinateOrigin ? polygon.Cx() - coordinateOrigin.x : localPolygon.Cx() - localPolygon.xMin(),
            Cy: coordinateOrigin ? polygon.Cy() - coordinateOrigin.y : localPolygon.Cy() - localPolygon.yMin(),
            Ix: polygon.Ix(), Iy: polygon.Iy(), Ip: polygon.J(),
            rx: polygon.rx(), ry: polygon.ry(), p: polygon.p(),
            kx: polygon.kx(), ky: polygon.ky(),
        };
        if (!(properties.A > 0) || Object.values(properties).some(value => !Number.isFinite(value))) {
            throw new Error('@rolandoauqui99/geometry-ts returned invalid section properties.');
        }
        return properties;
    } catch (error) {
        throw new Error('Cannot export wall ' + result.reference.handle + ': ' + String(error));
    }
}

