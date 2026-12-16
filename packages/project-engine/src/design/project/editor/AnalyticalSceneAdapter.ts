import type { SceneBar, SceneMarker, ScenePoint, SolidEntity } from './sceneTypes.js';
import type { AnalyticalBarKind, AnalyticalFrame, AnalyticalModelGraph, EngineCaseSummary } from '../../../shared/contracts.js';

const STYLE: Readonly<Record<AnalyticalBarKind, { color: string; width: number }>> = {
  'wall-x': { color: '#2f6fb0', width: 3 },
  'wall-y': { color: '#c8643c', width: 3 },
  arm: { color: '#5f6368', width: 5 },
  lintel: { color: '#2a9d76', width: 2 },
  sill: { color: '#8a6fc0', width: 2 },
  'frame-column': { color: '#b5442e', width: 4 },
  'frame-beam': { color: '#2d7f8c', width: 3 },
  'frame-brace': { color: '#c79a14', width: 3 },
  'frame-link': { color: '#5f6368', width: 5 },
  stair: { color: '#7d8796', width: 3 },
};
const MASTER_COLOR = '#6a5acd', SUPPORT_COLOR = '#1c2228', JOINT_COLOR = '#b5442e';
/** The colour each kind of bar of the model is drawn with, here and wherever the model is shown. */
export const analyticalColor = (kind: AnalyticalBarKind): string => STYLE[kind].color;
/** The colours of the master nodes and of the supports. */
export const ANALYTICAL_NODE_COLORS = { master: MASTER_COLOR, support: SUPPORT_COLOR } as const;

type Motion = EngineCaseSummary['levels'];
/** What the engine gives of a mode, node by node. */
type NodeMotion = ReadonlyMap<string, { ux: number; uy: number; uz: number }>;

/**
 * How a point moves with the diaphragms: rigidly with the level it is on, and in proportion to the
 * height between two levels, as the fixed base stays still. The solvers keep the true displacements
 * of the nodes between levels; here it is a drawing, not a result.
 */
export function pointMotion(graph: AnalyticalModelGraph, motion: Motion, point: ScenePoint): ScenePoint {
  const floors = graph.masters.flatMap((master) => {
    const level = motion.find((item) => item.levelId === master.levelId);
    return level ? [{ master, level }] : [];
  }).sort((a, b) => a.master.z - b.master.z);
  const atFloor = (index: number) => {
    const floor = floors[index];
    if (!floor) return { x: 0, y: 0 };
    return { x: floor.level.ux - floor.level.rz * (point.y - floor.master.y), y: floor.level.uy + floor.level.rz * (point.x - floor.master.x) };
  };
  const tolerance = 1e-6;
  let above = floors.findIndex((floor) => floor.master.z >= point.z - tolerance);
  if (above < 0) above = floors.length - 1;
  const lowerZ = above > 0 ? floors[above - 1]!.master.z : graph.baseElevation, upperZ = floors[above]?.master.z ?? lowerZ;
  const t = upperZ > lowerZ ? Math.min(1, Math.max(0, (point.z - lowerZ) / (upperZ - lowerZ))) : 1;
  const lower = atFloor(above - 1), upper = atFloor(above);
  return { x: lower.x + (upper.x - lower.x) * t, y: lower.y + (upper.y - lower.y) * t, z: 0 };
}

/** Node by node where the engine gives it; otherwise from the motion of the diaphragms. */
function moved(graph: AnalyticalModelGraph, motion: Motion, nodes: NodeMotion | undefined, nodeId: string | undefined, point: ScenePoint): ScenePoint {
  const node = nodeId ? nodes?.get(nodeId) : undefined;
  return node ? { x: node.ux, y: node.uy, z: node.uz } : pointMotion(graph, motion, point);
}

/** The lines of the walls' mesh, each edge once: what a wall of shells is drawn as among the bars. */
function meshBars(graph: AnalyticalModelGraph, motion?: Motion, nodes?: NodeMotion): SceneBar[] {
  const edges = new Map<string, SceneBar>();
  for (const panel of graph.panels ?? []) panel.nodeIds.forEach((startId, n) => {
    const k = (n + 1) % panel.nodeIds.length, endId = panel.nodeIds[k]!, key = startId < endId ? `${startId}|${endId}` : `${endId}|${startId}`;
    if (edges.has(key)) return;
    const start = panel.corners[n]!, end = panel.corners[k]!, style = STYLE[panel.direction === 'x' ? 'wall-x' : 'wall-y'];
    edges.set(key, { id: `mesh-${key}`, start, end, color: style.color, width: 1, selectId: `${panel.levelId}/${panel.wallId}`,
      ...(motion ? { displacement: { start: moved(graph, motion, nodes, startId, start), end: moved(graph, motion, nodes, endId, end) } } : {}) });
  });
  return [...edges.values()];
}

export function analyticalBars(graph: AnalyticalModelGraph, motion?: Motion, nodes?: NodeMotion): SceneBar[] {
  return [...meshBars(graph, motion, nodes), ...graph.frames.map((frame) => ({
    id: frame.id,
    start: frame.start,
    end: frame.end,
    ...STYLE[frame.kind],
    ...(frame.wallId ?? frame.memberId ? { selectId: `${frame.levelId}/${frame.wallId ?? frame.memberId}` } : {}),
    ...(motion ? { displacement: { start: moved(graph, motion, nodes, frame.startNodeId, frame.start), end: moved(graph, motion, nodes, frame.endNodeId, frame.end) } } : {}),
  }))];
}

/** Every member with the dimensions of the analytical model, around its bar: extruding moves nothing off the model. */
export function analyticalSolids(graph: AnalyticalModelGraph): SolidEntity[] {
  // A wall's shell as the slab of masonry it is: its foot in plan, as thick as the wall, as high as the panel.
  const panels = (graph.panels ?? []).map((panel): SolidEntity => {
    const [a, b, , d] = panel.corners as [ScenePoint, ScenePoint, ScenePoint, ScenePoint], run = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const nx = -(b.y - a.y) / run * panel.thickness / 2, ny = (b.x - a.x) / run * panel.thickness / 2, kind = panel.direction === 'x' ? 'wall-x' : 'wall-y';
    return { id: panel.id, category: kind, layer: kind, levelId: panel.levelId, color: STYLE[kind].color, closed: true, elevation: Math.min(a.z, d.z), height: Math.abs(d.z - a.z),
      points: [{ x: a.x + nx, y: a.y + ny }, { x: b.x + nx, y: b.y + ny }, { x: b.x - nx, y: b.y - ny }, { x: a.x - nx, y: a.y - ny }] };
  });
  return [...panels, ...graph.frames.flatMap(frame => {
    const prism = analyticalPrism(frame);
    return prism ? [{
      id: frame.id, category: frame.kind, layer: frame.kind, levelId: frame.levelId,
      color: STYLE[frame.kind].color, closed: true, ...prism,
    }] : [];
  })];
}

/** The solid a bar is drawn as: its section along it, its plan outline with the height it rises from where it starts. m. */
export function analyticalPrism(frame: AnalyticalFrame): Pick<SolidEntity, 'points' | 'elevation' | 'height'> | undefined {
  const { start, end, section } = frame;
  const dx = end.x - start.x, dy = end.y - start.y, dz = end.z - start.z;
  const length = Math.hypot(dx, dy), tolerance = 1e-8;
  if (length <= tolerance && Math.abs(dz) > tolerance) {
    const elevation = Math.min(start.z, end.z), height = Math.abs(dz);
    if (!section || !validDimensions(section)) return undefined;
    if (section.angle !== undefined) {
      // A column: its depth along the angle of its section, turned as it is in the plan.
      const u = { x: Math.cos(section.angle) * section.depth / 2, y: Math.sin(section.angle) * section.depth / 2 }, v = { x: -Math.sin(section.angle) * section.width / 2, y: Math.cos(section.angle) * section.width / 2 };
      return { elevation, height, points: [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => ({ x: start.x + a! * u.x + b! * v.x, y: start.y + a! * u.y + b! * v.y })) };
    }
    const halfX = (section.direction === 'x' ? section.depth : section.width) / 2;
    const halfY = (section.direction === 'y' ? section.depth : section.width) / 2;
    return { elevation, height, points: [
      { x: start.x - halfX, y: start.y - halfY }, { x: start.x + halfX, y: start.y - halfY },
      { x: start.x + halfX, y: start.y + halfY }, { x: start.x - halfX, y: start.y + halfY },
    ] };
  }
  if (length <= tolerance || Math.abs(dz) > tolerance || !section || !validDimensions(section)) return undefined;
  const nx = -dy / length * section.width / 2, ny = dx / length * section.width / 2;
  return {
    elevation: start.z + (section.bottomOffset ?? -section.depth / 2), height: section.depth,
    points: [
      { x: start.x + nx, y: start.y + ny }, { x: end.x + nx, y: end.y + ny },
      { x: end.x - nx, y: end.y - ny }, { x: start.x - nx, y: start.y - ny },
    ],
  };
}

function validDimensions(section: NonNullable<AnalyticalFrame['section']>): boolean {
  return Number.isFinite(section.width) && section.width > 0 && Number.isFinite(section.depth) && section.depth > 0;
}

export function analyticalMarkers(graph: AnalyticalModelGraph, motion?: Motion): SceneMarker[] {
  // The nodes of the frame members, one each: what shows that a beam and a column share a joint.
  const joints = new Map(graph.frames.filter((frame) => frame.memberId).flatMap((frame) => [[frame.startNodeId!, frame.start], [frame.endNodeId!, frame.end]] as const));
  return [
    ...[...joints].map(([id, point]): SceneMarker => ({ id: `joint-${id}`, kind: 'node', point, color: JOINT_COLOR, ...(motion ? { displacement: pointMotion(graph, motion, point) } : {}) })),
    ...graph.masters.map((master): SceneMarker => ({ id: `master-${master.levelId}`, kind: 'node', point: { x: master.x, y: master.y, z: master.z }, color: MASTER_COLOR,
      ...(motion ? { displacement: pointMotion(graph, motion, master) } : {}) })),
    ...graph.supports.map((support, index): SceneMarker => ({ id: `support-${index}`, kind: 'support', point: support, color: SUPPORT_COLOR })),
  ];
}

/** Level of a selectable bar, from the id `level/wall` it is selected by. */
export const analyticalLevelOf = (selectId: string) => selectId.slice(0, selectId.indexOf('/'));
