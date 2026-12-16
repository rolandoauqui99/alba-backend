/**
 * Where the bars of a face of a stirruped section lie, as they are tied on site and as masonry-design sets them out:
 * each corner bar in the bend of its stirrup, touching its inside at 45 degrees; the others against the straight leg,
 * evenly between the corner ones. The bend is the stirrup's inside diameter; a bar wider than it sits against both legs.
 */
export interface FaceBar { side: number; inset: number }

/** How far a bar's centre sits in from the faces of the section: at a corner, and along a face. */
export function stirrupInsets(cover: number, stirrup: number, diameter: number, bendInside: number): { corner: number; face: number } {
  const bend = bendInside / 2, radius = diameter / 2, face = cover + stirrup + radius;
  return { corner: bend > radius ? cover + stirrup + bend - (bend - radius) / Math.SQRT2 : face, face };
}

/**
 * The bars of one face across a section of that width, from its middle: where each is across it, and how far in from
 * the face it runs along. One bar alone lies in the middle, against the leg.
 */
export function faceBars(width: number, insets: { corner: number; face: number }, count: number): FaceBar[] {
  if (count <= 1) return [{ side: 0, inset: insets.face }];
  const outer = width / 2 - insets.corner;
  return Array.from({ length: count }, (_, n) => ({ side: -outer + 2 * outer * n / (count - 1), inset: n === 0 || n === count - 1 ? insets.corner : insets.face }));
}
