import { e030Edition, type RuleResult } from '@app-alba/peru-rne';
import { e030DesignSpectralAcceleration } from '@app-alba/structural-core/seismic/E030DesignSpectrum';
import { scaleRecords } from '@app-alba/structural-core/seismic/timeHistory/RecordScaling';
import { designMaxima } from '@app-alba/structural-core/seismic/timeHistory/TimeHistoryEnvelope';
import { strongMotionSteps } from '@app-alba/structural-core/seismic/timeHistory/GroundMotion';
import type {
    FloorMotionHistory,
    TimeHistoryRun,
} from '@app-alba/structural-core/domain/TimeHistory';
import {
    TIME_HISTORY_RESULT_VERSION,
    type FloorMotionRequest,
    type TimeHistoryRequest,
    type TimeHistoryResult,
} from '../shared/contracts.js';
import type { OpenSeesAnalysisRunner } from './OpenSeesAnalysisRunner.js';
import type { StructuralModelService } from './StructuralModelService.js';

/**
 * Linear time-history analysis of the model of step 5 (E.030 46–49): its masses, its first period, the records
 * scaled to the design spectrum with R = 1, every run solved by OpenSees apart, and the mean of their maxima. It
 * depends on the model and the records alone, not on the seismic analysis of step 6.
 */
export class TimeHistoryService {
    public constructor(
        private readonly models: StructuralModelService,
        private readonly runner: OpenSeesAnalysisRunner,
    ) {}

    public async analyze(
        request: TimeHistoryRequest,
        progress: (message: string) => void,
    ): Promise<TimeHistoryResult> {
        const site = request.model.settings.building.seismicParameters;
        if (!site) throw new Error('Define los parámetros sísmicos E.030 del proyecto.');
        const model = this.models.massiveModel(request.model);
        progress('Tiempo-historia: períodos del modelo');
        const periods = await this.runner.periods(model),
            fundamentalPeriod = periods[0]!;
        const e030 = e030Edition(site.edition);
        const useFactor = e030.buildings.useFactor({
            category: site.category,
            seismicZone: site.zone,
            baseIsolated: site.baseIsolated ?? false,
        });
        const { sa } = e030DesignSpectralAcceleration({
            edition: site.edition,
            zone: site.zone,
            soilProfile: site.soilProfile,
            ...(site.vs30Mps === undefined ? {} : { vs30Mps: site.vs30Mps }),
            useFactor,
            reductionFactor: 1,
        });
        progress('Tiempo-historia: escalando los registros al espectro de diseño con R = 1');
        const scaling = scaleRecords(request.pairs, fundamentalPeriod, sa, site.edition);
        const orientations = request.rotate
            ? (['recorded', 'rotated'] as const)
            : (['recorded'] as const);
        const runs: TimeHistoryRun[] = request.pairs.flatMap((pair, i) =>
            orientations.map((orientation) =>
                scaledRun(pair, scaling.pairs[i]!.factor, orientation),
            ),
        );
        progress(`Tiempo-historia: ${runs.length} análisis en OpenSees`);
        const results = await this.runner.timeHistory(model, {
            dampingRatio: request.dampingRatio,
            runs,
        });
        const envelope = designMaxima(results, e030.timeHistory.designValues(request.pairs.length));
        // Table 14 row of each direction's adopted system; masonry for an E.070 building.
        const systems = request.model.settings.seismic?.structuralSystems;
        const driftMaterial = (direction: 'x' | 'y') =>
            systems
                ? e030.systems.directionSystemParameters(systems[direction]).driftMaterial
                : ('masonry' as const);
        const drift = (direction: 'x' | 'y'): RuleResult[] =>
            envelope.stories.map((story) => ({
                ...e030.driftAndSeparation.checkTimeHistoryDrift(
                    direction === 'x' ? story.maximum.driftX : story.maximum.driftY,
                    driftMaterial(direction),
                ),
                details: { level: story.levelId, direction },
            }));
        return {
            calculationVersion: TIME_HISTORY_RESULT_VERSION,
            periods,
            fundamentalPeriod,
            scaling,
            runs: results,
            envelope,
            checks: [e030.timeHistory.checkDamping(request.dampingRatio), ...scaling.checks],
            driftChecks: [...drift('x'), ...drift('y')],
        };
    }

    /** How the floors move during the strong part of one run, to replay it. It is drawn, not saved: its size is that of the record. */
    public async floorMotion(request: FloorMotionRequest): Promise<FloorMotionHistory> {
        const model = this.models.massiveModel(request.model),
            run = scaledRun(request.pair, request.factor, request.orientation);
        const { first, last } = strongMotionSteps(run.x, run.y),
            every = Math.max(1, Math.floor(request.fundamentalPeriod / FRAMES_PER_PERIOD / run.dt));
        return this.runner.floorMotion(model, {
            dampingRatio: request.dampingRatio,
            run,
            firstStep: first,
            lastStep: last,
            every,
        });
    }
}

/** Frames kept of each vibration of the first mode: enough for it not to look jagged at a slow speed. */
const FRAMES_PER_PERIOD = 10;

/** A pair, scaled, as one run. */
function scaledRun(
    pair: TimeHistoryRequest['pairs'][number],
    factor: number,
    orientation: TimeHistoryRun['orientation'],
): TimeHistoryRun {
    const { x, y, dt } = alignedComponents(pair),
        scaled = (values: readonly number[]) => values.map((value) => factor * value);
    return { pairId: pair.id, orientation, dt, x: scaled(x), y: scaled(y) };
}

/** Both components on the step of the pair: they must share it, and the shorter one is completed with zeros. */
function alignedComponents(pair: TimeHistoryRequest['pairs'][number]) {
    if (Math.abs(pair.x.dt - pair.y.dt) > 1e-9 * pair.x.dt)
        throw new Error(`${pair.name}: las dos componentes deben tener el mismo paso de tiempo.`);
    const length = Math.max(pair.x.accelerations.length, pair.y.accelerations.length);
    const pad = (values: readonly number[]) => [
        ...values,
        ...Array.from({ length: length - values.length }, () => 0),
    ];
    return { dt: pair.x.dt, x: pad(pair.x.accelerations), y: pad(pair.y.accelerations) };
}
