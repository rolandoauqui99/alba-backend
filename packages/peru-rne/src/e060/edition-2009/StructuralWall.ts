/**
 * E.060 (2009) 21.9.6.3: the effective flange of a structural wall, in compression and in tension, extends from the
 * face of the web the lesser of half the distance to the web of an adjacent wall and 10 % of the total height of
 * the wall. A flange that reaches no adjacent web is limited by where it ends and by the 10 %.
 */
export function effectiveWallFlangeLength(input: { availableLength: number; reachesAdjacentWeb: boolean; wallHeight: number }): number {
  return Math.min(input.reachesAdjacentWeb ? input.availableLength / 2 : input.availableLength, 0.1 * input.wallHeight);
}
