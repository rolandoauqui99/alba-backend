import type { ElasticMaterial, Point2, SpatialFrameMember, SpatialFrameSection, SpatialLintelFrameElement, SpatialNode, SpatialShellPanel, SpatialStructuralModel,
  SpatialWallCut, SpatialWallInput, SpatialWideColumnAnalysisInput } from '../domain/types.js';
import { snap } from '../geometry/Snapping.js';
import { WallSupportedFrameDimensions } from '../geometry/WallSupportedFrameDimensions.js';
import { WideColumnSectionFactory } from '../geometry/WideColumnSectionFactory.js';
import { meshKey, meshWalls, type MeshedWall, type WallMesh } from '../geometry/WallShellMesh.js';
import { SpatialStabilityValidator } from '../validation/SpatialStabilityValidator.js';
import { analyticalCenter, equivalentOf, floorDiaphragms, physicalOf, validateSpatialInput } from './SpatialAssemblyCommon.js';
import { spatialLevelLoads } from './SpatialModelLoads.js';

/** A column at the edge of walls: where it stands and how large it is in plan, its section and material, its storeys. */
export interface ShellEdgeColumn { id: string; at: Point2; size: { x: number; y: number }; section: SpatialFrameSection; material: ElasticMaterial; levels?: readonly string[] }
/** The largest side of a panel; the columns at the walls' edges; how close two points are to be one node (1 mm unset). */
export interface ShellModelOptions { target: number; columns?: readonly ShellEdgeColumn[]; tolerance?: number }

type Box = { xMin: number; xMax: number; yMin: number; yMax: number };
const inside = (box: Box, p: Point2, tolerance: number) => p.x >= box.xMin - tolerance && p.x <= box.xMax + tolerance && p.y >= box.yMin - tolerance && p.y <= box.yMax + tolerance;
const overlap = (a: Box, b: Box, tolerance: number) => a.xMin <= b.xMax + tolerance && b.xMin <= a.xMax + tolerance && a.yMin <= b.yMax + tolerance && b.yMin <= a.yMax + tolerance;
const nearest = (values: readonly number[], to: number) => values.reduce<number | undefined>((best, value) => best === undefined || Math.abs(value - to) < Math.abs(best - to) ? value : best, undefined);

/**
 * The walls as shells in one mesh, as the plan's axes meet: each wall along its axis, from end to end, its ends carried
 * to the column or to the axis of the wall across it they stand in, so walls that meet share the line where they do.
 * A column stands where the axes of the walls through it cross, or on the axis of the one wall through it, nearest its
 * centre: at a corner it is wider than the walls, and its centre is on neither. With them:
 * - the columns at their edges as frames up the line of nodes where they stand;
 * - the lintels as frames between the heads of the walls' ends that face each other across the opening;
 * - each level's rigid diaphragm over every node of its floor, the base fixed;
 * - where each wall's actions of each storey are taken: across its foot, from its panels and the columns standing there,
 *   at its transformed section's centroid, as an equivalent pier has them.
 */
export class SpatialShellModelAssembler {
  public constructor(
    private readonly sections = new WideColumnSectionFactory(),
    private readonly validator = new SpatialStabilityValidator(),
    private readonly dimensions = new WallSupportedFrameDimensions(),
  ) { }

  public assemble(input: SpatialWideColumnAnalysisInput, options: ShellModelOptions): SpatialStructuralModel {
    const base = input.baseElevation ?? 0, tolerance = options.tolerance ?? 1e-3;
    validateSpatialInput(input, base, input.geometryTolerance ?? 1e-8);
    if (input.sills?.length) throw new Error('Los alféizares aún no se modelan con los muros como shells.');
    if (input.frames?.length) throw new Error('Los pórticos aún no se modelan con los muros como shells.');
    const levels = [...input.levels].sort((a, b) => a.elevation - b.elevation), columns = options.columns ?? [];
    const bottomOf = (index: number) => index === 0 ? base : levels[index - 1]!.elevation;
    const storeys = levels.map((level, index) => ({ id: level.id, bottom: bottomOf(index), top: level.elevation }));
    const levelsOf = (wall: { levels?: readonly string[] }) => wall.levels ?? levels.map((level) => level.id);

    // Each wall's axis, its ends where the columns and the walls across them are.
    const boxes = new Map(input.walls.map((wall) => { const p = physicalOf(wall); return [wall.id, { xMin: p.xMin(), xMax: p.xMax(), yMin: p.yMin(), yMax: p.yMax() }] as const; }));
    const columnBox = (column: ShellEdgeColumn): Box => ({ xMin: column.at.x - column.size.x / 2, xMax: column.at.x + column.size.x / 2, yMin: column.at.y - column.size.y / 2, yMax: column.at.y + column.size.y / 2 });
    const middleOf = (wall: SpatialWallInput) => { const box = boxes.get(wall.id)!; return wall.direction === 'x' ? (box.yMin + box.yMax) / 2 : (box.xMin + box.xMax) / 2; };
    const anchors = new Map(columns.map((column) => {
      const through = input.walls.filter((wall) => overlap(boxes.get(wall.id)!, columnBox(column), tolerance));
      const x = nearest(through.filter((wall) => wall.direction === 'y').map(middleOf), column.at.x) ?? column.at.x;
      const y = nearest(through.filter((wall) => wall.direction === 'x').map(middleOf), column.at.y) ?? column.at.y;
      return [column.id, { x, y }] as const;
    }));
    const axisOf = (wall: SpatialWallInput): MeshedWall => {
      const box = boxes.get(wall.id)!, x = wall.direction === 'x', middle = middleOf(wall);
      const end = (p: Point2): Point2 => {
        const column = columns.find((item) => inside(columnBox(item), p, tolerance));
        if (column) { const at = anchors.get(column.id)!; return x ? { x: at.x, y: middle } : { x: middle, y: at.y }; }
        const across = input.walls.find((other) => other.direction !== wall.direction && inside(boxes.get(other.id)!, p, tolerance));
        if (!across) return p;
        const at = boxes.get(across.id)!;
        return x ? { x: (at.xMin + at.xMax) / 2, y: middle } : { x: middle, y: (at.yMin + at.yMax) / 2 };
      };
      const start = end(x ? { x: box.xMin, y: middle } : { x: middle, y: box.yMin }), finish = end(x ? { x: box.xMax, y: middle } : { x: middle, y: box.yMax });
      const along = (p: Point2) => x ? p.x - start.x : p.y - start.y, run = along(finish);
      const stations = [...anchors.values()].filter((at) => Math.abs(x ? at.y - middle : at.x - middle) <= tolerance).map(along).filter((s) => s > tolerance && s < run - tolerance);
      return { id: wall.id, start, end: finish, levels: levelsOf(wall), ...(stations.length ? { stations } : {}) };
    };
    const axes = new Map(input.walls.map((wall) => [wall.id, axisOf(wall)]));
    const mesh = meshWalls([...axes.values()], storeys, { target: options.target, tolerance });
    const byKey = new Map(mesh.nodes.map((node) => [meshKey(node.x, node.y, node.z, tolerance), node.id]));
    const nodeAt = (p: Point2, z: number) => byKey.get(meshKey(p.x, p.y, z, tolerance));
    const same = (a: number, b: number) => Math.abs(a - b) <= tolerance;

    const nodes: SpatialNode[] = mesh.nodes.map((node) => ({ ...node, role: 'shell', levelId: same(node.z, base) ? 'BASE' : storeys.find((storey) => node.z > storey.bottom + tolerance && node.z <= storey.top + tolerance)!.id }));
    const walls = new Map(input.walls.map((wall) => [wall.id, wall]));
    const panels: SpatialShellPanel[] = mesh.panels.map((panel) => {
      const wall = walls.get(panel.wallId)!;
      return { kind: 'spatial-shell', ...panel, thickness: this.dimensions.wallThickness(wall.physicalPolygon ?? wall.sectionPolygon), material: wall.material };
    });
    const frames = columnFrames(columns, anchors, storeys, mesh, tolerance);
    const cuts = wallCuts(mesh, frames, input.walls, storeys, (wall) => analyticalCenter(wall, this.sections.create(wall, wall.direction)));

    const lintels: SpatialLintelFrameElement[] = (input.lintels ?? []).map((lintel) => {
      const a = axes.get(lintel.wallAId)!, b = axes.get(lintel.wallBId)!, level = levels.find((item) => item.id === lintel.levelId)!;
      // The ends of the two walls that face each other across the opening.
      const pairs = [a.start, a.end].flatMap((p) => [b.start, b.end].map((q) => ({ p, q, gap: Math.hypot(p.x - q.x, p.y - q.y) }))).sort((one, other) => one.gap - other.gap);
      const { p, q, gap } = pairs[0]!, startNodeId = nodeAt(p, level.elevation), endNodeId = nodeAt(q, level.elevation);
      if (!startNodeId || !endNodeId || !(gap > tolerance)) throw new Error(`Dintel ${lintel.id}: sus muros no tienen extremos enfrentados en ${lintel.levelId}.`);
      return {
        kind: 'spatial-lintel', ...equivalentOf(lintel), id: lintel.id, levelId: lintel.levelId, direction: lintel.direction, startWallId: a.id, endWallId: b.id,
        startNodeId, endNodeId, clearLength: snap(gap, tolerance), width: lintel.width, depth: lintel.depth, area: lintel.width * lintel.depth,
        bendingInertia: lintel.width * lintel.depth ** 3 / 12, material: lintel.material, releases: { inPlaneMomentStart: false, inPlaneMomentEnd: false },
      };
    });

    const diaphragms = floorDiaphragms(levels, tolerance, (levelId) => { const top = levels.find((level) => level.id === levelId)!.elevation; return mesh.nodes.filter((node) => same(node.z, top)).map((node) => node.id); });
    const model: SpatialStructuralModel = {
      id: input.id, baseElevation: base, nodes: [...nodes, ...diaphragms.nodes], wallPiers: [], rigidArms: [], lintels, ...(frames.length ? { frames } : {}),
      floorConstraints: diaphragms.floorConstraints, loads: spatialLevelLoads(diaphragms.floorConstraints, input.loadCases), loadCaseIds: input.loadCases.map((item) => item.id),
      fixedNodeIds: mesh.nodes.filter((node) => same(node.z, base)).map((node) => node.id), shells: { panels, cuts },
    };
    this.validator.assertStable(model, tolerance);
    return model;
  }
}

/** Each column up the line of nodes where it stands, one frame between each two of them, in every storey it rises through. */
function columnFrames(columns: readonly ShellEdgeColumn[], anchors: ReadonlyMap<string, Point2>, storeys: readonly { id: string; bottom: number; top: number }[], mesh: WallMesh, tolerance: number): SpatialFrameMember[] {
  return columns.flatMap((column) => {
    const at = anchors.get(column.id)!, line = mesh.nodes.filter((node) => Math.abs(node.x - at.x) <= tolerance && Math.abs(node.y - at.y) <= tolerance).sort((a, b) => a.z - b.z);
    const own = storeys.filter((storey) => !column.levels || column.levels.includes(storey.id));
    const frames = own.flatMap((storey) => {
      const up = line.filter((node) => node.z >= storey.bottom - tolerance && node.z <= storey.top + tolerance);
      return up.slice(1).map((node, n): SpatialFrameMember => ({ kind: 'spatial-frame', id: `COL:${column.id}:${storey.id}:${n}`, frameId: column.id, role: 'column', levelId: storey.id,
        startNodeId: up[n]!.id, endNodeId: node.id, section: column.section, material: column.material, pinned: false }));
    });
    if (!frames.length) throw new Error(`Columna ${column.id}: no está en el eje de ningún muro.`);
    return frames;
  });
}

/** Where each wall's actions of each storey are taken: its foot, its panels and the columns standing on it there. */
function wallCuts(mesh: WallMesh, frames: readonly SpatialFrameMember[], walls: readonly SpatialWallInput[], storeys: readonly { id: string; bottom: number }[], centerOf: (wall: SpatialWallInput) => Point2): SpatialWallCut[] {
  const byId = new Map(walls.map((wall) => [wall.id, wall]));
  return mesh.feet.map((foot) => {
    const wall = byId.get(foot.wallId)!, on = new Set(foot.nodeIds), center = centerOf(wall), bottom = storeys.find((storey) => storey.id === foot.levelId)!.bottom;
    const standing = frames.filter((frame) => frame.levelId === foot.levelId && on.has(frame.startNodeId)).map((frame) => frame.id);
    return { wallId: wall.id, levelId: foot.levelId, direction: wall.direction, elementIds: [...foot.panelIds, ...standing], nodeIds: foot.nodeIds, centroid: { ...center, z: bottom } };
  });
}
