import { OpenSeesNativeSession, type OpenSeesNativeSessionOptions } from 'opensees-ts';
import { assertPierWalls } from '@app-alba/structural-core/validation/WallRepresentationSupport';
import { StoryDisplacementSampler } from '@app-alba/structural-core/seismic/StoryDisplacements';
import type { FloorMotionDefinition, FloorMotionHistory, LinearTimeHistoryDefinition, TimeHistoryRun, TimeHistoryRunResult, TimeSeries } from '@app-alba/structural-core/domain/TimeHistory';
import type { SpatialStructuralModel, WallStoryAction } from '@app-alba/structural-core/domain/types';
import { assembleCase, buildArtifact } from '../../strategies/OpenSees3DModelAssembly.js';
import { wallActionFrom } from '../../strategies/OpenSeesStaticRecovery.js';
import { applyNumericalMass } from '../e030/OpenSeesModalSpectralAnalysis.js';

const CASE = 'TIME_HISTORY';
const SERIES = { x: 201, y: 202 } as const;
const PATTERNS = { x: 301, y: 302 } as const;
/** Histories kept to draw, and saved with the project: enough for a curve, far below the steps of a long record. */
const DRAWN_POINTS = 1000;

/**
 * Linear time-history analysis of the wide-column model (E.030 46–49 with every element elastic, as 48.4 allows
 * where they stay so): both components of a pair as uniform base accelerations, Newmark's average acceleration,
 * damping constant in every mode. One fresh session per run, so that no run inherits the state of another.
 */
export class OpenSeesLinearTimeHistory {
  public constructor(private readonly options: OpenSeesNativeSessionOptions = {}) { }

  public analyze(model: SpatialStructuralModel, definition: LinearTimeHistoryDefinition): TimeHistoryRunResult[] {
    if (!(definition.dampingRatio > 0 && definition.dampingRatio < 1)) throw new RangeError('El amortiguamiento debe estar entre 0 y 1.');
    if (!definition.runs.length) throw new Error('No hay registros que analizar.');
    return definition.runs.map((run) => this.run(model, run, definition.dampingRatio));
  }

  /** One run again, keeping how every floor moves: only the forces are left out, so it is the same response. */
  public floorMotion(model: SpatialStructuralModel, definition: FloorMotionDefinition): FloorMotionHistory {
    const { run, lastStep, every } = definition, firstStep = Math.max(1, definition.firstStep);
    if (!(every >= 1 && lastStep >= firstStep && lastStep < run.x.length)) throw new RangeError(`${run.pairId}: tramo del registro inválido.`);
    const { session, bare, artifact } = this.excited(model, run, definition.dampingRatio);
    try {
      const floors = this.floorSampler(session, bare, artifact), values: number[] = [];
      for (let step = 1; step <= lastStep; step++) {
        this.advance(session, run, step);
        if (step >= firstStep && (step - firstStep) % every === 0) values.push(...floors());
      }
      return { levelIds: bare.floorConstraints.map((floor) => floor.levelId), start: firstStep * run.dt, step: every * run.dt, values };
    } finally { session.close(); }
  }

  /** Periods of the modes of the diaphragms, longest first: what scales the records (E.030 47.5). */
  public periods(model: SpatialStructuralModel): number[] {
    const { session, eigenvalues } = this.open(model);
    session.close();
    return eigenvalues.map((value) => 2 * Math.PI / Math.sqrt(value));
  }

  /** The model assembled with its masses and its modes solved, ready for a run. */
  private open(model: SpatialStructuralModel) {
    assertPierWalls(model, 'El tiempo-historia de OpenSees');
    for (const floor of model.floorConstraints) if (!floor.mass || !(floor.mass.translational > 0)) throw new Error(`Falta la masa del diafragma ${floor.levelId}.`);
    const { modalSpectral: _, ...stiffness } = model;
    const bare: SpatialStructuralModel = { ...stiffness, loads: [], loadCaseIds: [CASE] };
    const artifact = buildArtifact(bare, CASE);
    const session = new OpenSeesNativeSession(this.options);
    try {
      assembleCase(session, bare, artifact);
      const solver = applyNumericalMass(session, bare, artifact), modes = 3 * bare.floorConstraints.length;
      const eigenvalues = solver === '-genBandArpack' ? session.query.eigen(solver, modes) : session.query.eigen(modes);
      return { session, bare, artifact, eigenvalues };
    } catch (error) { session.close(); throw error; }
  }

  private run(model: SpatialStructuralModel, run: TimeHistoryRun, dampingRatio: number): TimeHistoryRunResult {
    const { session, bare, artifact } = this.excited(model, run, dampingRatio);
    try { return this.integrate(session, bare, artifact, run); } finally { session.close(); }
  }

  /** A session of its own with the run's two components as base accelerations, ready to step. */
  private excited(model: SpatialStructuralModel, run: TimeHistoryRun, dampingRatio: number) {
    if (!(run.dt > 0) || run.x.length !== run.y.length || run.x.length < 2) throw new Error(`${run.pairId}: las dos componentes deben tener el mismo paso y número de puntos.`);
    const { session, bare, artifact } = this.open(model);
    try {
      const ops = session.ops;
      // Every mode of the diaphragms with the same damping: what the modal damping of OpenSees gives.
      ops.command('modalDamping', [dampingRatio]);
      const [along, across] = run.orientation === 'recorded' ? [run.x, run.y] : [run.y, run.x];
      ops.command('timeSeries', ['Path', SERIES.x, '-dt', run.dt, '-values', ...along]);
      ops.command('timeSeries', ['Path', SERIES.y, '-dt', run.dt, '-values', ...across]);
      ops.command('pattern', ['UniformExcitation', PATTERNS.x, 1, '-accel', SERIES.x]);
      ops.command('pattern', ['UniformExcitation', PATTERNS.y, 2, '-accel', SERIES.y]);
      ops.command('wipeAnalysis', []);
      ops.constraints('Transformation');
      ops.numberer('RCM');
      ops.system('BandGen');
      ops.command('integrator', ['Newmark', 0.5, 0.25]);
      // Linear, with a constant step and damping: the effective stiffness never changes, so it is factored once.
      ops.command('algorithm', ['Linear', '-factorOnce']);
      ops.analysis('Transient');
      return { session, bare, artifact };
    } catch (error) { session.close(); throw error; }
  }

  private advance(session: OpenSeesNativeSession, run: TimeHistoryRun, step: number): void {
    const status = session.query.analyze(1, run.dt);
    if (status !== 0) throw new Error(`${run.pairId}: OpenSees no completó el paso ${step} (estado ${status}).`);
  }

  /** ux, uy and rz of every diaphragm, as they are now. */
  private floorSampler(session: OpenSeesNativeSession, model: SpatialStructuralModel, artifact: ReturnType<typeof buildArtifact>): () => number[] {
    const masters = Int32Array.from(model.floorConstraints.map((floor) => artifact.nodeTags.get(floor.masterNodeId)!));
    return () => {
      const packed = session.query.nodeDisplacementsPacked(masters, 6);
      return model.floorConstraints.flatMap((_, i) => [packed[6 * i]!, packed[6 * i + 1]!, packed[6 * i + 5]!]);
    };
  }

  private integrate(session: OpenSeesNativeSession, model: SpatialStructuralModel, artifact: ReturnType<typeof buildArtifact>, run: TimeHistoryRun): TimeHistoryRunResult {
    const sampler = new StoryDisplacementSampler(model);
    const floors = this.floorSampler(session, model, artifact);
    const piers = model.wallPiers, pierTags = Int32Array.from(piers.map((pier) => artifact.elementTags.get(pier.id)!));
    const base = piers.map((pier, index) => ({ pier, index })).filter(({ pier }) => pier.levelId === model.floorConstraints[0]!.levelId);
    const top = model.floorConstraints.length - 1, steps = run.x.length - 1, every = Math.max(1, Math.ceil(steps / DRAWN_POINTS));
    let storyPeaks: number[][] | undefined;
    const actionPeaks = piers.map(() => ({ axial: 0, shear: 0, moment: 0 }));
    const peakBaseShear = { x: 0, y: 0 };
    const drawn = { time: [0] as number[], roofX: [0] as number[], roofY: [0] as number[], shearX: [0] as number[], shearY: [0] as number[] };
    for (let step = 1; step <= steps; step++) {
      this.advance(session, run, step);
      const motion = floors(), values = sampler.storyValues(motion);
      storyPeaks = storyPeaks ? storyPeaks.map((row, i) => row.map((peak, j) => Math.max(peak, Math.abs(values[i]![j]!)))) : values.map((row) => row.map(Math.abs));
      const forces = session.query.elementResponsesPacked(pierTags, 12, ['localForce']);
      const actions = piers.map((pier, i) => wallActionFrom(pier, forces.subarray(12 * i, 12 * i + 12)));
      actions.forEach((action, i) => { const peak = actionPeaks[i]!; peak.axial = Math.max(peak.axial, action.axial); peak.shear = Math.max(peak.shear, action.shear); peak.moment = Math.max(peak.moment, action.moment); });
      // Base shear: the in-plane shears of the first storey's walls, those along each direction.
      const shear = (direction: 'x' | 'y') => base.filter(({ pier }) => pier.direction === direction).reduce((sum, { index }) => sum + actions[index]!.signedShear!, 0);
      const vx = shear('x'), vy = shear('y');
      peakBaseShear.x = Math.max(peakBaseShear.x, Math.abs(vx)); peakBaseShear.y = Math.max(peakBaseShear.y, Math.abs(vy));
      if (step % every === 0 || step === steps) {
        drawn.time.push(step * run.dt); drawn.roofX.push(motion[3 * top]!); drawn.roofY.push(motion[3 * top + 1]!); drawn.shearX.push(vx); drawn.shearY.push(vy);
      }
    }
    const series = (values: number[]): TimeSeries => ({ time: drawn.time, values });
    const wallActions: WallStoryAction[] = piers.map((pier, i) => ({ wallId: pier.wallId, levelId: pier.levelId, direction: pier.direction, ...actionPeaks[i]!, station: 'bottom' }));
    return {
      pairId: run.pairId, orientation: run.orientation,
      stories: sampler.storyRows(storyPeaks!), wallActions, peakBaseShear,
      roof: { x: series(drawn.roofX), y: series(drawn.roofY) }, baseShear: { x: series(drawn.shearX), y: series(drawn.shearY) },
    };
  }
}
