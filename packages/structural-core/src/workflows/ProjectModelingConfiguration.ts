import type { WallSectionOptions } from '../geometry/WallSectionPolicy.js';

/** Physical/analytical choices shared by every engine and by drawing/report preparation. */
/**
 * How the walls are modelled: as equivalent piers at the centroid of their transformed sections, joined to their
 * lintels by rigid arms (San Bartolomé), or as shells.
 */
export type WallRepresentation = 'equivalent-frame' | 'shell';

export interface ProjectModelingConfiguration {
  rigidArmMode?: 'stiffness'|'end-offsets';
  /** Unset: equivalent frame. */
  wallRepresentation?: WallRepresentation;
  /** The largest side of a wall's shells, m; unset, 0.5. */
  shellMeshSize?: number;
  wallSections?: WallSectionOptions;
  /** Share of the in-plane stiffness a wall keeps about its other axis, in (0, 1]; 1e-8 by default. */
  outOfPlaneStiffnessRatio?: number;
}

/** New neutral settings take precedence; old TypeScript callers remain compatible. */
export function resolveProjectModeling(project: {modeling?:ProjectModelingConfiguration;etabs?:{modeling?:ProjectModelingConfiguration}}): ProjectModelingConfiguration {
  return {...project.etabs?.modeling,...project.modeling};
}
