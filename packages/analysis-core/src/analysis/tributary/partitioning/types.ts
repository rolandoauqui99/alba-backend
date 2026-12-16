import type { Ring } from '../../PolygonOps.js';

export interface Point2D { x: number; y: number }

export interface PanoWallEdge {
    id: string;
    p1: Point2D;
    p2: Point2D;
    isDintel?: boolean;
    /** Physical member depth normal to its bearing direction; absent for abstract boundary edges. */
    bearingDepth?: number;
    /** Midpoint of the complete physical lintel, before clipping or splitting its contact faces. */
    lintelMidpoint?: Point2D;
    /** Wall connected to each lintel endpoint, resolved before clipping it to a panel. */
    /** True only when end walls were resolved from the current physical geometry,
     * including receivers whose faces do not lie on this panel. Legacy hints stay advisory. */
    endOwnersResolved?: boolean;
    startWallId?: string;
    endWallId?: string;
    /** A cut through the panel, not a member: it competes for area to hand it on, and no lintel bears on it. */
    placeholder?: boolean;
}

/**
 * A wall's tributary area; or, naming a lintel, the share of it in front of a half of that lintel handed to the wall:
 * no area of its own, only what of the wall's the lintel carries to it.
 */
export interface WallTributaryArea { wallId: string; polygon: Ring; lintelId?: string }
export interface InwardLine { a: number; b: number; c: number }
export interface OwnedBoundarySpan {
    ownerId: string;
    p1: Point2D;
    p2: Point2D;
    /** Half-lintel transferred to `ownerId`; the owner wall itself is not on this span. */
    lintel?: boolean;
    /** The stretches of it that are lintel halves handed to its wall, each with its lintel. */
    lintels?: { lintelId: string; p1: Point2D; p2: Point2D }[];
}
export interface BoundaryLineGroup { line: InwardLine; spans: OwnedBoundarySpan[] }
