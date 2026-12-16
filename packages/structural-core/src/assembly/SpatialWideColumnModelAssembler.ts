import { assembleFrames } from './SpatialFrameAssembler.js';
import {spatialLevelLoads} from './SpatialModelLoads.js';
import { analyticalCenter, axisValue, equivalentOf, floorDiaphragms, physicalOf, validateSpatialInput } from './SpatialAssemblyCommon.js';
import type {
  AnalysisDirection,
  Point2,
  SpatialLintelFrameElement,
  SpatialLintelInput,
  SpatialNode,
  SpatialRigidSoleraArm,
  SpatialStructuralModel,
  SpatialWallInput,
  SpatialWallPierElement,
  SpatialWideColumnAnalysisInput,
  WideColumnSection,
  SoleraInput,
} from '../domain/types.js';
import { WideColumnSectionFactory } from '../geometry/WideColumnSectionFactory.js';
import { snap, snappedPoint } from '../geometry/Snapping.js';
import { SpatialStabilityValidator } from '../validation/SpatialStabilityValidator.js';
import { withSillCouplings, addSillFrames } from './SillModelAssembler.js';
import { addStairs } from './StairModelAssembler.js';
import { WallSupportedFrameDimensions } from '../geometry/WallSupportedFrameDimensions.js';

export class SpatialWideColumnModelAssembler {
  public constructor(
    private readonly sections = new WideColumnSectionFactory(),
    private readonly validator = new SpatialStabilityValidator(),
  ) { }

  public assemble(input: SpatialWideColumnAnalysisInput): SpatialStructuralModel {
    input = withSillCouplings(input);
    const tolerance = input.geometryTolerance ?? 1e-8;
    const tapTolerance = input.rigidArmTapTolerance ?? 1e-3;
    const baseElevation = input.baseElevation ?? 0;
    const ratio = input.outOfPlaneStiffnessRatio ?? 1e-8;
    const rigidArmStiffnessFactor = input.solera?.stiffnessFactor ?? input.rigidArmStiffnessFactor ?? 1e4;
    validateInput(input, baseElevation, ratio, rigidArmStiffnessFactor, tolerance);
    if (!(tapTolerance >= tolerance) || !Number.isFinite(tapTolerance)) {
      throw new RangeError('rigidArmTapTolerance must be finite and at least geometryTolerance.');
    }

    const levels = [...input.levels].sort((a, b) => a.elevation - b.elevation);
    const walls = new Map(input.walls.map((wall) => [wall.id, wall]));
    const sectionByWall = new Map(input.walls.map((wall) => [wall.id, this.sections.create(wall, wall.direction)]));
    const nodes: SpatialNode[] = [];
    const wallPiers: SpatialWallPierElement[] = [];
    const fixedNodeIds: string[] = [];

    for (const wall of input.walls) {
      const section = sectionByWall.get(wall.id)!;
      const center = analyticalCenter(wall, section);
      let previousNodeId = wallNodeId(wall.id, 'BASE');
      nodes.push(wallNode(previousNodeId, center, baseElevation, wall.id, 'BASE', tolerance));
      fixedNodeIds.push(previousNodeId);
      if (wall.levels) {
        const reach = wall.levels.length;
        if (!reach || !levels.slice(0, reach).every((level) => wall.levels!.includes(level.id))) throw new Error(`Muro ${wall.id}: debe ocupar pisos contiguos desde la base.`);
      }
      for (const level of levels.filter((item) => !wall.levels || wall.levels.includes(item.id))) {
        const currentNodeId = wallNodeId(wall.id, level.id);
        nodes.push(wallNode(currentNodeId, center, level.elevation, wall.id, level.id, tolerance));
        wallPiers.push({
          kind: 'spatial-wall-pier',
          id: `PIER:${wall.id}:${level.id}`,
          wallId: wall.id,
          levelId: level.id,
          ...(level.wallHeight !== undefined ? { wallHeight: level.wallHeight } : {}),
          startNodeId: previousNodeId,
          endNodeId: currentNodeId,
          section,
          direction: wall.direction,
          outOfPlaneStiffnessRatio: ratio,
        });
        previousNodeId = currentNodeId;
      }
    }

    const frames = input.frames?.length ? assembleFrames(input.frames, levels, baseElevation, (wallId, levelId) => {
      const wall = walls.get(wallId);
      if (!wall) throw new Error(`Una viga apoya en el muro ${wallId}, que no está en el modelo.`);
      return { nodeId: wallNodeId(wallId, levelId), center: snappedPoint(analyticalCenter(wall, sectionByWall.get(wallId)!), tolerance), direction: wall.direction };
    }, rigidArmStiffnessFactor, Math.max(tolerance, tapTolerance)) : undefined;
    if (frames) { nodes.push(...frames.nodes); fixedNodeIds.push(...frames.fixedNodeIds); }
    const diaphragms = floorDiaphragms(levels, tolerance, (levelId) => [...input.walls.filter((wall) => !wall.levels || wall.levels.includes(levelId)).map((wall) => wallNodeId(wall.id, levelId)), ...(frames?.constrained.get(levelId) ?? [])]);
    nodes.push(...diaphragms.nodes);
    const floorConstraints = diaphragms.floorConstraints;

    const armRequests: ArmRequest[] = [];
    const pendingLintels: PendingLintel[] = [];
    for (const lintel of input.lintels ?? []) {
      const a = walls.get(lintel.wallAId)!;
      const b = walls.get(lintel.wallBId)!;
      const sectionA = sectionByWall.get(a.id)!;
      const sectionB = sectionByWall.get(b.id)!;
      const [startWall, endWall, startSection, endSection] = lintel.startFace && lintel.endFace
        ? [a, b, sectionA, sectionB] as const
        : orderedPair(a, b, sectionA, sectionB, lintel.direction);
      const startCenter = analyticalCenter(startWall, startSection);
      const endCenter = analyticalCenter(endWall, endSection);
      const rawStartFace = lintel.startFace ?? facePoint(startWall, startSection, lintel.direction, 'positive', tolerance);
      const rawEndFace = lintel.endFace ?? facePoint(endWall, endSection, lintel.direction, 'negative', tolerance);
      const snapConnection = (face: Point2, center: Point2) => Math.hypot(face.x - center.x, face.y - center.y) <= tapTolerance
        ? snappedPoint(center, tolerance) : face;
      const startFace = snapConnection(lintelConnectionPoint(startWall, startCenter, lintel.direction, rawStartFace, tolerance), startCenter);
      const endFace = snapConnection(lintelConnectionPoint(endWall, endCenter, lintel.direction, rawEndFace, tolerance), endCenter);
      const clearLength = axisValue(endFace, lintel.direction) - axisValue(startFace, lintel.direction);
      if (!(clearLength > tolerance)) throw new Error(`Lintel ${lintel.id} has no positive clear span.`);

      armRequests.push(
        { lintel, end: 'start', wall: startWall, center: startCenter, face: startFace },
        { lintel, end: 'end', wall: endWall, center: endCenter, face: endFace },
      );
      pendingLintels.push({ lintel, startWall, endWall, clearLength });
    }
    const { rigidArms, armByConnection } = buildRigidArms(armRequests, rigidArmStiffnessFactor, tolerance, tapTolerance, input.solera, input.slabThickness);
    const lintels: SpatialLintelFrameElement[] = pendingLintels.map(({ lintel, startWall, endWall, clearLength }) => {
      const startArm = armByConnection.get(`${lintel.id}|start`)!;
      const endArm = armByConnection.get(`${lintel.id}|end`)!;
      return {
        kind: 'spatial-lintel',
        // A sill's section, or a lintel's with the slab that collaborates with it: what the engines analyse it with.
        ...equivalentOf(lintel),
        ...(lintel.role ? { role: lintel.role, displayBottomOffset: lintel.displayBottomOffset } : {}),
        id: lintel.id,
        levelId: lintel.levelId,
        direction: lintel.direction,
        startWallId: startWall.id,
        endWallId: endWall.id,
        startNodeId: startArm.faceNodeId,
        endNodeId: endArm.faceNodeId,
        ...(startArm.id ? { startArmId: startArm.id } : {}),
        ...(endArm.id ? { endArmId: endArm.id } : {}),
        clearLength: snap(clearLength, tolerance),
        width: lintel.width,
        depth: lintel.depth,
        area: lintel.width * lintel.depth,
        bendingInertia: lintel.width * lintel.depth ** 3 / 12,
        material: lintel.material,
        // Built into its walls' arms, as San Bartolomé models it: a lintel couples the walls it joins.
        releases: { inPlaneMomentStart: false, inPlaneMomentEnd: false },
      };
    });
    if (lintels.length !== (input.lintels?.length ?? 0)) {
      throw new Error(`Lintel coverage mismatch: received ${input.lintels?.length ?? 0}, assembled ${lintels.length}.`);
    }
    for (const arm of rigidArms) if (!nodes.some((node) => node.id === arm.faceNodeId)) nodes.push(armFaceNode(arm, levels, tolerance));

    const loads = spatialLevelLoads(floorConstraints,input.loadCases);
    const model: SpatialStructuralModel = addStairs(addSillFrames({
      id: input.id,
      baseElevation,
      nodes,
      wallPiers,
      rigidArms,
      lintels,
      ...(frames ? { frames: frames.members } : {}),
      floorConstraints,
      loads,
      loadCaseIds: input.loadCases.map((item) => item.id),
      fixedNodeIds,
    }, input), input);
    this.validator.assertStable(model, tolerance);
    return model;
  }
}

/** The shared checks, then those of the piers and their arms. */
function validateInput(input: SpatialWideColumnAnalysisInput, base: number, ratio: number, rigidArmStiffnessFactor: number, tolerance: number): void {
  validateSpatialInput(input, base, tolerance);
  if (!(ratio > 0 && ratio <= 1)) throw new RangeError('outOfPlaneStiffnessRatio must be in (0, 1].');
  if (!(rigidArmStiffnessFactor > 1)) throw new RangeError('rigidArmStiffnessFactor must be greater than 1.');
  if (!Number.isFinite(rigidArmStiffnessFactor)) throw new RangeError('rigidArmStiffnessFactor must be finite.');
  if (input.solera && (![input.solera.width ?? 1, input.solera.depth ?? input.slabThickness, input.solera.material.elasticModulus,
    input.solera.material.shearModulus].every(value => value !== undefined && value > 0 && Number.isFinite(value)))) {
    throw new RangeError('Solera requires finite positive width, depth, E and G.');
  }
  if(input.solera?.depthsByLevel&&Object.values(input.solera.depthsByLevel).some(depth=>!Number.isFinite(depth)||depth<=0))throw new RangeError('Solera depths must be finite and positive.');
}

function orderedPair(a: SpatialWallInput, b: SpatialWallInput, sa: WideColumnSection, sb: WideColumnSection, direction: AnalysisDirection): [SpatialWallInput, SpatialWallInput, WideColumnSection, WideColumnSection] {
  return axisValue(sa.centroid, direction) < axisValue(sb.centroid, direction) ? [a, b, sa, sb] : [b, a, sb, sa];
}

function facePoint(wall: SpatialWallInput, section: WideColumnSection, direction: AnalysisDirection, side: 'negative' | 'positive', tolerance: number): Point2 {
  const polygon = physicalOf(wall);
  const axis = direction === 'x'
    ? (side === 'positive' ? polygon.xMax() : polygon.xMin())
    : (side === 'positive' ? polygon.yMax() : polygon.yMin());
  return direction === 'x'
    ? { x: snap(axis, tolerance), y: snap(analyticalCenter(wall, section).y, tolerance) }
    : { x: snap(analyticalCenter(wall, section).x, tolerance), y: snap(axis, tolerance) };
}

function lintelConnectionPoint(wall: SpatialWallInput, wallCenter: Point2, lintelDirection: AnalysisDirection, physicalFace: Point2, tolerance: number): Point2 {
  if (wall.direction === lintelDirection) return snappedPoint(physicalFace, tolerance);
  return lintelDirection === 'x'
    ? { x: snap(wallCenter.x, tolerance), y: snap(physicalFace.y, tolerance) }
    : { x: snap(physicalFace.x, tolerance), y: snap(wallCenter.y, tolerance) };
}

interface ArmRequest {
  lintel: SpatialLintelInput;
  end: 'start' | 'end';
  wall: SpatialWallInput;
  center: Point2;
  face: Point2;
}

interface PendingLintel {
  lintel: SpatialLintelInput;
  startWall: SpatialWallInput;
  endWall: SpatialWallInput;
  clearLength: number;
}

function buildRigidArms(
  requests: readonly ArmRequest[],
  stiffnessFactor: number,
  tolerance: number,
  tapTolerance: number,
  solera?: SoleraInput,
  slabThickness?: number,
): { rigidArms: SpatialRigidSoleraArm[]; armByConnection: Map<string, { id?: string; faceNodeId: string }> } {
  const bySide = new Map<string, ArmRequest[]>();
  const armByConnection = new Map<string, { id?: string; faceNodeId: string }>();
  for (const request of requests) {
    const { wall, center, face, lintel } = request;
    if (Math.hypot(face.x - center.x, face.y - center.y) <= tapTolerance) {
      armByConnection.set(`${lintel.id}|${request.end}`, { faceNodeId: wallNodeId(wall.id, lintel.levelId) });
      continue;
    }
    const side = axisValue(face, wall.direction) >= axisValue(center, wall.direction) ? 'POS' : 'NEG';
    const key = `${lintel.levelId}|${wall.id}|${side}`;
    const group = bySide.get(key) ?? [];
    group.push(request);
    bySide.set(key, group);
  }

  const rigidArms: SpatialRigidSoleraArm[] = [];
  // Arms of walls of one direction that end at one point share it: in line, they are one solera there. Walls across each
  // other never do (San Bartolomé): what one adds to the other is in its flange already, and a node of both would
  // count it twice.
  const faces = new Map<string, string>();
  const faceKey = (levelId: string, p: { x: number; y: number }, direction: string) => [levelId, direction, Math.round(p.x / tolerance), Math.round(p.y / tolerance)].join('|');
  for (const [key, group] of bySide) {
    const [first] = group;
    const taps: ArmRequest[][] = [];
    for (const request of group) {
      const tap = taps.find((items) => Math.hypot(
        items[0]!.face.x - request.face.x,
        items[0]!.face.y - request.face.y,
      ) <= tapTolerance);
      if (tap) tap.push(request);
      else taps.push([request]);
    }
    taps.sort((a, b) =>
      Math.hypot(a[0]!.face.x - first!.center.x, a[0]!.face.y - first!.center.y)
      - Math.hypot(b[0]!.face.x - first!.center.x, b[0]!.face.y - first!.center.y));

    let previousNodeId = wallNodeId(first!.wall.id, first!.lintel.levelId);
    let previousPoint = snappedPoint(first!.center, tolerance);
    for (const [index, tap] of taps.entries()) {
      const request = tap[0]!;
      const face = snappedPoint(request.face, tolerance);
      const length = snap(Math.hypot(face.x - previousPoint.x, face.y - previousPoint.y), tolerance);
      if (!(length > tolerance)) throw new Error(`Rigid arm ${key} has a coincident or incompatible tap.`);
      const id = `ARM:${request.wall.id}:${request.lintel.levelId}:${key.split('|').at(-1)}${index ? `:${index + 1}` : ''}`;
      const arm: SpatialRigidSoleraArm = {
        kind: 'spatial-rigid-solera-arm',
        id,
        wallId: request.wall.id,
        lintelIds: tap.map((item) => item.lintel.id),
        levelId: request.lintel.levelId,
        direction: request.wall.direction,
        centerNodeId: previousNodeId,
        faceNodeId: faces.get(faceKey(request.lintel.levelId, face, request.wall.direction)) ?? `NODE:${id}:FACE`,
        center: previousPoint,
        face,
        length,
        width: solera?.width ?? new WallSupportedFrameDimensions().wallThickness(request.wall.physicalPolygon ?? request.wall.sectionPolygon),
        depth: solera?.depthsByLevel?.[request.lintel.levelId] ?? solera?.depth ?? slabThickness ?? request.lintel.depth,
        material: solera?.material ?? request.lintel.material,
        stiffnessFactor,
        ...(tap.some((item) => item.lintel.direction !== request.wall.direction) ? { torsionFree: true } : {}),
      };
      rigidArms.push(arm);
      if (!faces.has(faceKey(arm.levelId, face, arm.direction))) faces.set(faceKey(arm.levelId, face, arm.direction), arm.faceNodeId);
      for (const item of tap) armByConnection.set(`${item.lintel.id}|${item.end}`, arm);
      previousNodeId = arm.faceNodeId;
      previousPoint = face;
    }
  }
  return { rigidArms: joinCrossingArms(rigidArms, tolerance), armByConnection };
}

/**
 * Arms of different walls of one direction where one ends on another, in line, are one solera there: it is split at that
 * point and the pieces share its node. The piece that reaches the face keeps the arm's id and lintels, so lintels stay
 * connected to it. Arms of walls across each other are never joined, where they cross or where one ends on the other
 * (San Bartolomé): the wall across already acts through its flange, and the export keeps ETABS from meshing them.
 */
export function joinCrossingArms(arms: readonly SpatialRigidSoleraArm[], tolerance: number): SpatialRigidSoleraArm[] {
  const cuts = new Map<string, { t: number; point: Point2; nodeId: string }[]>();
  const cut = (arm: SpatialRigidSoleraArm, t: number, point: Point2, nodeId: string) => {
    const list = cuts.get(arm.id) ?? [];
    if (!list.some((item) => Math.abs(item.t - t) * arm.length <= tolerance)) list.push({ t, point, nodeId });
    cuts.set(arm.id, list);
  };
  const along = (arm: SpatialRigidSoleraArm, p: Point2) => {
    const dx = arm.face.x - arm.center.x, dy = arm.face.y - arm.center.y;
    const t = ((p.x - arm.center.x) * dx + (p.y - arm.center.y) * dy) / (arm.length * arm.length);
    const off = Math.abs((p.x - arm.center.x) * dy - (p.y - arm.center.y) * dx) / arm.length;
    return off <= tolerance && t * arm.length > tolerance && (1 - t) * arm.length > tolerance ? t : undefined;
  };
  for (const [i, a] of arms.entries()) for (const b of arms.slice(i + 1)) {
    if (a.levelId !== b.levelId || a.wallId === b.wallId || a.direction !== b.direction) continue;
    for (const [one, other] of [[a, b], [b, a]] as const) {
      for (const [point, nodeId] of [[other.center, other.centerNodeId], [other.face, other.faceNodeId]] as const) {
        const t = along(one, point);
        if (t !== undefined) cut(one, t, point, nodeId);
      }
    }
  }
  return arms.flatMap((arm) => {
    const list = (cuts.get(arm.id) ?? []).sort((p, q) => p.t - q.t);
    if (!list.length) return [arm];
    const pieces: SpatialRigidSoleraArm[] = [];
    let center = arm.center, centerNodeId = arm.centerNodeId;
    for (const [index, item] of list.entries()) {
      pieces.push({ ...arm, id: `${arm.id}:${index + 1}`, lintelIds: [], centerNodeId, faceNodeId: item.nodeId, center, face: item.point,
        length: snap(Math.hypot(item.point.x - center.x, item.point.y - center.y), tolerance) });
      center = item.point; centerNodeId = item.nodeId;
    }
    pieces.push({ ...arm, centerNodeId, center, length: snap(Math.hypot(arm.face.x - center.x, arm.face.y - center.y), tolerance) });
    return pieces;
  });
}

function armFaceNode(arm: SpatialRigidSoleraArm, levels: readonly { id: string; elevation: number }[], tolerance: number): SpatialNode {
  const level = levels.find((item) => item.id === arm.levelId)!;
  return {
    id: arm.faceNodeId,
    ...snappedPoint(arm.face, tolerance),
    z: snap(level.elevation, tolerance),
    role: 'rigid-arm-face',
    wallId: arm.wallId,
    levelId: arm.levelId,
  };
}

function wallNode(id: string, point: Point2, z: number, wallId: string, levelId: string | 'BASE', tolerance: number): SpatialNode {
  return { id, ...snappedPoint(point, tolerance), z: snap(z, tolerance), role: 'wall-center', wallId, levelId };
}

function wallNodeId(wallId: string, levelId: string): string { return `NODE:${wallId}:${levelId}`; }

