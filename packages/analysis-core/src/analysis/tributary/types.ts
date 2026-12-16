import type { RawGeometry } from '../../contracts/GeometrySource.js';
import type { GeometrySelector } from '../../contracts/GeometrySource.js';
import type { Ring } from '../PolygonOps.js';

export type SlabLoadBehavior =
    | { type: 'bidirectional' }
    | { type: 'unidirectional'; spanDirection: 'x' | 'y'; thickness: number };

export interface TributarySourceSelectors {
    /** Optional explicit slab polygons. When omitted, closed panels are inferred from supports. */
    slabs?: GeometrySelector;
    wallsX?: GeometrySelector;
    wallsY?: GeometrySelector;
    lintels?: GeometrySelector;
    /** Window sills use the same tributary partition as lintels. */
    sills?: GeometrySelector;
    beams?: GeometrySelector;
}

export interface TributaryAnalysisOptions {
    sources: TributarySourceSelectors;
    slabBehavior: SlabLoadBehavior | ((slab: RawGeometry) => SlabLoadBehavior);
    contactTolerance?: number;
    /** Maximum gap accepted between collinear support segments when closing an implicit panel. */
    closureTolerance?: number;
    areaTolerance?: number;
}

/** A beam bounds a slab panel along its whole length, as a wall does. */
export type TributarySupportKind = 'wall-x' | 'wall-y' | 'lintel' | 'beam';

export interface TributarySupport {
    geometry: RawGeometry;
    kind: TributarySupportKind;
    role?: 'sill';
}

export interface TributaryCell {
    /** Stable domain identifier assigned with TAGENTITY; null when the support is not tagged. */
    supportTag: string | null;
    /** AutoCAD entity handle retained for drawing and exact entity lookup. */
    supportHandle: string;
    supportKind: TributarySupportKind;
    polygon: Ring;
    area: number;
    /** What of it lies in front of each lintel half handed to its wall: the lintel carries it there. */
    lintelShares?: readonly { lintelHandle: string; polygon: Ring; area: number }[];
}

export interface SlabTributaryResult {
    slabHandle: string;
    slabPolygon: Ring;
    slabArea: number;
    cells: TributaryCell[];
    assignedArea: number;
    unassignedArea: number;
    warnings: string[];
}

export interface TributaryAnalysisResult {
    slabs: SlabTributaryResult[];
    warnings: string[];
}
