import type { Point2, SpatialFrameSection } from '../domain/types.js';
import { sectionTorsionConstant } from './SectionTorsion.js';
import { sectionPolygon } from './WideColumnSectionFactory.js';

/**
 * The section of a vertical member from its outline in plan, in the local axes of a column turned 0 (2 along X,
 * 3 along Y, as CSI and the engines take them): its area, the shear areas of its shape along X and Y, its inertias about
 * Y (I33, bending along X) and about X (I22), and its Saint-Venant constant.
 */
export function polygonFrameSection(outline: readonly Point2[], owner: string): SpatialFrameSection {
  const polygon = sectionPolygon(outline), area = polygon.A();
  if (!(area > 0)) throw new RangeError(`${owner}: su sección no tiene área.`);
  return { area, as2: area * polygon.kx(), as3: area * polygon.ky(), i22: polygon.Ix(), i33: polygon.Iy(), torsion: sectionTorsionConstant(polygon.points, owner) };
}
