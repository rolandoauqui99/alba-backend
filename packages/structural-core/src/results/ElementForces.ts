/**
 * The local forces at the ends of an element, as OpenSees gives them on the element: N, V2, V3, T, M2, M3 at its
 * start, then the same at its end. Signed in a static case; in a modal one, each the magnitude its modes combine to.
 * kN, m.
 */
export interface ElementEndForces {
  elementId: string;
  forces: readonly number[];
}

/** The internal forces of the section, in the order of the end forces: N (tension +), V2, V3, T, M2, M3. */
export type InternalForces = readonly [number, number, number, number, number, number];

const COMPONENTS = [0, 1, 2, 3, 4, 5] as const;

/**
 * The internal forces at a fraction of the length from the start, from the end forces: the section's are those on
 * the end beyond it, so they run from minus the start's to the end's. Exact with no load along the element, as the
 * models load only their nodes: N, V and T stay, M changes linearly.
 */
export function internalForcesAt(end: ElementEndForces, at: number): InternalForces {
  return COMPONENTS.map((k) => (1 - at) * -end.forces[k]! + at * end.forces[k + 6]!) as unknown as InternalForces;
}

/**
 * Of a modal case, whose end forces are magnitudes without sign: the largest each internal force reaches at that
 * fraction of the length. The combination of forces linear along the element is convex along it, so the line
 * between its values at the ends is never under it.
 */
export function internalForceBoundsAt(end: ElementEndForces, at: number): InternalForces {
  return COMPONENTS.map((k) => (1 - at) * Math.abs(end.forces[k]!) + at * Math.abs(end.forces[k + 6]!)) as unknown as InternalForces;
}
