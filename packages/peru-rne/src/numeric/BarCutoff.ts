/**
 * Where a span's hogging moment changes sign, and how far its bars above must run into it. Coherent units throughout.
 */

/**
 * The point of inflection from one end of a span: the moment there `near` (hogging, as a magnitude), at the far end
 * `far`, a uniform load w on it, so that M(x) = −near + R x − w x²/2 with R = wL/2 + (near − far)/L. The whole span
 * when it does not change sign in it.
 */
export function inflectionFromEnd(near: number, far: number, load: number, length: number): number {
  if (!(near > 0)) return 0;
  const reaction = load * length / 2 + (near - far) / length;
  if (!(load > 0)) return reaction > 0 ? Math.min(length, near / reaction) : length;
  const discriminant = reaction * reaction - 2 * load * near;
  return discriminant < 0 ? length : Math.min(length, (reaction - Math.sqrt(discriminant)) / load);
}

/**
 * The point of inflection from one end of a span whose moments are given at its ends and at its middle: the parabola
 * M(x) = −near (1 − x/L) − far x/L + 4 M0 x (L − x)/L², M0 = middle + (near + far)/2. The whole span when it does not
 * change sign in it.
 */
export function inflectionFromMoments(near: number, far: number, middle: number, length: number): number {
  if (!(near > 0)) return 0;
  const m0 = middle + (near + far) / 2, a = 4 * m0 / length ** 2, b = (near - far + 4 * m0) / length;
  if (!(a > 0)) return length;
  const discriminant = b * b - 4 * a * near;
  return discriminant < 0 ? length : Math.min(length, (b - Math.sqrt(discriminant)) / (2 * a));
}

/**
 * E.060 12.12: the bars for a hogging moment run into the span from the face of the support as far as they develop
 * (12.12.2, by 12.1 and 12.10.3), and past the point of inflection by d, 12 db or ln/16, the greatest (12.12.3), all of
 * them and not a third: no farther than the span.
 */
export function negativeBarLength(inflection: number, development: number, depth: number, diameter: number, clearSpan: number): number {
  return Math.min(clearSpan, Math.max(development, inflection + Math.max(depth, 12 * diameter, clearSpan / 16)));
}
