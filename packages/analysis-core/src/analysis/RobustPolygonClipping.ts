import polygonClipping from 'polygon-clipping';
import type { MultiPolygon, Pair, Polygon } from 'polygon-clipping';
import { PlanarPolygonBoolean } from './PlanarPolygonBoolean.js';

/**
 * polygon-clipping works in floating point and gives up when edges nearly coincide without doing so
 * exactly, as happens between walls of a real drawing. Only then are those edges made one, and
 * everything else keeps its exact result.
 */
const gaveUp = (error: unknown) => error instanceof Error && /^Unable to /.test(error.message);

/** Coordinates this close, relative to the extent, are the same edge: 2 micrometres in 20 m. */
const SAME_EDGE = 1e-7;

/** Those near misses would otherwise stay as gaps, and leave parts of a section disconnected. */
function withEdgesJoined(polygons: readonly Polygon[]): Polygon[] {
    const pairs = polygons.flat(2);
    const span = (axis: 0 | 1) => Math.max(...pairs.map((pair) => pair[axis])) - Math.min(...pairs.map((pair) => pair[axis]));
    const reach = SAME_EDGE * Math.max(span(0), span(1));
    const joined = (axis: 0 | 1) => {
        const values = [...new Set(pairs.map((pair) => pair[axis]))].sort((a, b) => a - b);
        const replacement = new Map<number, number>();
        let edge = values[0] ?? 0;
        for (const value of values) {
            if (value - edge > reach) edge = value;
            replacement.set(value, edge);
        }
        return replacement;
    };
    const xs = joined(0);
    const ys = joined(1);
    return polygons.map((polygon) => polygon.map((ring) => ring.map(([x, y]): Pair => [xs.get(x)!, ys.get(y)!])));
}

const closed = (result: MultiPolygon): MultiPolygon => result.map((polygon) => polygon.map((ring) => {
    const [first, last]: (Pair | undefined)[] = [ring[0], ring[ring.length - 1]];
    return first && last && (first[0] !== last[0] || first[1] !== last[1]) ? [...ring, [...first] as Pair] : ring;
}));

/** With the edges now exact the library usually succeeds; integer topology is the last resort. */
function retried(library: () => MultiPolygon, integer: () => MultiPolygon): MultiPolygon {
    try {
        return library();
    } catch (error) {
        if (!gaveUp(error)) throw error;
        return closed(integer());
    }
}

export function robustUnion(first: Polygon, ...rest: Polygon[]): MultiPolygon {
    try {
        return polygonClipping.union(first, ...rest);
    } catch (error) {
        if (!gaveUp(error)) throw error;
        const [subject, ...others] = withEdgesJoined([first, ...rest]);
        return retried(() => polygonClipping.union(subject!, ...others), () => new PlanarPolygonBoolean().union([subject!, ...others]));
    }
}

export function robustIntersection(first: Polygon, ...rest: Polygon[]): MultiPolygon {
    try {
        return polygonClipping.intersection(first, ...rest);
    } catch (error) {
        if (!gaveUp(error)) throw error;
        const [subject, ...others] = withEdgesJoined([first, ...rest]);
        const boolean = new PlanarPolygonBoolean();
        return retried(() => polygonClipping.intersection(subject!, ...others), () => others.reduce<MultiPolygon>((current, polygon) => boolean.intersection(current, [polygon]), [subject!]));
    }
}

/** The first polygon less the others. */
export function robustDifference(subject: Polygon, ...clips: Polygon[]): MultiPolygon {
    try {
        return polygonClipping.difference(subject, ...clips);
    } catch (error) {
        if (!gaveUp(error)) throw error;
        const [first, ...others] = withEdgesJoined([subject, ...clips]);
        return retried(() => polygonClipping.difference(first!, ...others), () => new PlanarPolygonBoolean().difference([first!], others));
    }
}
