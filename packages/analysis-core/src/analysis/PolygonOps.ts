import { robustDifference, robustIntersection, robustUnion } from "./RobustPolygonClipping.js";
import type {
  Pair,
  Ring as ClipRing,
  Polygon as ClipPolygon,
  MultiPolygon as ClipMultiPolygon,
} from "polygon-clipping";
export type Ring = { x: number; y: number }[];
export interface PolygonOperationOptions {
  relativeTolerance?: number;
}
/** Operands share one local frame: tolerances are relative to geometric extent, not drawing units. */
/** The pieces of an operation, each its outer ring and its holes, in the coordinates given. */
function regions(
  rings: Ring[],
  kind: "union" | "intersection" | "difference",
  options: PolygonOperationOptions,
): Ring[][] {
  if (!rings.length) return [];
  const points = rings.flat();
  if (points.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y)))
    throw new Error("Nonfinite polygon coordinate");
  const x0 = Math.min(...points.map((p) => p.x)),
    y0 = Math.min(...points.map((p) => p.y)),
    scale = Math.max(
      Math.max(...points.map((p) => p.x)) - x0,
      Math.max(...points.map((p) => p.y)) - y0,
    );
  if (!(scale > 0)) throw new Error("Degenerate polygon extent");
  const tolerance = options.relativeTolerance ?? 1e-10;
  if (
    !Number.isFinite(tolerance) ||
    tolerance < 32 * Number.EPSILON ||
    tolerance >= 0.01
  )
    throw new Error("Invalid relative polygon tolerance");
  const polygons: ClipPolygon[] = rings.map((r) => {
    if (r.length < 3) throw new Error("Polygon requires three points");
    const result: Pair[] = r.map((p) => [
      Math.round((p.x - x0) / scale / tolerance) * tolerance,
      Math.round((p.y - y0) / scale / tolerance) * tolerance,
    ]);
    const a = result[0]!,
      b = result.at(-1)!;
    if (a[0] !== b[0] || a[1] !== b[1]) result.push([...a]);
    return [result];
  });
  const [first, ...rest] = polygons;
  const output: ClipMultiPolygon =
    kind === "union"
      ? robustUnion(first!, ...rest)
      : kind === "difference"
        ? robustDifference(first!, ...rest)
        : robustIntersection(first!, ...rest);
  return output.map((p) =>
    p.map((ring) => ring.map(([x, y]) => ({ x: x0 + x * scale, y: y0 + y * scale }))),
  );
}
/** The outer ring of each piece of an operation. */
function operation(
  rings: Ring[],
  kind: "union" | "intersection" | "difference",
  options: PolygonOperationOptions,
): Ring[] {
  return regions(rings, kind, options).map((piece) => piece[0]!);
}
export class PolygonOps {
  static union(
    a: Ring,
    b: Ring,
    options: PolygonOperationOptions = {},
  ): Ring[] {
    return operation([a, b], "union", options);
  }
  static intersection(
    a: Ring,
    b: Ring,
    options: PolygonOperationOptions = {},
  ): Ring[] {
    return operation([a, b], "intersection", options);
  }
  /** The subject less every clip: the outer ring of each piece left, as the other operations give. */
  static difference(
    subject: Ring,
    clips: Ring[],
    options: PolygonOperationOptions = {},
  ): Ring[] {
    return clips.length ? operation([subject, ...clips], "difference", options) : [subject];
  }
  static unionAll(
    rings: Ring[],
    options: PolygonOperationOptions = {},
  ): Ring[] {
    return operation(rings, "union", options);
  }
  /** The union of the rings as its pieces, each its outer ring and the holes it closes: unionAll keeps only the outer ones. */
  static unionRegions(
    rings: Ring[],
    options: PolygonOperationOptions = {},
  ): { outer: Ring; holes: Ring[] }[] {
    return regions(rings, "union", options).map(([outer, ...holes]) => ({ outer: outer!, holes }));
  }
  static clipToBand(
    ring: Ring,
    axis: "x" | "y",
    min: number,
    max: number,
    options: PolygonOperationOptions = {},
  ): Ring[] {
    if (!Number.isFinite(min) || !Number.isFinite(max) || max < min)
      throw new Error("Invalid clipping interval");
    if (!ring.length || max === min) return [];
    const other = axis === "x" ? "y" : "x",
      low = Math.min(...ring.map((p) => p[other])),
      high = Math.max(...ring.map((p) => p[other])),
      margin =
        Math.max(
          high - low,
          Math.max(...ring.map((p) => p[axis])) -
            Math.min(...ring.map((p) => p[axis])),
        ) * 0.01;
    const band =
      axis === "x"
        ? [
            { x: min, y: low - margin },
            { x: max, y: low - margin },
            { x: max, y: high + margin },
            { x: min, y: high + margin },
          ]
        : [
            { x: low - margin, y: min },
            { x: high + margin, y: min },
            { x: high + margin, y: max },
            { x: low - margin, y: max },
          ];
    return this.intersection(ring, band, options);
  }
}
