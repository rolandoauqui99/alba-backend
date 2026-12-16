/**
 * The sections of a slab: a T, the rib of a ribbed slab with its share of the topping, or a rectangle, a strip of a solid
 * slab or a rib where its flange is in tension. Flexure by E.060 10.2 with the rectangular stress block, φ = 0,9; the
 * properties a deflection asks for, gross and cracked. Coherent units throughout.
 */

/** A section: the width of its web and of its flange in compression, the flange's thickness, and its height. A rectangle has no flange. */
export interface SlabSectionShape { web: number; height: number; flange?: { width: number; thickness: number } }

const PHI = 0.9;

/** E.060 10.2.7.3: β1, 0,85 up to 28 MPa and 0,05 less for each 7 MPa over it, no less than 0,65; its two stresses given in the caller's units. */
export const beta1 = (fc: number, start: number, step: number) => Math.max(0.65, Math.min(0.85, 0.85 - 0.05 * Math.max(0, fc - start) / step));

/** The compression the section's block gives at depth a, and its arm from the top. */
function block(shape: SlabSectionShape, fc: number, a: number) {
  const f = shape.flange;
  if (!f || a <= f.thickness) { const b = f ? f.width : shape.web; return { force: 0.85 * fc * b * a, arm: a / 2 }; }
  const overhang = 0.85 * fc * (f.width - shape.web) * f.thickness, web = 0.85 * fc * shape.web * a;
  return { force: overhang + web, arm: (overhang * f.thickness / 2 + web * a / 2) / (overhang + web) };
}

/** φMn of the section with that steel at depth d; zero when it cannot reach it. */
export function flexureCapacity(shape: SlabSectionShape, fc: number, fy: number, d: number, steel: number): number {
  const tension = steel * fy, f = shape.flange;
  // The depth of the block that balances the steel: in the flange, or below it.
  const inFlange = f ? tension / (0.85 * fc * f.width) : tension / (0.85 * fc * shape.web);
  const a = !f || inFlange <= f.thickness ? inFlange : (tension - 0.85 * fc * (f.width - shape.web) * f.thickness) / (0.85 * fc * shape.web);
  if (!(a > 0) || a > d) return 0;
  return PHI * tension * (d - block(shape, fc, a).arm);
}

/** The steel φMn = Mu asks at depth d; undefined when the section cannot hold it. */
export function requiredSteel(shape: SlabSectionShape, fc: number, fy: number, d: number, moment: number): number | undefined {
  const target = Math.abs(moment);
  if (target <= 0) return 0;
  // φMn grows with the steel until the block reaches d: bisection on the area.
  // At most the steel whose block reaches d.
  let low = 0, high = block(shape, fc, d).force / fy;
  if (flexureCapacity(shape, fc, fy, d, high * 0.999) < target) return undefined;
  for (let i = 0; i < 100; i++) { const mid = (low + high) / 2; if (flexureCapacity(shape, fc, fy, d, mid) >= target) high = mid; else low = mid; }
  return high;
}

/** E.060 10.3.4: no more steel than 0,75 of the balanced steel, the strain of the concrete 0,003 when the steel yields. */
export function maximumSteel(shape: SlabSectionShape, fc: number, fy: number, es: number, d: number, b1: number): number {
  const c = 0.003 / (0.003 + fy / es) * d;
  return 0.75 * block(shape, fc, b1 * c).force / fy;
}

/** The gross section: its area, the depth of its centroid from the top, and its moment of inertia. */
export function grossSection(shape: SlabSectionShape) {
  const f = shape.flange, parts = f
    ? [{ b: f.width, h: f.thickness, y: f.thickness / 2 }, { b: shape.web, h: shape.height - f.thickness, y: f.thickness + (shape.height - f.thickness) / 2 }]
    : [{ b: shape.web, h: shape.height, y: shape.height / 2 }];
  const area = parts.reduce((sum, p) => sum + p.b * p.h, 0), top = parts.reduce((sum, p) => sum + p.b * p.h * p.y, 0) / area;
  const inertia = parts.reduce((sum, p) => sum + p.b * p.h ** 3 / 12 + p.b * p.h * (p.y - top) ** 2, 0);
  return { area, top, inertia };
}

/**
 * E.060 9.6.2.3: the moment that cracks the section, fr·Ig/yt, fr = 0,62 √f'c (the coefficient given in the caller's
 * units), its fibre in tension below (sagging) or above (hogging).
 */
export function crackingMoment(shape: SlabSectionShape, fc: number, coefficient: number, hogging: boolean): number {
  const { top, inertia } = grossSection(shape);
  return coefficient * Math.sqrt(fc) * inertia / (hogging ? top : shape.height - top);
}

/** The cracked transformed section with its steel at depth d, the modular ratio n: the inertia about its neutral axis. */
export function crackedInertia(shape: SlabSectionShape, n: number, d: number, steel: number): number {
  const f = shape.flange, ns = n * steel;
  // The neutral axis c: the compression's first moment equal to the steel's.
  const rectangle = (b: number) => (-ns + Math.sqrt(ns * ns + 2 * b * ns * d)) / b;
  let c = rectangle(f ? f.width : shape.web);
  if (f && c > f.thickness) {
    // In the web: (bf − bw)·hf·(c − hf/2) + bw·c²/2 = n·As·(d − c).
    const bw = shape.web, over = (f.width - bw) * f.thickness, qa = bw / 2, qb = over + ns, qc = -(over * f.thickness / 2 + ns * d);
    c = (-qb + Math.sqrt(qb * qb - 4 * qa * qc)) / (2 * qa);
    return (f.width - bw) * f.thickness ** 3 / 12 + (f.width - bw) * f.thickness * (c - f.thickness / 2) ** 2 + bw * c ** 3 / 3 + ns * (d - c) ** 2;
  }
  const b = f ? f.width : shape.web;
  return b * c ** 3 / 3 + ns * (d - c) ** 2;
}
