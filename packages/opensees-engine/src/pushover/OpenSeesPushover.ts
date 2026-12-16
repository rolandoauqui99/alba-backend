import { OpenSeesNativeSession, type OpenSeesNativeSessionOptions } from 'opensees-ts';
import { assertPierWalls } from '@app-alba/structural-core/validation/WallRepresentationSupport';
import type { PushoverDefinition, PushoverPoint, PushoverResult, PushoverWallResult } from '@app-alba/structural-core/domain/Pushover';
import type { AnalysisDirection, SpatialSillFrame, SpatialStructuralModel, SpatialWallPierElement } from '@app-alba/structural-core/domain/types';
import { ALCOCER_2013, confinedMasonryBackbone, shearPartOf, WITHOUT_DOWELS, type WallShearBackbone } from '@app-alba/structural-core/seismic/pushover/ConfinedMasonryBackbone';
import { assembleCase, buildArtifact, elasticPier, pierProperties, type PierElement, type SillElement } from '../strategies/OpenSees3DModelAssembly.js';

const CASE = 'PUSHOVER';
const POINTS = ['cracking', 'peak', 'ultimate', 'last'] as const;
/**
 * Tags of the shear springs and of the nodes they add, far above those of the model and of the end releases, which
 * the assembly numbers on from the largest of the model.
 */
const SPRING_TAGS = 10_000_000;
/** Stiffness of what the spring holds rigid, over the wall's own: high enough to be rigid, low enough to solve. */
const RIGID = 1e4;
/** Shear area of the stretches in their plane, over their own: their shear is the spring's. */
const NO_SHEAR = 1e6;
/** How small a step may get before the push gives up, over its first size. */
const SMALLEST_STEP = 1 / 256;
const ALGORITHMS = [['Newton'], ['KrylovNewton'], ['NewtonLineSearch', 0.8]] as const;

/** Elastic properties of a stretch of wall in OpenSees' local axes, its stiffness factor in them. */
interface SegmentProperties { E: number; G: number; area: number; torsion: number; iy: number; iz: number; weakAv: number }

/** A stretch of a wall: its pier, or the continuation of it a sill leaves above it. */
interface Segment { id: string; length: number; factor: number; direction: AnalysisDirection; properties: SegmentProperties; inPlaneAv: number; startNodeId: string }

/**
 * A wall of one storey, the stretches a sill splits it into in series, with the envelope of the whole of it. In an
 * upper storey the stretch inside the sill is rigid (its factor): the wall deforms in the rest of its height.
 */
interface CrackingWall {
  kind: 'wall' | 'sill';
  wallId: string;
  levelId: string;
  segments: readonly Segment[];
  height: number;
  backbone: WallShearBackbone;
  /**
   * Of the whole wall: its flexure as a wall fixed at both ends (12EI/h³, as the envelope was calibrated); a sill post,
   * fixed at its base and hinged to the jambs at its top, as a cantilever (3EI/h³).
   */
  flexuralStiffness: number;
  /** Σ Lᵢ/kᵢ: the length over which the shear strain of the wall adds up, each stretch with its stiffness factor. */
  shearLength: number;
  /** The stretch whose shear is the spring at its base: the most flexible in shear, Lᵢ/kᵢ the largest. */
  spring: Segment;
  /** Shear flexibility the other stretches keep elastic, m/kN: Σ Lⱼ/(kⱼ G Av). */
  elasticShear: number;
  /** The envelope of the spring: the shear part of the wall's, less what the other stretches take elastically. */
  springBackbone: WallShearBackbone;
}

const pierSegment = (pier: SpatialWallPierElement, length: number): Segment => {
  const p = pierProperties(pier);
  return { id: pier.id, length, factor: pier.stiffnessFactor ?? 1, direction: pier.direction, startNodeId: pier.startNodeId, inPlaneAv: p.inPlaneAv,
    properties: { E: p.E, G: p.G, area: p.area, torsion: p.torsion, iy: p.iy, iz: p.iz, weakAv: p.weakAv } };
};
/** A continuation is vertical: its 3-axis bends about local y, as the assembly takes it. */
const continuationSegment = (frame: SpatialSillFrame, length: number): Segment => {
  const k = frame.stiffnessFactor ?? 1, s = frame.section;
  return { id: frame.id, length, factor: k, direction: frame.direction, startNodeId: frame.startNodeId, inPlaneAv: frame.direction === 'x' ? s.as2 : s.as3, properties: {
    E: frame.material.elasticModulus * k, G: frame.material.shearModulus * k, area: s.area, torsion: s.torsion, iy: s.i33, iz: s.i22,
    weakAv: frame.direction === 'x' ? s.as3 : s.as2,
  } };
};

/**
 * Pushover of the wide-column model in OpenSees. Each confined masonry wall given its cracking shear keeps its
 * stretches elastic, as the linear analyses take them, but one: the one most flexible in shear, whose shear in plane
 * is a spring at its base, a Pinching4 along the envelope of Alcocer, Hernández and Sandoval (2013) less what the other
 * stretches take elastically. One spring a wall: nothing softening in series, whose softening would have no single
 * solution; and every stretch keeps its own shear, as where a sill meets the wall halfway. Elastic, the wall is the
 * Timoshenko column of the linear analyses. Out of its plane, and every other element, stays elastic. Lateral forces with the shape given, at the
 * centres of mass; the roof is pushed by displacement control. Gravity is in the cracking shear of each wall: with
 * linear transformations it moves nothing else.
 */
export class OpenSeesPushover {
  public constructor(private readonly options: OpenSeesNativeSessionOptions = {}) { }

  public analyze(model: SpatialStructuralModel, definition: PushoverDefinition): PushoverResult {
    assertPierWalls(model, 'El pushover de OpenSees');
    validate(definition);
    const { modalSpectral: _, ...rest } = model;
    const bare: SpatialStructuralModel = { ...rest, loads: [], loadCaseIds: [CASE] };
    const walls = crackingWalls(bare, definition);
    const bySegment = new Map(walls.flatMap((wall) => wall.segments.map((segment) => [segment.id, { wall, segment }] as const)));
    const artifact = buildArtifact(bare, CASE);
    const session = new OpenSeesNativeSession(this.options);
    try {
      const nodes = new Map(bare.nodes.map((node) => [node.id, node]));
      let nextMaterial = 1;
      const cracking = (ops: Parameters<PierElement>[0], wall: CrackingWall, segment: Segment, tag: number, start: number, end: number, transform: number) => {
        const p = segment.properties, x = segment.direction === 'x';
        let from = start;
        const spring = segment === wall.spring;
        if (spring) {
          // The spring: its shear in plane along the envelope; every other freedom rigid, to the wall's own stiffness.
          const index = walls.indexOf(wall), node = SPRING_TAGS + index, at = nodes.get(segment.startNodeId)!, shear = wall.springBackbone;
          const envelope = (sign: 1 | -1) => POINTS.flatMap((name) => [sign * shear[name].force, sign * shear[name].displacement]);
          const translation = RIGID * Math.max(p.E * p.area, p.G * segment.inPlaneAv) / wall.height, rotation = RIGID * p.E * Math.max(p.iy, p.iz) / wall.height;
          const plane = nextMaterial++, translations = nextMaterial++, rotations = nextMaterial++;
          // The cyclic parameters are not calibrated: a monotonic push never unloads, so they take no part in it.
          ops.command('uniaxialMaterial', ['Pinching4', plane, ...envelope(1), ...envelope(-1),
            0.5, 0.25, 0.05, 0.5, 0.25, 0.05, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 10, 'energy']);
          ops.command('uniaxialMaterial', ['Elastic', translations, translation]);
          ops.command('uniaxialMaterial', ['Elastic', rotations, rotation]);
          ops.nodes([[node, at.x, at.y, at.z]]);
          ops.command('element', ['zeroLength', SPRING_TAGS + index, start, node, '-mat', plane, translations, translations, rotations, rotations, rotations, '-dir', x ? 1 : 2, x ? 2 : 1, 3, 4, 5, 6]);
          from = node;
        }
        // Its flexure, and its shear out of plane, as the linear analyses take them; its shear in plane, the spring's or its own.
        const plane = spring ? segment.inPlaneAv * NO_SHEAR : segment.inPlaneAv;
        ops.element('ElasticTimoshenkoBeam', tag, [from, end], p.E, p.G, p.area, p.torsion, p.iy, p.iz, x ? p.weakAv : plane, x ? plane : p.weakAv, transform);
      };
      const pierElement: PierElement = (ops, pier, tag, start, end) => {
        const found = bySegment.get(pier.id);
        if (!found) return elasticPier(ops, pier, tag, start, end);
        cracking(ops, found.wall, found.segment, tag, start, end, 1);
      };
      const sillElement: SillElement = (ops, frame, tag, start, end, transform) => {
        const found = bySegment.get(frame.id);
        if (!found) return false;
        cracking(ops, found.wall, found.segment, tag, start, end, transform);
        return true;
      };
      assembleCase(session, bare, artifact, false, pierElement, sillElement);
      return push(session, bare, artifact.nodeTags, artifact.elementTags, walls, definition);
    } finally {
      session.close();
    }
  }
}

function validate(definition: PushoverDefinition) {
  const total = Object.values(definition.pattern).reduce((sum, share) => sum + share, 0);
  if (!(Math.abs(total - 1) < 1e-6) || Object.values(definition.pattern).some((share) => !(share >= 0))) throw new RangeError('Las fracciones de la fuerza lateral por nivel deben ser positivas y sumar 1.');
  if (!(definition.targetRoofDrift > 0)) throw new RangeError('La distorsión de azotea objetivo debe ser positiva.');
  if (!(definition.steps >= 1)) throw new RangeError('El empuje necesita al menos un paso.');
  if (!(definition.stopAtStrengthShare > 0 && definition.stopAtStrengthShare < 1)) throw new RangeError('La fracción de resistencia que detiene el empuje debe estar entre 0 y 1.');
}

/** The walls and the sill posts given their cracking shear, each with the stretches of its storey and its envelope. */
function crackingWalls(model: SpatialStructuralModel, definition: PushoverDefinition): CrackingWall[] {
  const nodes = new Map(model.nodes.map((node) => [node.id, node]));
  const length = (element: { startNodeId: string; endNodeId: string }) => { const a = nodes.get(element.startNodeId)!, b = nodes.get(element.endNodeId)!; return Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z); };
  const envelope = (kind: CrackingWall['kind'], wallId: string, levelId: string, segments: readonly Segment[], E: number, G: number, Av: number, I: number, crackingShear: number): CrackingWall => {
    const height = segments.reduce((sum, segment) => sum + segment.length, 0);
    const shearLength = segments.reduce((sum, segment) => sum + segment.length / segment.factor, 0);
    const flexuralStiffness = (kind === 'wall' ? 12 : 3) * E * I / height ** 3, shearStiffness = G * Av / shearLength;
    const elasticStiffness = 1 / (1 / flexuralStiffness + 1 / shearStiffness);
    const spring = segments.reduce((best, segment) => segment.length / segment.factor > best.length / best.factor ? segment : best);
    const elasticShear = (shearLength - spring.length / spring.factor) / (G * Av);
    try {
      const backbone = confinedMasonryBackbone(crackingShear, elasticStiffness, kind === 'wall' ? ALCOCER_2013 : WITHOUT_DOWELS);
      const springBackbone = shearPartOf(shearPartOf(backbone, flexuralStiffness), 1 / elasticShear);
      return { kind, wallId, levelId, segments, height, backbone, flexuralStiffness, shearLength, spring, elasticShear, springBackbone };
    } catch (error) {
      throw new Error(`${kind === 'wall' ? 'Muro' : 'Alféizar'} ${wallId} (${levelId}): ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  const sills = definition.sills.map((sill) => {
    const frame = (model.sillFrames ?? []).find((item) => item.id === sill.frameId && item.role === 'sill');
    if (!frame) throw new Error(`El alféizar ${sill.frameId} no está en el modelo.`);
    const segment = continuationSegment(frame, length(frame)), inPlane = frame.direction === 'x' ? frame.section.as2 : frame.section.as3;
    return envelope('sill', frame.id, frame.levelId, [segment], frame.material.elasticModulus, frame.material.shearModulus, inPlane, segment.properties.iy, sill.crackingShear);
  });
  return [...definition.walls.map((wall) => {
    const piers = model.wallPiers.filter((pier) => pier.wallId === wall.wallId && pier.levelId === wall.levelId);
    if (!piers.length) throw new Error(`El muro ${wall.wallId} del nivel ${wall.levelId} no está en el modelo.`);
    const continuations = (model.sillFrames ?? []).filter((frame) => frame.role === 'wall-continuation' && frame.wallId === wall.wallId && frame.levelId === wall.levelId);
    const segments = [...piers.map((pier) => pierSegment(pier, length(pier))), ...continuations.map((frame) => continuationSegment(frame, length(frame)))];
    const base = piers[0]!.section;
    return envelope('wall', wall.wallId, wall.levelId, segments, base.material.elasticModulus, base.material.shearModulus,
      base.analysisShearArea ?? base.effectiveShearArea, base.bendingInertia, wall.crackingShear);
  }), ...sills];
}

function push(session: OpenSeesNativeSession, model: SpatialStructuralModel, nodeTags: ReadonlyMap<string, number>, elementTags: ReadonlyMap<string, number>,
  walls: readonly CrackingWall[], definition: PushoverDefinition): PushoverResult {
  const { ops, query } = session, dof = definition.direction === 'x' ? 1 : 2, sense = definition.sense;
  const nodes = new Map(model.nodes.map((node) => [node.id, node]));
  const floors = [...model.floorConstraints].map((floor) => ({ levelId: floor.levelId, tag: nodeTags.get(floor.masterNodeId)!, z: nodes.get(floor.masterNodeId)!.z })).sort((a, b) => a.z - b.z);
  if (!floors.length) throw new Error('El modelo no tiene diafragmas que empujar.');
  const missing = floors.filter((floor) => definition.pattern[floor.levelId] === undefined);
  if (missing.length) throw new Error(`Falta la fracción de la fuerza lateral de ${missing.map((floor) => floor.levelId).join(', ')}.`);
  const baseZ = Math.min(...model.fixedNodeIds.map((id) => nodes.get(id)!.z)), roof = floors[floors.length - 1]!, height = roof.z - baseZ;

  // One kN in all: the load factor is the base shear.
  ops.command('timeSeries', ['Linear', 1]);
  ops.command('pattern', ['Plain', 1, 1]);
  for (const floor of floors) {
    const share = definition.pattern[floor.levelId]!;
    if (share > 0) ops.command('load', [floor.tag, dof === 1 ? share : 0, dof === 2 ? share : 0, 0, 0, 0, 0]);
  }
  // Sparse and general: Newton factorizes at every iteration, and the band of a building with rigid diaphragms is
  // wide; past the peak the softening springs leave the stiffness indefinite, which a symmetric solver may not take.
  ops.system('UmfPack');
  ops.command('test', ['NormDispIncr', 1e-8, 50]);

  const target = definition.targetRoofDrift * height, step = target / definition.steps;
  const masters = Int32Array.from(floors.map((floor) => floor.tag)), springs = Int32Array.from(walls.map((_, i) => SPRING_TAGS + i));
  const curve: PushoverPoint[] = [], wallStates = walls.map(() => ({ reached: {} as PushoverWallResult['reached'], shear: 0, displacement: 0 }));
  let increment = step, peak = 0, stop: PushoverResult['stop'] = 'target', reason = `Se alcanzó el desplazamiento de azotea objetivo (${(100 * definition.targetRoofDrift).toFixed(2)} % de la altura).`;

  const solve = (size: number) => {
    for (const algorithm of ALGORITHMS) {
      ops.command('algorithm', [...algorithm]);
      ops.command('integrator', ['DisplacementControl', roof.tag, dof, sense * size]);
      ops.command('analysis', ['Static']);
      if (query.analyze(1) === 0) return true;
    }
    return false;
  };

  while (sense * query.nodeDisp(roof.tag, dof) < target - 1e-12) {
    const size = Math.min(increment, target - sense * query.nodeDisp(roof.tag, dof));
    if (!solve(size)) {
      if (increment / step <= SMALLEST_STEP) { stop = 'convergence'; reason = 'OpenSees no converge ni con pasos 256 veces menores: el empuje se detiene en el último punto en equilibrio.'; break; }
      increment /= 2;
      continue;
    }
    increment = Math.min(step, increment * 2);
    const baseShear = sense * query.getLoadFactor(1);
    const moved = query.nodeDisplacementsPacked(masters, 6), u = (i: number) => moved[6 * i + dof - 1]!;
    const drifts = Object.fromEntries(floors.map((floor, i) => [floor.levelId, sense * (u(i) - (i ? u(i - 1) : 0)) / (floor.z - (i ? floors[i - 1]!.z : baseZ))]));
    const motion = floors.flatMap((_, i) => [moved[6 * i]!, moved[6 * i + 1]!, moved[6 * i + 5]!]);
    curve.push({ roofDisplacement: sense * u(floors.length - 1), baseShear, drifts, motion });
    // The springs, all at once: the shear in plane is the first material of each, its deformation and its force.
    const slips = walls.length ? query.elementResponsesPacked(springs, 6, ['deformation']) : new Float64Array();
    const shears = walls.length ? query.elementResponsesPacked(springs, 1, ['material', 1, 'stress']) : new Float64Array();
    walls.forEach((wall, i) => {
      const slip = slips[6 * i]!, shear = shears[i]!;
      const displacement = Math.abs(slip) + Math.abs(shear) * (wall.elasticShear + 1 / wall.flexuralStiffness), state = wallStates[i]!;
      state.shear = Math.abs(shear); state.displacement = displacement;
      for (const name of POINTS) if (state.reached[name] === undefined && displacement >= wall.backbone[name].displacement * (1 - 1e-9)) state.reached[name] = curve.length - 1;
    });
    peak = Math.max(peak, baseShear);
    if (baseShear < definition.stopAtStrengthShare * peak) {
      stop = 'strength'; reason = `El cortante basal cayó por debajo de ${(100 * definition.stopAtStrengthShare).toFixed(0)} % de su máximo.`;
      break;
    }
  }

  const baseShearByGroup = { inPlane: 0, outOfPlane: 0, sills: 0, other: 0 };
  ops.command('reactions', []);
  const supported = new Map<string, keyof typeof baseShearByGroup>([
    ...model.wallPiers.map((pier) => [pier.startNodeId, pier.direction === definition.direction ? 'inPlane' : 'outOfPlane'] as const),
    ...(model.sillFrames ?? []).filter((frame) => frame.role === 'sill').map((frame) => [frame.startNodeId, 'sills'] as const),
  ]);
  for (const id of model.fixedNodeIds) baseShearByGroup[supported.get(id) ?? 'other'] -= sense * query.nodeReaction(nodeTags.get(id)!, dof);

  const pierWalls = new Set(walls.filter((wall) => wall.kind === 'wall').map((wall) => `${wall.wallId}|${wall.levelId}`));
  const elasticWalls = [...new Set(model.wallPiers.map((pier) => `${pier.wallId}|${pier.levelId}`))].filter((key) => !pierWalls.has(key));
  return {
    direction: definition.direction, sense, height, levelIds: floors.map((floor) => floor.levelId), curve, stop, stopReason: reason, baseShearByGroup,
    elasticWalls: elasticWalls.map((key) => key.replace('|', ' / ')),
    walls: walls.map((wall, i) => ({
      kind: wall.kind, wallId: wall.wallId, levelId: wall.levelId, direction: wall.spring.direction, backbone: wall.backbone, height: wall.height,
      reached: wallStates[i]!.reached, finalShear: wallStates[i]!.shear, finalDrift: wallStates[i]!.displacement / wall.height,
    })),
  };
}
