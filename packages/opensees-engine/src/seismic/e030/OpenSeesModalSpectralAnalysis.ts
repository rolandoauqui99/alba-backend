import { StoryDisplacementSampler } from '@app-alba/structural-core/seismic/StoryDisplacements';
import { modalStoryRows } from '@app-alba/structural-core/seismic/ModalStoryChecks';
import { accidentalEccentricity } from '@app-alba/structural-core/seismic/SeismicTorsionService';
import { e030Edition } from '@app-alba/peru-rne';
import { OpenSeesNativeSession, type OpenSeesEigenSolver, type OpenSeesNativeSessionOptions } from 'opensees-ts';
import type { ModalDirectionResult, ModalPeriodRow, ModalSpectralCase, ModalSpectralDefinition, ModalSpectralResult } from '@app-alba/structural-core/domain/ModalSpectral';
import type { ModalShape } from '@app-alba/structural-core/domain/ModalShape';
import type { SpatialNodalLoad, SpatialStaticAnalysisResult, SpatialStaticCaseResult, SpatialStructuralModel, WallStoryAction } from '@app-alba/structural-core/domain/types';
import { assembleCase, buildArtifact, type OpenSees3DStaticArtifact } from '../../strategies/OpenSees3DModelAssembly.js';
import { endForces, wallActionsOf } from '../../strategies/OpenSeesStaticRecovery.js';
import type { ModalSpectrumResponse } from '../modal-spectrum/types.js';
import { E030NativeModalSpectrumService, e030DesignSpectrum } from './E030NativeModalSpectrumService.js';
import type { E030NativeSpectrumResult } from './types.js';

type Direction = 'x' | 'y';
type StaticSolver = (model: SpatialStructuralModel) => Promise<SpatialStaticAnalysisResult>;
/**
 * The mass lies only on the diaphragms, and ARPACK breaks down past a few modes with so few degrees of
 * freedom; the full solver loses precision on a real building. So the nodes outside the diaphragms take a
 * numerical mass, this share of a floor, far too small to move a mode of the building (see assertBuildingModes).
 */
const NUMERICAL_MASS_RATIO = 1e-11;
const SOLVE_CASE = 'MODAL';
const SPECTRUM_TAG = 100;

/**
 * What a modal case is made of, before it is a case: the motion of every master (ux, uy, rz by floor), the twelve end
 * forces of every element, and the values its wall drifts and storey displacements are read from. Magnitudes.
 */
interface ModalResponse { motion: readonly number[]; forces: readonly (readonly number[])[]; actions: readonly WallStoryAction[]; walls: readonly (readonly [number, number])[]; stories: readonly (readonly number[])[] }

/** E.030 modal spectral analysis of the assembled building, with the forces and drifts of each wall. kN, m. */
export class OpenSeesModalSpectralAnalysis {
  public constructor(private readonly options: OpenSeesNativeSessionOptions, private readonly solveStatic: StaticSolver) { }

  public async analyze(model: SpatialStructuralModel, definition: ModalSpectralDefinition): Promise<ModalSpectralResult> {
    const floors = model.floorConstraints;
    if (!floors.length) throw new Error('El análisis modal requiere diafragmas rígidos.');
    for (const floor of floors) {
      if (!floor.mass || !(floor.mass.translational > 0) || !(floor.mass.rotational > 0)) throw new Error(`Falta la masa del diafragma ${floor.levelId}.`);
    }
    const stiffness = withoutLoads(model);
    const artifact = buildArtifact(stiffness, SOLVE_CASE);
    // A direction of its own system takes its own spectrum, static shear and drift limit; otherwise both are the definition's.
    const of = (direction: Direction): ModalSpectralDefinition => definition.byDirection ? { ...definition, ...definition.byDirection[direction] } : definition;
    // Only the directions some case is of; the modes are the same for every direction.
    if (!definition.cases.length) throw new Error('El análisis espectral requiere al menos un caso.');
    const needed = (['x', 'y'] as const).filter(direction => definition.cases.some(item => item.direction === direction));
    const solved = Object.fromEntries(needed.map(direction => [direction, this.solveDirection(stiffness, artifact, of(direction), direction)])) as Partial<Record<Direction, ReturnType<typeof this.solveDirection>>>;
    const first = solved[needed[0]!]!;
    const omegas = first.result.spectrum.angularFrequencies;
    const combineModes = (values: readonly number[]) => definition.combination === 'CQC'
      ? e030Edition(definition.edition).modalSpectral.completeQuadraticCombination(values.map((response, index) => ({ response, angularFrequency: omegas[index]! })), definition.dampingRatio)
      : e030Edition(definition.edition).modalSpectral.alternativeCombination(values);

    const masterTags = floors.map(floor => artifact.nodeTags.get(floor.masterNodeId)!);
    const modeMotion = (mode: ModalSpectrumResponse) => masterTags.flatMap(tag => { const values = mode.nodeDisplacements[tag]!; return [values[0]!, values[1]!, values[5]!]; });
    const prepared = needed.map(direction => {
      const { result } = solved[direction]!;
      const scale = result.baseShear.scaleFactor;
      const motions = result.spectrum.modes.map(modeMotion);
      // Inertia force of a mode on a floor, from its own displacement: m·ω²·u.
      const storyShears = floors.map((_, level) => combineModes(motions.map((motion, mode) => floors.slice(level).reduce((sum, floor, offset) =>
        sum + floor.mass!.translational * omegas[mode]! ** 2 * motion[3 * (level + offset) + (direction === 'x' ? 0 : 1)]!, 0))));
      if (Math.abs(storyShears[0]! - result.baseShear.dynamic) > 1e-4 * result.baseShear.dynamic) throw new Error(`Modal ${direction.toUpperCase()}: las fuerzas de inercia no equilibran el cortante en la base.`);
      const shearAt = (level: number) => (storyShears[level] ?? 0) * scale;
      const forces = floors.map((_, level) => Math.max(0, shearAt(level) - shearAt(level + 1)));
      return { direction, result, scale, motions, forces, shears: floors.map((_, level) => shearAt(level)), walls: solved[direction]!.walls };
    });

    // The accidental torsion of each eccentric case, solved once for each direction and eccentricity.
    const torsionOf = (own: ModalSpectralCase) => `${own.direction}|${own.eccentricity}`;
    const eccentric = [...new Map(definition.cases.filter(own => own.eccentricity > 0).map(own => [torsionOf(own), own])).values()];
    const accidental = await this.accidentalResponse(stiffness, definition, eccentric.map(own => ({ key: torsionOf(own), ratio: own.eccentricity, ...prepared.find(item => item.direction === own.direction)! })));
    const directions: ModalDirectionResult[] = [];
    const sampler = new StoryDisplacementSampler(model);
    const cases: SpatialStaticCaseResult[] = [];
    const elementIds = [...artifact.elementTags.keys()];
    /** A direction's response, its modes combined and scaled, and the accidental torsion given added to its magnitudes. */
    const responseOf = ({ result, scale, motions, walls }: typeof prepared[number], torsion: SpatialStaticCaseResult | undefined): ModalResponse => {
      const motion = floors.flatMap((floor, level) => {
        const extra = torsion?.levels.find(entry => entry.levelId === floor.levelId);
        return [0, 1, 2].map(dof => combineModes(motions.map(values => values[3 * level + dof]!)) + Math.abs(extra ? [extra.ux, extra.uy, extra.rz][dof]! : 0) / scale);
      });
      // Each end force of each element, its modes combined and scaled, the accidental torsion's added to its magnitude.
      const extra = new Map(torsion?.elementForces?.map(element => [element.elementId, element.forces]) ?? []);
      const forces = elementIds.map(elementId => Array.from({ length: 12 }, (_, slot) =>
        scale * combineModes(result.spectrum.modes.map(mode => mode.captured![elementId]![slot]!)) + Math.abs(extra.get(elementId)?.[slot] ?? 0)));
      // Each wall's actions read mode by mode, then combined and scaled, the accidental torsion's added to their magnitudes.
      const key = (action: WallStoryAction) => `${action.wallId}|${action.levelId}|${action.direction}`;
      const twisted = new Map(torsion?.wallActions.map(action => [key(action), action]) ?? []);
      const combined = (modes: readonly number[], accidental: number | undefined) => scale * combineModes(modes) + Math.abs(accidental ?? 0);
      const actions = (walls[0] ?? []).map((wall, index): WallStoryAction => {
        const of = (value: (action: WallStoryAction) => number | undefined) => walls.map(mode => value(mode[index]!)!), extra = twisted.get(key(wall));
        return { wallId: wall.wallId, levelId: wall.levelId, direction: wall.direction, station: wall.station,
          axial: combined(of(action => action.signedAxial), extra?.signedAxial), shear: combined(of(action => action.signedShear), extra?.signedShear), moment: combined(of(action => action.signedMoment), extra?.signedMoment) };
      });
      return { motion, forces, actions, ...this.combinedValues(sampler, motions, torsion, scale, combineModes) };
    };
    /** The case a response is: its levels, its element and wall forces, its wall drifts and storey displacements. */
    const caseOf = (caseId: string, resultant: SpatialStaticCaseResult['appliedResultant'], response: ModalResponse): SpatialStaticCaseResult => {
      const levels = floors.map((floor, level) => ({ levelId: floor.levelId, ux: response.motion[3 * level]!, uy: response.motion[3 * level + 1]!, rz: response.motion[3 * level + 2]! }));
      const elementForces = elementIds.map((elementId, index) => ({ elementId, forces: [...response.forces[index]!] }));
      return { caseId, appliedResultant: resultant, baseReaction: resultant, equilibriumError: 0, converged: true, levels, wallActions: response.actions, elementForces,
        modalDrifts: sampler.wallRows(response.walls), storyDisplacements: sampler.storyRows(response.stories) };
    };
    const resultantOf = (item: typeof prepared[number]) => ({ fx: item.direction === 'x' ? item.shears[0]! : 0, fy: item.direction === 'y' ? item.shears[0]! : 0, mz: 0 });
    for (const own of definition.cases) {
      const item = prepared.find(entry => entry.direction === own.direction)!;
      cases.push(caseOf(own.id, resultantOf(item), responseOf(item, own.eccentricity > 0 ? accidental.get(torsionOf(own)) : undefined)));
    }
    // Each direction solved, its drifts those of its case with the largest accidental eccentricity (E.030 31).
    for (const item of prepared) {
      const { direction, result, scale } = item;
      const governing = definition.cases.filter(own => own.direction === direction).reduce((worst, own) => own.eccentricity > worst.eccentricity ? own : worst);
      const own = cases.find(entry => entry.caseId === governing.id)!;
      directions.push({ direction, caseId: governing.id, effectiveMassRatio: result.effectiveMassRatio, massCompliant: result.modalMassCompliant,
        dynamicBaseShearKN: result.baseShear.dynamic, staticBaseShearKN: result.baseShear.static, requiredBaseShearKN: result.baseShear.requiredMinimum, scaleFactor: scale,
        stories: modalStoryRows(floors.map(floor => floor.levelId), own.modalDrifts!, direction, item.forces, item.shears, of(direction)) });
    }
    const modes = periodRows(first.result);
    return { combination: definition.combination, spectrum: e030DesignSpectrum(of('x'), modes),
      ...(definition.byDirection ? { spectra: { x: e030DesignSpectrum(of('x'), modes), y: e030DesignSpectrum(of('y'), modes) } } : {}),
      modes, shapes: first.shapes, directions, cases };
  }

  private solveDirection(model: SpatialStructuralModel, artifact: OpenSees3DStaticArtifact, definition: ModalSpectralDefinition, direction: Direction) {
    const floors = model.floorConstraints;
    const nodes = new Map(model.nodes.map(node => [node.id, node]));
    const session = new OpenSeesNativeSession(this.options);
    // Each mode's wall actions, signed, read while the structure stands in it.
    const walls: WallStoryAction[][] = [];
    try {
      assembleCase(session, model, artifact);
      const eigenSolver = applyNumericalMass(session, model, artifact);
      let previous = definition.baseElevation;
      const result = new E030NativeModalSpectrumService(session).analyze({
        edition: definition.edition, direction, zone: definition.zone, soilProfile: definition.soilProfile, ...(definition.vs30Mps === undefined ? {} : { vs30Mps: definition.vs30Mps }),
        useFactor: definition.useFactor, reductionFactor: definition.reductionFactor, staticBaseShear: { value: definition.staticBaseShearKN, unit: 'kN' },
        seismicWeight: { value: definition.seismicWeightKN, unit: 'kN' }, regular: definition.regular, predominantMaterial: definition.driftMaterial ?? 'masonry',
        numberOfModes: Math.min(definition.numberOfModes ?? 3 * floors.length, 3 * floors.length), eigenSolver, spectrumTag: SPECTRUM_TAG,
        forceUnit: 'kN', lengthUnit: 'm', accelerationUnit: 'm/s2', combination: definition.combination, dampingRatio: definition.dampingRatio,
        stories: floors.map(floor => {
          const z = nodes.get(floor.masterNodeId)!.z, height = z - previous;
          previous = z;
          return { id: floor.levelId, nodeTag: artifact.nodeTags.get(floor.masterNodeId)!, height: { value: height, unit: 'm' } };
        }),
        supportNodeTags: model.fixedNodeIds.map(id => artifact.nodeTags.get(id)!),
        captureMode: () => {
          const bars = endForces(session, artifact);
          walls.push(wallActionsOf(session, model, artifact, bars));
          return Object.fromEntries(bars.map(element => [element.elementId, element.forces]));
        },
      });
      assertBuildingModes(result);
      return { result, walls, shapes: result.spectrum.eigenvalues.map((eigenvalue, index) => modalShape(session, model, artifact, eigenvalue, index + 1)) };
    } finally {
      session.close();
    }
  }

  /**
   * Accidental torsion: F·e on each level, e the ratio given of its plan across the direction, whose response is added
   * to the magnitudes of the modes. One static solution for each direction and eccentricity asked for, by its key.
   */
  private async accidentalResponse(model: SpatialStructuralModel, definition: ModalSpectralDefinition,
    requests: readonly { key: string; direction: Direction; ratio: number; forces: readonly number[] }[]): Promise<ReadonlyMap<string, SpatialStaticCaseResult>> {
    if (!requests.length) return new Map();
    const floors = model.floorConstraints;
    const caseOf = (index: number) => `ACCIDENTAL_${index}`;
    const loads: SpatialNodalLoad[] = requests.flatMap(({ direction, ratio, forces }, index) => floors.map((floor, level) => {
      const plan = definition.dimensions?.[floor.levelId];
      if (!plan) throw new Error(`Falta la planta del nivel ${floor.levelId} para la excentricidad accidental.`);
      const eccentricity = accidentalEccentricity(definition.edition, ratio, direction === 'x' ? plan.y : plan.x);
      return { caseId: caseOf(index), levelId: floor.levelId, nodeId: floor.masterNodeId, fx: 0, fy: 0,
        mz: e030Edition(definition.edition).staticAnalysis.accidentalTorsion({ value: forces[level]!, unit: 'kN' }, { value: eccentricity, unit: 'm' }) };
    }));
    const response = await this.solveStatic({ ...model, loads, loadCaseIds: requests.map((_, index) => caseOf(index)) });
    return new Map(requests.map(({ key, direction }, index) => {
      const solved = response.cases.find(item => item.caseId === caseOf(index));
      if (!solved?.converged) throw new Error(`Torsión accidental sin solución: ${direction.toUpperCase()}.`);
      return [key, solved];
    }));
  }

  /** The diaphragms carry each wall: its ends move with the rigid motion of their levels. Displacements are not scaled. */
  /** Wall drifts and storey displacements of a modal case: each value read mode by mode, then combined, as E.030 asks. */
  private combinedValues(sampler: StoryDisplacementSampler, motions: readonly (readonly number[])[], torsion: SpatialStaticCaseResult | undefined, scale: number, combineModes: (values: readonly number[]) => number): Pick<ModalResponse, 'walls' | 'stories'> {
    const extra = torsion ? sampler.motionOf(torsion.levels) : undefined;
    const combined = (modal: readonly (readonly number[])[], accidental: readonly number[] | undefined) => (modal[0] ?? []).map((_, index) => combineModes(modal.map(values => values[index]!)) + Math.abs(accidental?.[index] ?? 0) / scale);
    const walls = motions.map(motion => sampler.wallValues(motion)), wallExtra = extra ? sampler.wallValues(extra) : undefined;
    const stories = motions.map(motion => sampler.storyValues(motion)), storyExtra = extra ? sampler.storyValues(extra) : undefined;
    return {
      walls: walls[0]?.map((_, wall) => combined(walls.map(values => values[wall]!), wallExtra?.[wall]) as unknown as readonly [number, number]) ?? [],
      stories: stories[0]?.map((_, level) => combined(stories.map(values => values[level]!), storyExtra?.[level])) ?? [],
    };
  }
}

/** The solver for the modes of this model: without nodes outside the diaphragms there is nothing to condition. */
export function applyNumericalMass(session: OpenSeesNativeSession, model: SpatialStructuralModel, artifact: OpenSees3DStaticArtifact): OpenSeesEigenSolver {
  const held = new Set([...model.fixedNodeIds, ...model.floorConstraints.flatMap(floor => [floor.masterNodeId, ...floor.constrainedNodeIds])]);
  const free = model.nodes.filter(node => !held.has(node.id));
  if (!free.length) return '-fullGenLapack';
  const mass = NUMERICAL_MASS_RATIO * Math.min(...model.floorConstraints.map(floor => floor.mass!.translational));
  for (const node of free) session.ops.mass(artifact.nodeTags.get(node.id)!, mass, mass, mass, mass, mass, mass);
  return '-genBandArpack';
}

/** A mode that moves no mass of the building is a local one of a nearly free node, not a mode of the building. */
function assertBuildingModes(result: E030NativeSpectrumResult): void {
  periodRows(result).forEach(row => {
    if (row.massRatioX + row.massRatioY + row.massRatioRz < 1e-9) throw new Error(`El modo ${row.mode} (T = ${row.period} s) no mueve la masa del edificio: revisa nudos casi libres en el modelo.`);
  });
}

function withoutLoads(model: SpatialStructuralModel): SpatialStructuralModel {
  const { modalSpectral: _, ...stiffness } = model;
  return { ...stiffness, loads: [], loadCaseIds: [SOLVE_CASE] };
}

function periodRows(result: E030NativeSpectrumResult): ModalPeriodRow[] {
  const properties = result.spectrum.modalProperties as unknown as Readonly<Record<string, readonly number[]>>;
  const percent = (key: string, index: number) => {
    const value = properties[key]?.[index];
    if (value === undefined) throw new Error(`OpenSees no devolvió ${key}.`);
    return value / 100;
  };
  return result.spectrum.periods.map((period, index) => ({ mode: index + 1, period, frequency: 1 / period,
    massRatioX: percent('partiMassRatiosMX', index), massRatioY: percent('partiMassRatiosMY', index), massRatioRz: percent('partiMassRatiosRMZ', index),
    cumulativeX: percent('partiMassRatiosCumuMX', index), cumulativeY: percent('partiMassRatiosCumuMY', index), cumulativeRz: percent('partiMassRatiosCumuRMZ', index) }));
}

function modalShape(session: OpenSeesNativeSession, model: SpatialStructuralModel, artifact: OpenSees3DStaticArtifact, eigenvalue: number, mode: number): ModalShape {
  const omega = Math.sqrt(eigenvalue);
  const tags = model.nodes.map(node => artifact.nodeTags.get(node.id)!);
  const vectors = session.query.nodeEigenvectors(tags, mode);
  const nodes = model.nodes.map(node => {
    const values = vectors[artifact.nodeTags.get(node.id)!] ?? [];
    return { nodeId: node.id, ux: values[0] ?? 0, uy: values[1] ?? 0, uz: values[2] ?? 0, rx: values[3] ?? 0, ry: values[4] ?? 0, rz: values[5] ?? 0 };
  });
  const byId = new Map(nodes.map(node => [node.nodeId, node]));
  return { mode, eigenvalue, period: 2 * Math.PI / omega, frequency: omega / (2 * Math.PI), nodes,
    levels: model.floorConstraints.map(floor => { const master = byId.get(floor.masterNodeId)!; return { levelId: floor.levelId, ux: master.ux, uy: master.uy, rz: master.rz }; }) };
}
