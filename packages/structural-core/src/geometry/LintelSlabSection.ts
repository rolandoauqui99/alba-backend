import { Polygon, PolygonOps } from '@app-alba/analysis-core';
import { rectangleTorsionConstant } from './RectangleTorsion.js';
import { sectionTorsionConstant } from './SectionTorsion.js';
import type { Point2, SpatialFrameSection } from '../domain/types.js';

/**
 * How much of the slab works with a lintel cast with it, for the stiffness of the analysis model (San Bartolomé,
 * Construcciones de Albañilería, Ch. 4; Hernández Pinedo, Ch. 4): on each side that has slab, a flange as thick as the
 * slab that collaborates and as wide as `perSide` times that thickness. The lintel becomes a T inside the building and
 * an L on its edge. Its design stays with its own rectangle.
 */
export interface LintelSlabFlanges {
  /** Width of each flange, in slab thicknesses: 4 in the sources. */
  perSide: number;
  /** The thickness of slab beside the lintel on each side, 0 where there is none. */
  sides: readonly [number, number];
  /**
   * How the J of the T or L is had: solved on its outline (absent), or the sum of the rectangles it is made of, a little
   * less since it leaves out where they meet.
   */
  torsion?: 'section' | 'rectangles';
}

/** The outline of a lintel's section, and what it is: its rectangle, or a T or an L with the slab beside it. */
export interface LintelShape { ring: Point2[]; kind: 'rectangle' | 'L' | 'T' }

const rectangle = (x0: number, x1: number, y0: number, y1: number) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];

/**
 * The rectangles a lintel's section is made of, its top at the slab's: its own, and a flange on each side that has slab.
 * Exact, as drawn: what is joined with other parts before a single union, which rounds.
 */
export function lintelParts(width: number, depth: number, slab: LintelSlabFlanges | undefined, id: string): Point2[][] {
  if (!(width > 0) || !(depth > 0)) throw new Error(`Dintel ${id}: ancho y peralte positivos.`);
  const half = width / 2;
  const parts = [rectangle(-half, half, -depth, 0)];
  slab?.sides.forEach((thickness, n) => {
    const flange = Math.min(thickness, depth), reach = slab.perSide * flange;
    if (!(flange > 0) || !(reach > 0)) return;
    parts.push(n === 0 ? rectangle(-half - reach, -half, -flange, 0) : rectangle(half, half + reach, -flange, 0));
  });
  return parts;
}

/**
 * The outline of a lintel `width` wide and `depth` deep, its top at the slab's: across it x, up it y. With the slab
 * beside it, a flange on each side that has some; a flat lintel, as deep as the slab or less, has none below its depth.
 */
export function lintelShape(width: number, depth: number, slab: LintelSlabFlanges | undefined, id: string): LintelShape {
  const parts = lintelParts(width, depth, slab, id);
  if (parts.length === 1) return { ring: parts[0]!, kind: 'rectangle' };
  const rings = PolygonOps.unionAll(parts);
  if (rings.length !== 1) throw new Error(`Dintel ${id}: la sección con losa colaborante no es continua.`);
  return { ring: rings[0]!, kind: parts.length === 3 ? 'T' : 'L' };
}

/**
 * The properties of the section of a horizontal frame from its outline, across it x and up it y: local 2 vertical, so
 * A2 the vertical shear area and I33 the inertia in its own vertical plane. J solved on the outline unless given.
 */
export function horizontalFrameSection(ring: readonly Point2[], owner: string, torsion?: number): SpatialFrameSection {
  const p = new Polygon([...ring]);
  return { area: p.A(), as2: p.A() * p.ky(), as3: p.A() * p.kx(), i22: p.Iy(), i33: p.Ix(), torsion: torsion ?? sectionTorsionConstant(p.points, owner) };
}

/**
 * J of a lintel with its slab as the sum of the rectangles it is made of. With the same slab on each side that has some,
 * the slab across the whole width and the web below it; otherwise the web its whole depth and each flange beside it.
 */
function rectanglesTorsion(width: number, depth: number, { perSide, sides }: LintelSlabFlanges): number {
  const flanges = sides.map((thickness) => Math.min(thickness, depth)), [left, right] = flanges as [number, number];
  const reach = (thickness: number) => thickness > 0 ? perSide * thickness : 0;
  if (left === right || !(left > 0) || !(right > 0)) {
    const slab = Math.max(left, right), stem = depth - slab;
    return rectangleTorsionConstant(width + reach(left) + reach(right), slab) + (stem > 0 ? rectangleTorsionConstant(width, stem) : 0);
  }
  return rectangleTorsionConstant(width, depth) + flanges.reduce((sum, thickness) => sum + rectangleTorsionConstant(reach(thickness), thickness), 0);
}

/**
 * The section a lintel is analysed with: its rectangle, with J by the formula the engines take it with; or, with the
 * slab that collaborates with it, the T or the L, with J as the slab asks.
 */
export function lintelSection(width: number, depth: number, slab: LintelSlabFlanges | undefined, id: string): { shape: LintelShape; properties: SpatialFrameSection } {
  const shape = lintelShape(width, depth, slab, id);
  const torsion = shape.kind === 'rectangle' ? rectangleTorsionConstant(width, depth) : slab?.torsion === 'rectangles' ? rectanglesTorsion(width, depth, slab) : undefined;
  return { shape, properties: horizontalFrameSection(shape.ring, `Dintel ${id}`, torsion) };
}

/** The section a lintel is analysed with when the slab collaborates with it; none while it is its rectangle alone. */
export function lintelSlabSection(width: number, depth: number, slab: LintelSlabFlanges, id: string): SpatialFrameSection | undefined {
  const { shape, properties } = lintelSection(width, depth, slab, id);
  return shape.kind === 'rectangle' ? undefined : properties;
}
