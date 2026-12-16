import {composeColumnFlanges,type ColumnBandReplacement} from './ColumnFlangeComposition.js';
import type {TransverseLengthLimiter} from './TransverseLength.js';
import { type RawGeometry } from '../contracts/GeometrySource.js';
import { type Ring } from './PolygonOps.js';
import { PolygonOps } from './PolygonOps.js';
import { WallTransformationTraceRecorder, type WallTransformationTrace, type TransformedColumnTrace } from './WallTransformationTrace.js';
import { toRing, boundingBox, rotateRing, computeLocalFrame, toLocalBox, type LocalFrame } from './geometryMath.js';
import { ContactDetector } from './ContactDetector.js';
import { GeometryFuser, type FusionContactSpec } from './GeometryFuser.js';
import { EndElementDetector, type EndElementMatch } from './EndElementDetector.js';
import { TransformedSectionBuilder, type AdjacentTransverse } from './TransformedSectionBuilder.js';
import { centerAcrossWall } from './CrossSectionLayout.js';

/**
 * Where flanges and transformed columns sit across the wall:
 * - 'adjacent' (default): flanges on their physical side, columns toward the free side.
 * - 'centered': each bar they form across the wall keeps its length and is centred on the wall axis.
 */
export type SectionPlacement = 'adjacent' | 'centered';
export interface EndSectionOptions {
    transformationFactor: number;
    placement?: SectionPlacement;
}

export interface WallFusionResult {
    reference: RawGeometry;
    contactCount: number;
    polygons: Ring[];
    trace?: WallTransformationTrace;
}

/** E of a transverse wall over E of the wall it flanges; omitted or 1 where both are of one material. */
export type ModularRatio = (transverse: RawGeometry, reference: RawGeometry) => number | undefined;

export class WallFusionService {
    static fuseAll(
        mainWalls: RawGeometry[],
        transverseWalls: RawGeometry[],
        lengthLimiter: TransverseLengthLimiter,
        contactTolerance = 0.02,
        extraDelimiters: RawGeometry[] = [],
        captureTrace = false,
        modularRatio?: ModularRatio,
    ): WallFusionResult[] {
        const allWalls = [...mainWalls, ...transverseWalls, ...extraDelimiters];

        return mainWalls.map((reference) => {
            const contacts = ContactDetector.findContacts(reference, transverseWalls, contactTolerance);
            const specs = this.contactSpecs(contacts.map((contact) => contact.candidate), lengthLimiter, reference, modularRatio);

            const recorder = captureTrace ? new WallTransformationTraceRecorder(contacts.map(contact => contact.candidate)) : undefined;
            const polygons = GeometryFuser.fuseAtContactPoint(reference, specs, allWalls, recorder);

            return { reference, contactCount: contacts.length, polygons, ...(recorder ? { trace: recorder.finish(polygons) } : {}) };
        });
    }

    static fuseAllWithEndSections(
        mainWalls: RawGeometry[],
        transverseWalls: RawGeometry[],
        endElements: RawGeometry[],
        eligibleHandles: Set<string>,
        lengthLimiter: TransverseLengthLimiter,
        /** The factor alone, or the factor with the placement mode. */
        transformation: number | EndSectionOptions,
        contactTolerance = 0.02,
        endTolerance = 0.02,
        captureTrace = false,
        modularRatio?: ModularRatio,
    ): WallFusionResult[] {
        const eligible = endElements.filter((e) => eligibleHandles.has(e.handle));
        const options: EndSectionOptions = typeof transformation === 'number' ? { transformationFactor: transformation } : transformation;
        const { transformationFactor, placement = 'adjacent' } = options;
        if (placement !== 'adjacent' && placement !== 'centered') throw new Error('placement debe ser adjacent o centered');

        const delimiters = [...mainWalls, ...transverseWalls, ...endElements];
        return mainWalls.map((reference) => {
            const frame = computeLocalFrame(reference);
            const contacts = ContactDetector.findContacts(reference, transverseWalls, contactTolerance);
            const recorder = captureTrace ? new WallTransformationTraceRecorder(contacts.map(contact => contact.candidate)) : undefined;
            // Evaluate each flange once, independently of the requested placement.
            const flanges = GeometryFuser.contributions(reference,
                this.contactSpecs(contacts.map(contact => contact.candidate), lengthLimiter, reference, modularRatio), delimiters, recorder);
            const physicalWall = toRing(reference);
            const effectiveSection = flanges.length ? PolygonOps.unionAll([physicalWall, ...flanges]) : [physicalWall];
            const trace = recorder?.finish(effectiveSection);
            const matches = [
                ...EndElementDetector.findAtEnds(reference, eligible, endTolerance, frame),
                ...EndElementDetector.findInterior(reference, eligible, endTolerance, frame),
            ];
            const localColumns: Ring[] = [];
            const replacements: ColumnBandReplacement[] = [];
            const columns: TransformedColumnTrace[] = [];
            for (const match of matches) {
                const nearbyTransverse = this.findTransverseAt(reference, contacts.map(contact => contact.candidate), match, contactTolerance, frame);
                const tolerance = Math.max(frame.refBox.xMax-frame.refBox.xMin,frame.refBox.yMax-frame.refBox.yMin)*1e-9;
                const boxes = nearbyTransverse.map(wall => toLocalBox(frame, wall));
                // Count occupied geometric sides, not objects: one continuous wall can form both flanges.
                const positive = boxes.some(box => box.yMax > frame.refBox.yMax+tolerance);
                const negative = boxes.some(box => box.yMin < frame.refBox.yMin-tolerance);
                const adjacency: AdjacentTransverse = positive && negative ? 'bothSides' : positive || negative ? 'oneSide' : 'none';
                const occupiedSide = adjacency === 'oneSide' ? positive ? 'positive' as const : 'negative' as const : undefined;
                const { polygon, originalBox } = TransformedSectionBuilder.build(reference, match, adjacency, occupiedSide, { transformationFactor }, frame);
                const local = rotateRing(polygon, -frame.angle, frame.pivot);
                localColumns.push(local);
                replacements.push({original:originalBox,transformed:boundingBox(local)});
                if (trace) columns.push({ source: match.element, position: match.end, adjacency,
                    ...(occupiedSide ? { occupiedSide } : {}), factor: transformationFactor, placement,
                    thickness: originalBox.yMax - originalBox.yMin, alongWallLength: match.alongWallLength, polygon });
            }
            if (!matches.length && placement === 'adjacent') return {reference,contactCount:contacts.length,polygons:effectiveSection,...(trace?{trace}:{})};
            const localFlanges = flanges.map(ring => rotateRing(ring, -frame.angle, frame.pivot));
            const composed = [...composeColumnFlanges(localFlanges,replacements), ...localColumns];
            const laid = placement === 'centered' ? centerAcrossWall(composed,frame.refBox,(ring,shift)=>{
                const index=localColumns.indexOf(ring);
                if(index>=0 && columns[index]) columns[index]!.polygon=rotateRing(ring.map(point=>({x:point.x,y:point.y+shift})),frame.angle,frame.pivot);
            }) : composed;
            const polygons = PolygonOps.unionAll([physicalWall,...laid.map(ring=>rotateRing(ring,frame.angle,frame.pivot))]);
            return { reference, contactCount: contacts.length, polygons,
                ...(trace ? {trace:structuredClone({...trace,columns,finalSection:polygons})} : {}) };
        });
    }

    private static contactSpecs(
        transverse: RawGeometry[],
        lengthLimiter: TransverseLengthLimiter,
        reference?: RawGeometry,
        modularRatio?: ModularRatio,
    ): FusionContactSpec[] {
        return transverse.map((geometry) => {
            const ratio = reference && modularRatio?.(geometry, reference);
            return ratio === undefined || ratio === 1 ? { geometry, lengthLimiter } : { geometry, lengthLimiter, modularRatio: ratio };
        });
    }

    private static findTransverseAt(
        reference: RawGeometry,
        transverseWalls: RawGeometry[],
        match: EndElementMatch,
        tolerance: number,
        frame?: LocalFrame
    ): RawGeometry[] {
        const f = frame ?? computeLocalFrame(reference);
        const refBox = f.refBox;

        const isIntermediate = match.end === 'intermediate';
        const edgeX = match.end === 'start' ? refBox.xMin : refBox.xMax;

        return transverseWalls.filter((candidate) => {
                const box = toLocalBox(f, candidate);

                if (isIntermediate) {
                    return box.xMax >= match.localXMin - tolerance
                        && box.xMin <= match.localXMax + tolerance;
                }

                const candidateEdge = match.end === 'start' ? box.xMin : box.xMax;
                return Math.abs(candidateEdge - edgeX) <= match.thickness + tolerance;
            });
    }
}
