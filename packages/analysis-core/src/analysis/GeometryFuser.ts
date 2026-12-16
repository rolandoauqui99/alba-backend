import type {TransverseLengthLimiter} from './TransverseLength.js';
import { type RawGeometry } from '../contracts/GeometrySource.js';
import { PolygonOps, type Ring } from './PolygonOps.js';
import type { WallTransformationTraceRecorder } from './WallTransformationTrace.js';
import {
    toRing,
    boundingBox,
    mainAxisAngle,
    centroid,
    rotateRing,
    axisProtrusion,
    localAxis,
    firstDelimiterDistance,
    thicknessOf,
    maxWidth,
    epsilonFor,
} from './geometryMath.js';

export interface FusionContactSpec {
    geometry: RawGeometry;
    lengthLimiter: TransverseLengthLimiter;
    /**
     * E of this transverse wall over E of the wall it flanges, when they differ (two placas of different concretes):
     * its flange is transformed, its width parallel to the neutral axis scaled by it, as a transformed
     * section is. Omitted: the same material, the flange as drawn.
     */
    modularRatio?: number;
}

type Side = 'left' | 'right' | 'top' | 'bottom';

interface SideSpec {
    side: Side;
    available: number;
    border: number;
    direction: 'positive' | 'negative';
}

/**
 * GeometryFuser
 * -------------
 * Única responsabilidad: fusionar una referencia con N contactos.
 * `delimiters` limita cada contacto por el primer delimitador que lo
 * cruce, medido desde el punto de contacto hacia afuera.
 */
export class GeometryFuser {
    static fuseAtContactPoint(
        reference: RawGeometry,
        contacts: FusionContactSpec[],
        delimiters: RawGeometry[] = [],
        trace?: WallTransformationTraceRecorder,
    ): Ring[] {
        const { localRef, pieces, angle, pivot } = this.localPieces(reference, contacts, delimiters, trace);
        const result = pieces.length > 0
            ? PolygonOps.unionAll([localRef, ...pieces])
            : [localRef];

        return result.map((ring) => rotateRing(ring, angle, pivot));
    }

    /** The effective flange of each contact, in global coordinates and not yet joined to the wall. */
    static contributions(
        reference: RawGeometry,
        contacts: FusionContactSpec[],
        delimiters: RawGeometry[] = [],
        trace?: WallTransformationTraceRecorder,
    ): Ring[] {
        const { pieces, angle, pivot } = this.localPieces(reference, contacts, delimiters, trace);
        return pieces.map((ring) => rotateRing(ring, angle, pivot));
    }

    private static localPieces(
        reference: RawGeometry,
        contacts: FusionContactSpec[],
        delimiters: RawGeometry[],
        trace?: WallTransformationTraceRecorder,
    ): { localRef: Ring; pieces: Ring[]; angle: number; pivot: { x: number; y: number } } {
        const refRing = toRing(reference);
        const longitudinalLength = maxWidth(refRing);
        const longitudinalThickness = thicknessOf(refRing);
        const angle = mainAxisAngle(refRing);
        const pivot = centroid(refRing);

        const localRef = rotateRing(refRing, -angle, pivot);
        const localRefBox = boundingBox(localRef);

        // Se rota una sola vez y se excluye la referencia una sola vez
        // (antes esa comparación se repetía dentro del filtro de cada
        // contacto, aunque el resultado nunca cambia entre contactos).
        const referenceHandle = reference.handle;
        const delimiterEntries = delimiters
            .filter((d) => d.handle !== referenceHandle)
            .map((d) => ({ handle: d.handle, ring: rotateRing(toRing(d), -angle, pivot) }));

        // Se recolectan todas las piezas de todos los contactos y se
        // unen en UNA sola llamada a PolygonOps.unionAll al final, en
        // vez de ir uniendo pieza por pieza contra `result` (que puede
        // tener más de un ring intermedio y dejarlos solapados en vez
        // de fusionados — ver el comentario en PolygonOps.unionAll).
        const pieces: Ring[] = [];

        for (const spec of contacts) {
            const contactRingGlobal = toRing(spec.geometry);
            const thickness = thicknessOf(contactRingGlobal);

            const localContact = rotateRing(contactRingGlobal, -angle, pivot);
            const axis = localAxis(localContact);
            const protrusion = axisProtrusion(localRef, localContact, axis);

            const ownDelimiters = delimiterEntries
                .filter((e) => e.handle !== spec.geometry.handle)
                .map((e) => e.ring);

            const sides: SideSpec[] = [];
            if (axis === 'x') {
                if (protrusion.positive > 1e-9) sides.push({ side: 'right', available: protrusion.positive, border: localRefBox.xMax, direction: 'positive' });
                if (protrusion.negative > 1e-9) sides.push({ side: 'left', available: protrusion.negative, border: localRefBox.xMin, direction: 'negative' });
            } else {
                if (protrusion.positive > 1e-9) sides.push({ side: 'top', available: protrusion.positive, border: localRefBox.yMax, direction: 'positive' });
                if (protrusion.negative > 1e-9) sides.push({ side: 'bottom', available: protrusion.negative, border: localRefBox.yMin, direction: 'negative' });
            }

            for (const { side, available, border, direction } of sides) {
                const minGap = epsilonFor(localRefBox);
                const delimiterDistance = firstDelimiterDistance(localContact, ownDelimiters, axis, direction, border, minGap);
                const cappedAvailable = Math.min(available, delimiterDistance);


                const requested = spec.lengthLimiter(thickness, cappedAvailable, { longitudinalLength, longitudinalThickness, longitudinalHandle: reference.handle, reachesDelimiter: delimiterDistance <= available });
                if (!Number.isFinite(requested) || requested < 0) throw new RangeError(`Invalid transverse length for ${spec.geometry.handle}.`);
                const extraLength = Math.min(cappedAvailable, requested);
                if (extraLength === 0) continue;
                const clipped = transformedWidth(clipBySide(localContact, side, localRefBox, extraLength), side, border, spec.modularRatio);

                pieces.push(...clipped);
                for (const polygon of clipped) trace?.recordEffectiveContribution({ sourceHandle: spec.geometry.handle, side, thickness,
                    availableLength: available, boundedLength: cappedAvailable, usedLength: extraLength,
                    polygon: rotateRing(polygon, angle, pivot) });
            }
        }

        return { localRef, pieces, angle, pivot };
    }
}

function clipBySide(ring: Ring, side: Side, box: ReturnType<typeof boundingBox>, extraLength: number): Ring[] {
    const epsilon = epsilonFor(box);

    switch (side) {
        case 'right': return PolygonOps.clipToBand(ring, 'x', box.xMax - epsilon, box.xMax + extraLength);
        case 'left': return PolygonOps.clipToBand(ring, 'x', box.xMin - extraLength, box.xMin + epsilon);
        case 'top': return PolygonOps.clipToBand(ring, 'y', box.yMax - epsilon, box.yMax + extraLength);
        case 'bottom': return PolygonOps.clipToBand(ring, 'y', box.yMin - extraLength, box.yMin + epsilon);
    }
}

/**
 * A flange of another material, transformed: its extent across the wall (local y, parallel to the neutral axis of
 * in-plane bending) scaled by the modular ratio, from the face it stands on; a collinear piece, about its own axis.
 */
function transformedWidth(rings: Ring[], side: Side, border: number, ratio: number | undefined): Ring[] {
    if (ratio === undefined || ratio === 1) return rings;
    if (!(ratio > 0) || !Number.isFinite(ratio)) throw new RangeError('La relación de módulos de un ala debe ser positiva.');
    return rings.map((ring) => {
        const ys = ring.map((point) => point.y), anchor = side === 'top' || side === 'bottom' ? border : (Math.min(...ys) + Math.max(...ys)) / 2;
        return ring.map((point) => ({ ...point, y: anchor + ratio * (point.y - anchor) }));
    });
}
