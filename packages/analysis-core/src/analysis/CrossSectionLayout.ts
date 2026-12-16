import type { Ring } from './PolygonOps.js';
import type { BoundingBox } from './geometryMath.js';

interface Bar { pieces: Ring[]; xMin: number; xMax: number }

/**
 * Centres every perpendicular bar of a section on the wall axis, keeping its length.
 *
 * Works in the wall's local frame (wall along x, thickness across y). A bar is the set of
 * pieces (transverse flanges, transformed columns) that cross the wall over the same x
 * range, together with the strip of wall they cross. Its length is measured from its lowest
 * to its highest point, wall strip included; the bar is translated across the wall until its
 * middle lies on the wall axis. The strip of wall it used to occupy travels with it, so the
 * bar stays continuous. Pieces that do not reach beyond the wall faces are left in place.
 */
export function centerAcrossWall(pieces: readonly Ring[], wall: BoundingBox, onShift?: (piece: Ring, shift: number) => void): Ring[] {
    const axis = (wall.yMin + wall.yMax) / 2;
    const tolerance = Math.max(wall.xMax - wall.xMin, wall.yMax - wall.yMin) * 1e-9;
    return groupByOverlap(pieces, tolerance).flatMap((bar) => {
        const ys = bar.pieces.flat().map((p) => p.y);
        const low = Math.min(wall.yMin, ...ys), high = Math.max(wall.yMax, ...ys);
        const shift = axis - (low + high) / 2;
        if (Math.abs(shift) <= tolerance) return bar.pieces;
        for (const piece of bar.pieces) onShift?.(piece, shift);
        const moved = bar.pieces.map((ring) => ring.map((p) => ({ x: p.x, y: p.y + shift })));
        // Where every piece of the bar overlaps, the bar crossed the wall: carry that strip along.
        const strip = crossing(bar);
        return [...moved, rectangle(strip.xMin, strip.xMax, wall.yMin + shift, wall.yMax + shift)];
    });
}

/** Pieces whose x ranges overlap belong to the same bar. */
function groupByOverlap(pieces: readonly Ring[], tolerance: number): Bar[] {
    const bars: Bar[] = [];
    for (const ring of pieces) {
        const xs = ring.map((p) => p.x);
        let bar: Bar = { pieces: [ring], xMin: Math.min(...xs), xMax: Math.max(...xs) };
        for (const other of [...bars]) {
            if (other.xMax - bar.xMin <= tolerance || bar.xMax - other.xMin <= tolerance) continue;
            bars.splice(bars.indexOf(other), 1);
            bar = { pieces: [...other.pieces, ...bar.pieces], xMin: Math.min(other.xMin, bar.xMin), xMax: Math.max(other.xMax, bar.xMax) };
        }
        bars.push(bar);
    }
    return bars;
}

function crossing(bar: Bar): { xMin: number; xMax: number } {
    const ranges = bar.pieces.map((ring) => ({ xMin: Math.min(...ring.map((p) => p.x)), xMax: Math.max(...ring.map((p) => p.x)) }));
    const xMin = Math.max(...ranges.map((r) => r.xMin)), xMax = Math.min(...ranges.map((r) => r.xMax));
    return xMax > xMin ? { xMin, xMax } : { xMin: bar.xMin, xMax: bar.xMax };
}

function rectangle(xMin: number, xMax: number, yMin: number, yMax: number): Ring {
    return [{ x: xMin, y: yMin }, { x: xMax, y: yMin }, { x: xMax, y: yMax }, { x: xMin, y: yMax }];
}
