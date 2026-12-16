import type { SpatialStructuralModel, SpatialWallCut, WallStoryAction } from '../domain/types.js';

/** Fx, Fy, Fz, Mx, My, Mz at a node, in global axes. */
export type NodalForce = readonly [number, number, number, number, number, number];

/**
 * The forces of an element at its nodes, in global axes, as the element's stiffness gives them (K·u): those its nodes
 * exert on it. Every engine gives its elements' this way, shells and frames alike.
 */
export interface ElementNodalForces {
  elementId: string;
  nodes: readonly { nodeId: string; force: NodalForce }[];
}

type Vector = [number, number, number];
type Located = { x: number; y: number; z: number };

const cross = (a: Vector, b: readonly number[]): Vector => [a[1] * b[2]! - a[2] * b[1]!, a[2] * b[0]! - a[0] * b[2]!, a[0] * b[1]! - a[1] * b[0]!];
const dot = (a: Vector, b: Vector) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/**
 * A wall's actions at a cut, from the forces of the elements just above it at the nodes on it: what the wall below
 * holds the part above with, reduced to the cut's centroid. Signed as WallStoryAction asks, as an equivalent pier's
 * are: the axial force positive in compression; the shear positive where the wall carries a load along +X or +Y; the
 * moment positive where that same shear, from above, bends the wall.
 */
export function wallCutAction(cut: SpatialWallCut, nodes: ReadonlyMap<string, Located>, forces: ReadonlyMap<string, ElementNodalForces>): WallStoryAction {
  const on = new Set(cut.nodeIds), resultant: Vector = [0, 0, 0], moment: Vector = [0, 0, 0];
  for (const elementId of cut.elementIds) {
    const element = forces.get(elementId);
    if (!element) throw new Error(`Muro ${cut.wallId}, ${cut.levelId}: faltan las fuerzas del elemento ${elementId}.`);
    for (const { nodeId, force } of element.nodes) {
      if (!on.has(nodeId)) continue;
      const node = nodes.get(nodeId);
      if (!node) throw new Error(`Muro ${cut.wallId}, ${cut.levelId}: el nodo ${nodeId} no está en el modelo.`);
      const arm: Vector = [node.x - cut.centroid.x, node.y - cut.centroid.y, node.z - cut.centroid.z], own = cross(arm, force);
      resultant[0] += force[0]; resultant[1] += force[1]; resultant[2] += force[2];
      moment[0] += own[0] + force[3]; moment[1] += own[1] + force[4]; moment[2] += own[2] + force[5];
    }
  }
  return wallActionAt(cut, resultant, moment);
}

/**
 * A wall's actions from what the wall below holds the part above its cut with, in global axes: the resultant force,
 * and its moment about the cut's centroid. As an engine's own section cut gives them, or as they are summed here.
 */
export function wallActionAt(cut: Pick<SpatialWallCut, 'wallId' | 'levelId' | 'direction'>, resultant: readonly [number, number, number], moment: readonly [number, number, number]): WallStoryAction {
  // Along the wall, and the axis it bends about in its plane: z × along.
  const along: Vector = cut.direction === 'x' ? [1, 0, 0] : [0, 1, 0], about: Vector = [-along[1], along[0], 0];
  const signedAxial = resultant[2], signedShear = -dot([...resultant], along), signedMoment = -dot([...moment], about);
  return { wallId: cut.wallId, levelId: cut.levelId, direction: cut.direction, station: 'bottom',
    axial: Math.abs(signedAxial), signedAxial, shear: Math.abs(signedShear), signedShear, moment: Math.abs(signedMoment), signedMoment };
}

/** Every wall's actions of every storey of a model of shells, from its elements' nodal forces. */
export function wallCutActions(model: SpatialStructuralModel, forces: readonly ElementNodalForces[]): WallStoryAction[] {
  const nodes = new Map(model.nodes.map((node) => [node.id, node])), byElement = new Map(forces.map((element) => [element.elementId, element]));
  return (model.shells?.cuts ?? []).map((cut) => wallCutAction(cut, nodes, byElement));
}
