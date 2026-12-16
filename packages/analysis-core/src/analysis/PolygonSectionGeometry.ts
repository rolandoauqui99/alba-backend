import { Polygon } from "@rolandoauqui99/geometry-ts";
export interface SectionPoint {
  x: number;
  y: number;
}
export interface PolygonSectionResult {
  area: number;
  centroid: SectionPoint;
  rotationDegrees: number;
  localContour: SectionPoint[];
  width: number;
  depth: number;
  i22: number;
  i33: number;
  as2: number;
  as3: number;
  polarMoment: number;
}
/** Shared polygon mechanics for homogeneous sections; delegates A/C/I/shear to @rolandoauqui99/geometry-ts. */
export class PolygonSectionGeometry {
  normalize(input: readonly SectionPoint[]): SectionPoint[] {
    const pts = input.map((p) => ({ x: p.x, y: p.y }));
    if (
      pts.length > 1 &&
      Math.hypot(pts[0]!.x - pts.at(-1)!.x, pts[0]!.y - pts.at(-1)!.y) < 1e-10
    )
      pts.pop();
    if (
      pts.length < 3 ||
      pts.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y))
    )
      throw new Error("Section requires a finite closed polygon");
    const orient = (a: SectionPoint, b: SectionPoint, c: SectionPoint) =>
      (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    const on = (a: SectionPoint, b: SectionPoint, p: SectionPoint) =>
      Math.abs(orient(a, b, p)) < 1e-12 &&
      p.x >= Math.min(a.x, b.x) - 1e-12 &&
      p.x <= Math.max(a.x, b.x) + 1e-12 &&
      p.y >= Math.min(a.y, b.y) - 1e-12 &&
      p.y <= Math.max(a.y, b.y) + 1e-12;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i]!,
        b = pts[(i + 1) % pts.length]!;
      if (Math.hypot(a.x - b.x, a.y - b.y) < 1e-10)
        throw new Error("Repeated section vertex");
      for (let j = i + 1; j < pts.length; j++) {
        if (j === i + 1 || (i === 0 && j === pts.length - 1)) continue;
        const c = pts[j]!,
          d = pts[(j + 1) % pts.length]!;
        if (
          (orient(a, b, c) * orient(a, b, d) < 0 &&
            orient(c, d, a) * orient(c, d, b) < 0) ||
          on(a, b, c) ||
          on(a, b, d) ||
          on(c, d, a) ||
          on(c, d, b)
        )
          throw new Error("Self-intersecting section");
      }
    }
    return pts;
  }
  centroid(input: readonly SectionPoint[]): SectionPoint {
    const pts = this.normalize(input),
      o = pts[0]!,
      p = new Polygon(pts.map((v) => ({ x: v.x - o.x, y: v.y - o.y })));
    if (!(p.A() > 1e-14)) throw new Error("Degenerate section");
    return { x: p.Cx() + o.x, y: p.Cy() + o.y };
  }
  calculate(input: readonly SectionPoint[]): PolygonSectionResult {
    const points = this.normalize(input),
      centroid = this.centroid(points),
      centred = points.map((p) => ({
        x: p.x - centroid.x,
        y: p.y - centroid.y,
      }));
    let signedArea = 0,
      product = 0;
    for (let i = 0; i < centred.length; i++) {
      const a = centred[i]!,
        b = centred[(i + 1) % centred.length]!,
        c = a.x * b.y - b.x * a.y;
      signedArea += c;
      product +=
        (c * (2 * a.x * a.y + a.x * b.y + b.x * a.y + 2 * b.x * b.y)) / 24;
    }
    product *= Math.sign(signedArea);
    const original = new Polygon(centred);
    // Select principal axes because a general frame section has no I23 input.
    const angle =
      Math.abs(product) < 1e-12 * (original.Ix() + original.Iy())
        ? 0
        : 0.5 * Math.atan2(-2 * product, original.Ix() - original.Iy());
    const co = Math.cos(angle),
      si = Math.sin(angle),
      localContour = centred.map((p) => ({
        x: co * p.x + si * p.y,
        y: -si * p.x + co * p.y,
      })),
      p = new Polygon(localContour),
      area = p.A();
    const result = {
      area,
      centroid,
      rotationDegrees: (angle * 180) / Math.PI,
      localContour,
      width: p.ySpan(),
      depth: p.xSpan(),
      i22: p.Ix(),
      i33: p.Iy(),
      as2: area * p.kx(),
      as3: area * p.ky(),
      polarMoment: p.J(),
    };
    if (
      ![
        result.area,
        result.width,
        result.depth,
        result.i22,
        result.i33,
        result.as2,
        result.as3,
      ].every((v) => Number.isFinite(v) && v > 0)
    )
      throw new Error("Invalid polygon section properties");
    return result;
  }
}
