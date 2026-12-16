/**
 * Saint-Venant constant J of a solid rectangle a by b, by the series of its exact solution kept to its first terms
 * (Roark): J = a·b³·(1/3 − 0.21·(b/a)·(1 − (b/a)⁴/12)), a the longer side and b the shorter.
 */
export function rectangleTorsionConstant(width: number, depth: number): number {
  const long = Math.max(width, depth), short = Math.min(width, depth), ratio = short / long;
  return long * short ** 3 * (1 / 3 - 0.21 * ratio * (1 - ratio ** 4 / 12));
}
