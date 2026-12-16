import type { SpatialStructuralModel } from '@app-alba/structural-core/domain/types';

export type EtabsRigidArmMode = 'stiffness' | 'end-offsets';
export interface EtabsLintelOffsets {
  startNodeId: string;
  endNodeId: string;
  length1: number;
  length2: number;
}

/** Collapse arms into scalar offsets only when they lie on the lintel axis. */
export function prepareEtabsRigidArms(model: SpatialStructuralModel, mode: EtabsRigidArmMode) {
  if (mode !== 'stiffness' && mode !== 'end-offsets') throw new Error('rigidArmMode must be stiffness or end-offsets.');
  if (mode === 'stiffness') return undefined;
  const nodes = new Map(model.nodes.map(node => [node.id, node]));
  const arms = new Map(model.rigidArms.map(arm => [arm.id, arm]));
  // By wall: arms of two walls that cross share the node there, each going on to its own wall.
  const parents = new Map(model.rigidArms.map(arm => [`${arm.wallId}|${arm.faceNodeId}`, arm.centerNodeId]));
  const root = (initial: string, wallId: string) => {
    let id = initial;
    const seen = new Set<string>();
    while (parents.has(`${wallId}|${id}`)) {
      if (seen.has(id)) throw new Error('Cyclic rigid-arm chain.');
      seen.add(id); id = parents.get(`${wallId}|${id}`)!;
    }
    return id;
  };
  const plan = new Map<string, EtabsLintelOffsets>();
  for (const lintel of model.lintels) {
    const a = lintel.startArmId ? arms.get(lintel.startArmId) : undefined, b = lintel.endArmId ? arms.get(lintel.endArmId) : undefined;
    if ((lintel.startArmId && !a) || (lintel.endArmId && !b)) throw new Error(`Lintel ${lintel.id} references a missing arm.`);
    const startNodeId = root(a?.centerNodeId ?? lintel.startNodeId, lintel.startWallId), endNodeId = root(b?.centerNodeId ?? lintel.endNodeId, lintel.endWallId);
    const start = nodes.get(startNodeId)!, end = nodes.get(endNodeId)!;
    const faceA = nodes.get(lintel.startNodeId)!, faceB = nodes.get(lintel.endNodeId)!;
    const length = Math.hypot(end.x - start.x, end.y - start.y, end.z - start.z);
    if (!(length > 1e-8)) throw new Error(`Invalid offset span for ${lintel.id}.`);
    const unit = { x: (end.x - start.x) / length, y: (end.y - start.y) / length, z: (end.z - start.z) / length };
    const project = (point: typeof start) => {
      const delta = { x: point.x - start.x, y: point.y - start.y, z: point.z - start.z };
      const along = delta.x * unit.x + delta.y * unit.y + delta.z * unit.z;
      if (Math.hypot(delta.x - along * unit.x, delta.y - along * unit.y, delta.z - along * unit.z) > 1e-6) {
        throw new Error(`Lintel ${lintel.id} has eccentric/non-collinear arms; use rigidArmMode: stiffness.`);
      }
      return along;
    };
    const length1 = project(faceA), endFace = project(faceB), length2 = length - endFace;
    if (length1 < -1e-6 || length2 < -1e-6 || !(endFace - length1 > 1e-8)
      || Math.abs(endFace - length1 - lintel.clearLength) > 1e-6) {
      throw new Error(`Lintel ${lintel.id} cannot use end offsets; use stiffness.`);
    }
    plan.set(lintel.id, { startNodeId, endNodeId, length1: Math.max(0, length1), length2: Math.max(0, length2) });
  }
  return plan;
}
