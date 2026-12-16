import { Polygon } from '@app-alba/analysis-core';
import type { AnalysisDirection, Point2, SpatialFloorConstraint, SpatialLevelInput, SpatialLintelFrameElement, SpatialLintelInput, SpatialNode, SpatialWallInput,
  SpatialWideColumnAnalysisInput, WideColumnSection } from '../domain/types.js';
import { lintelSlabSection } from '../geometry/LintelSlabSection.js';
import { snap } from '../geometry/Snapping.js';

/** What every model of the walls asks of its input, however it models them: ids, levels, walls, lintels and loads. */
export function validateSpatialInput(input: SpatialWideColumnAnalysisInput, base: number, tolerance: number): void {
  if (!input.id.trim()) throw new Error('The spatial structural model requires a non-empty id.');
  // Frames resist in both directions; walls alone need one in each.
  if (!input.frames?.length && (!input.walls.some((wall) => wall.direction === 'x') || !input.walls.some((wall) => wall.direction === 'y'))) {
    throw new Error('A spatial model requires at least one wall in X and one wall in Y.');
  }
  const wallIds = input.walls.length || !input.frames?.length ? uniqueIds(input.walls, 'wall') : new Set<string>();
  if (input.frames?.length) uniqueIds(input.frames, 'frame');
  const levelIds = uniqueIds(input.levels, 'level');
  if (input.loadCases.length) uniqueIds(input.loadCases, 'load case');
  let previous = base;
  for (const level of [...input.levels].sort((a, b) => a.elevation - b.elevation)) {
    if (!(level.elevation > previous + tolerance)) throw new Error(`Level ${level.id} must be above the preceding elevation.`);
    if (!finitePoint(level.centerOfMass)) throw new Error(`Level ${level.id} has an invalid center of mass.`);
    if (level.mass && !(level.mass.translational > 0 && level.mass.rotational >= 0 && Number.isFinite(level.mass.rotational))) {
      throw new Error(`Level ${level.id} has an invalid diaphragm mass.`);
    }
    previous = level.elevation;
  }
  for (const wall of input.walls) {
    if (wall.sectionPolygon.length < 3 || wall.sectionPolygon.some((point) => !finitePoint(point))) throw new Error(`Wall ${wall.id} has an invalid section polygon.`);
    if (!(wall.material.elasticModulus > 0 && wall.material.shearModulus > 0)) throw new Error(`Wall ${wall.id} requires positive E and G.`);
  }
  for (const lintel of input.lintels ?? []) {
    if (!levelIds.has(lintel.levelId) || !wallIds.has(lintel.wallAId) || !wallIds.has(lintel.wallBId)) throw new Error(`Lintel ${lintel.id} has an invalid reference.`);
    if (lintel.wallAId === lintel.wallBId) throw new Error(`Lintel ${lintel.id} must connect two distinct walls.`);
    if ((lintel.startFace && !finitePoint(lintel.startFace)) || (lintel.endFace && !finitePoint(lintel.endFace))) throw new Error(`Lintel ${lintel.id} has invalid face coordinates.`);
    if (!(lintel.width > 0 && lintel.depth > 0 && lintel.material.elasticModulus > 0 && lintel.material.shearModulus > 0)) throw new Error(`Lintel ${lintel.id} has invalid properties.`);
  }
  assertUniqueOptionalIds(input.lintels ?? [], 'lintel');
  for (const loadCase of input.loadCases) {
    for (const load of loadCase.levelLoads) {
      if (!levelIds.has(load.levelId) || ![load.fx, load.fy, load.mz ?? 0].every(Number.isFinite)) throw new Error(`Load case ${loadCase.id} has an invalid load at ${load.levelId}.`);
    }
  }
}

function assertUniqueOptionalIds(items: readonly { id: string }[], kind: string): void {
  const ids = new Set<string>();
  for (const item of items) {
    if (!item.id.trim() || ids.has(item.id)) throw new Error(`Invalid or duplicate ${kind} id: ${item.id}.`);
    ids.add(item.id);
  }
}

function uniqueIds(items: readonly { id: string }[], kind: string): Set<string> {
  if (items.length === 0) throw new Error(`At least one ${kind} is required.`);
  const result = new Set<string>();
  for (const item of items) {
    if (!item.id.trim() || result.has(item.id)) throw new Error(`Invalid or duplicate ${kind} id: ${item.id}.`);
    result.add(item.id);
  }
  return result;
}

export function finitePoint(point: Point2): boolean { return Number.isFinite(point.x) && Number.isFinite(point.y); }
export function axisValue(point: Point2, direction: AnalysisDirection): number { return direction === 'x' ? point.x : point.y; }

/** The wall as drawn, or its section where it has no drawing of its own. */
export const physicalOf = (wall: SpatialWallInput) => new Polygon((wall.physicalPolygon ?? wall.sectionPolygon).map(({ x, y }) => ({ x, y })));

/** Where a wall's actions are taken: its transformed section's centroid along it, its own axis across it. */
export function analyticalCenter(wall: SpatialWallInput, section: WideColumnSection): Point2 {
  const physical = physicalOf(wall);
  return wall.direction === 'x'
    ? { x: section.centroid.x, y: physical.Cy() }
    : { x: physical.Cx(), y: section.centroid.y };
}

/** The section a lintel is analysed with, besides its rectangle: a sill's, or one made of the slab beside it. */
export function equivalentOf(lintel: SpatialLintelInput): Pick<SpatialLintelFrameElement, 'equivalentSection' | 'slab'> {
  if (lintel.equivalentSection) return { equivalentSection: lintel.equivalentSection };
  const section = lintel.slab ? lintelSlabSection(lintel.width, lintel.depth, lintel.slab, lintel.id) : undefined;
  return section ? { equivalentSection: section, slab: lintel.slab! } : {};
}

export function masterNodeIdFor(levelId: string): string { return `MASTER:${levelId}`; }

/**
 * Each level's rigid diaphragm: its master node at the centre of mass, with its mass, and the nodes it holds in plan.
 */
export function floorDiaphragms(levels: readonly SpatialLevelInput[], tolerance: number, constrained: (levelId: string) => readonly string[]): { nodes: SpatialNode[]; floorConstraints: SpatialFloorConstraint[] } {
  const nodes: SpatialNode[] = [];
  const floorConstraints = levels.map((level) => {
    const masterNodeId = masterNodeIdFor(level.id);
    nodes.push({ id: masterNodeId, x: snap(level.centerOfMass.x, tolerance), y: snap(level.centerOfMass.y, tolerance), z: snap(level.elevation, tolerance), role: 'diaphragm-master', levelId: level.id });
    return { levelId: level.id, masterNodeId, constrainedNodeIds: [...constrained(level.id)], coupledDofs: ['ux', 'uy', 'rz'] as const, ...(level.mass ? { mass: { ...level.mass } } : {}) };
  });
  return { nodes, floorConstraints };
}
