import type { SpatialRigidSoleraArm, SpatialStructuralModel } from '../domain/types.js';

export class SpatialStabilityValidator {
  public assertStable(model: SpatialStructuralModel, tolerance = 1e-8): void {
    const nodes = new Map(model.nodes.map((node) => [node.id, node]));
    const arms = new Map(model.rigidArms.map((arm) => [arm.id, arm]));
    const lintels = new Map(model.lintels.map((lintel) => [lintel.id, lintel]));
    if (nodes.size !== model.nodes.length) throw new Error('The spatial model contains duplicate node ids.');
    if (arms.size !== model.rigidArms.length) throw new Error('The spatial model contains duplicate rigid-arm ids.');
    if (lintels.size !== model.lintels.length) throw new Error('The spatial model contains duplicate lintel ids.');
    for (const id of model.fixedNodeIds) if (!nodes.has(id)) throw new Error(`Fixed node ${id} does not exist.`);
    const connected = new Set<string>();
    // The nodes of each wall modelled as shells, by its id: where its lintels and columns bear on it.
    const shellNodes = new Map<string, Set<string>>();
    for (const panel of model.shells?.panels ?? []) {
      requireNodes(nodes, panel.id, ...panel.nodeIds);
      if (new Set(panel.nodeIds).size !== 4) throw new Error(`Panel ${panel.id} has repeated nodes.`);
      if (!(panel.thickness > 0 && panel.material.elasticModulus > 0)) throw new Error(`Panel ${panel.id} has invalid stiffness.`);
      for (const id of panel.nodeIds) { connected.add(id); shellNodes.set(panel.wallId, (shellNodes.get(panel.wallId) ?? new Set()).add(id)); }
    }
    for (const cut of model.shells?.cuts ?? []) requireNodes(nodes, `${cut.wallId}:${cut.levelId}`, ...cut.nodeIds);
    for (const pier of model.wallPiers) {
      requireNodes(nodes, pier.id, pier.startNodeId, pier.endNodeId);
      connected.add(pier.startNodeId); connected.add(pier.endNodeId);
      if (!(pier.section.area > 0 && pier.section.bendingInertia > 0 && pier.section.effectiveShearArea > 0)) throw new Error(`Pier ${pier.id} has invalid stiffness.`);
      if (pier.stiffnessFactor !== undefined && (!Number.isFinite(pier.stiffnessFactor) || pier.stiffnessFactor <= 1)) throw new Error(`Pier ${pier.id} has invalid rigid-zone stiffness.`);
    }
    for (const lintel of model.lintels) {
      requireNodes(nodes, lintel.id, lintel.startNodeId, lintel.endNodeId, ...lintel.throughNodeIds ?? []);
      connected.add(lintel.startNodeId); connected.add(lintel.endNodeId);
      for (const id of lintel.throughNodeIds ?? []) connected.add(id);
      if (!(lintel.clearLength > tolerance)) throw new Error(`Lintel ${lintel.id} has invalid length.`);
      for (const [armId, nodeId, wallId] of [[lintel.startArmId, lintel.startNodeId, lintel.startWallId], [lintel.endArmId, lintel.endNodeId, lintel.endWallId]] as const) {
        if (armId) {
          const arm = arms.get(armId);
          if (!arm || arm.faceNodeId !== nodeId || !arm.lintelIds.includes(lintel.id)) throw new Error(`Lintel ${lintel.id} has an invalid rigid-arm connection.`);
        } else {
          const node = nodes.get(nodeId)!, onShell = node.role === 'shell' && !!shellNodes.get(wallId)?.has(nodeId);
          if (!onShell && (node.role !== 'wall-center' || node.wallId !== wallId || node.levelId !== lintel.levelId)) throw new Error(`Lintel ${lintel.id} has an invalid direct wall connection.`);
        }
      }
    }
    for (const arm of model.rigidArms) {
      requireNodes(nodes, arm.id, arm.centerNodeId, arm.faceNodeId);
      connected.add(arm.centerNodeId); connected.add(arm.faceNodeId);
      if (!(arm.length > tolerance && arm.stiffnessFactor > 1)) throw new Error(`Rigid arm ${arm.id} has invalid geometry or stiffness.`);
      for (const lintelId of arm.lintelIds) if (!lintels.has(lintelId)) throw new Error(`Rigid arm ${arm.id} references missing lintel ${lintelId}.`);
    }
    for (const floor of model.floorConstraints) {
      requireNodes(nodes, floor.levelId, floor.masterNodeId, ...floor.constrainedNodeIds);
      if (floor.constrainedNodeIds.length === 0) throw new Error(`Floor ${floor.levelId} has no constrained wall nodes.`);
      connected.add(floor.masterNodeId);
    }
    const allIds = [...model.wallPiers, ...model.lintels, ...model.rigidArms, ...model.sillFrames ?? []].map(frame => frame.id);
    if (new Set(allIds).size !== allIds.length) throw new Error('Duplicate structural frame ids.');
    for (const frame of model.sillFrames ?? []) {
      requireNodes(nodes, frame.id, frame.startNodeId, frame.endNodeId);
      const a = nodes.get(frame.startNodeId)!, b = nodes.get(frame.endNodeId)!;
      if (!(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) > tolerance)) throw new Error(`Alfeizar ${frame.id}: longitud nula.`);
      if (Object.values(frame.section).some(value => !(value > 0) || !Number.isFinite(value))) throw new Error(`Alfeizar ${frame.id}: propiedades invalidas.`);
      if (frame.stiffnessFactor !== undefined && (!Number.isFinite(frame.stiffnessFactor) || frame.stiffnessFactor <= 1)) throw new Error(`Alfeizar ${frame.id}: factor de rigidez invalido.`);
      connected.add(frame.startNodeId); connected.add(frame.endNodeId);
    }
    for (const frame of model.frames ?? []) {
      requireNodes(nodes, frame.id, frame.startNodeId, frame.endNodeId);
      const a = nodes.get(frame.startNodeId)!, b = nodes.get(frame.endNodeId)!;
      if (!(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) > tolerance)) throw new Error(`Pórtico ${frame.id}: longitud nula.`);
      connected.add(frame.startNodeId); connected.add(frame.endNodeId);
    }
    for (const node of model.nodes) if (!connected.has(node.id)) throw new Error(`Node ${node.id} is disconnected.`);
    for (const load of model.loads) if (!nodes.has(load.nodeId)) throw new Error(`Load ${load.caseId}:${load.levelId} references a missing node.`);
    assertRigidArmsDoNotOverlap(model.rigidArms, tolerance);
    assertTorsionalResistance(model, nodes, tolerance);
  }
}

function requireNodes(nodes: ReadonlyMap<string, unknown>, owner: string, ...ids: readonly string[]): void {
  for (const id of ids) if (!nodes.has(id)) throw new Error(`${owner} references missing node ${id}.`);
}

function assertRigidArmsDoNotOverlap(arms: readonly SpatialRigidSoleraArm[], tolerance: number): void {
  for (let i = 0; i < arms.length; i++) for (let j = i + 1; j < arms.length; j++) {
    const a = arms[i]!; const b = arms[j]!;
    if (a.levelId !== b.levelId || a.direction !== b.direction || a.wallId === b.wallId) continue;
    const axis = a.direction === 'x' ? 'x' : 'y';
    const perpendicular = a.direction === 'x' ? 'y' : 'x';
    if (Math.abs(a.center[perpendicular] - b.center[perpendicular]) > tolerance) continue;
    const overlap = Math.min(Math.max(a.center[axis], a.face[axis]), Math.max(b.center[axis], b.face[axis]))
      - Math.max(Math.min(a.center[axis], a.face[axis]), Math.min(b.center[axis], b.face[axis]));
    if (overlap > tolerance) throw new Error(`Rigid arms ${a.id} and ${b.id} overlap.`);
  }
}

function assertTorsionalResistance(model: SpatialStructuralModel, nodes: ReadonlyMap<string, { x: number; y: number }>, tolerance: number): void {
  for (const floor of model.floorConstraints) {
    const master = nodes.get(floor.masterNodeId)!;
    // Each wall where it acts: an equivalent pier at its node, a wall of shells at its cut's centroid.
    const walls = [...model.wallPiers.filter((pier) => pier.levelId === floor.levelId).map((pier) => ({ direction: pier.direction, at: nodes.get(pier.endNodeId)! })),
      ...(model.shells?.cuts ?? []).filter((cut) => cut.levelId === floor.levelId).map((cut) => ({ direction: cut.direction, at: cut.centroid }))];
    const lever = walls.reduce((sum, { direction, at }) => {
      const offset = direction === 'x' ? at.y - master.y : at.x - master.x;
      return sum + offset * offset;
    }, 0) + (model.frames ?? []).filter((frame) => frame.levelId === floor.levelId && frame.role === 'column').reduce((sum, column) => {
      // A column resists in both directions: its whole plan distance is a lever arm.
      const node = nodes.get(column.endNodeId)!;
      return sum + (node.x - master.x) ** 2 + (node.y - master.y) ** 2;
    }, 0);
    if (!(lever > tolerance * tolerance)) throw new Error(`Floor ${floor.levelId} has no geometric lever arm for torsional resistance.`);
  }
}
