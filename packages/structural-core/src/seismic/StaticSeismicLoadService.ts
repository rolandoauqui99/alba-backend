import { e030Edition, type E030EditionId, type E030SeismicZone, type E030SoilProfile } from '@app-alba/peru-rne';
import { SeismicReductionFactor } from './SeismicReductionFactor.js';
import type { BuildingCenterOfMassResult } from '@app-alba/analysis-core';
import type { SpatialLevelInput, SpatialLoadCaseInput } from '../domain/types.js';
import type { SeismicTorsionOptions } from './SeismicTorsionService.js';
import type { ModalCombination } from '../domain/ModalSpectral.js';

export interface StaticSeismicOptions {
  /** The edition of E.030 the seismic loads follow. */
  edition: E030EditionId;
  torsion?: SeismicTorsionOptions;
  level: 'moderate' | 'severe';
  zoneFactor: number;
  useFactor: number;
  soilFactor: number;
  amplificationFactor: number;
  reductionFactor: number;
  /** Adopted height irregularity factor Ia; omitted preserves the regular-building value 1. */
  irregularityHeightFactor?: number;
  /** Adopted plan irregularity factor Ip; omitted preserves the regular-building value 1. */
  irregularityPlanFactor?: number;
  periodSeconds?: number;
  caseNames: { x: string; y: string };
  /** Asks for a modal spectral analysis besides the static cases, which give its minimum base shear. */
  /** dampingRatio: of the CQC, a fraction of critical; omitted, E.030's 0.05. */
  /** The modal analysis and its response spectrum cases; omitted, none. */
  modal?: { zone: E030SeismicZone; soilProfile: E030SoilProfile; vs30Mps?: number; combination: ModalCombination; numberOfModes?: number; dampingRatio?: number;
    cases: readonly import('../domain/ModalSpectral.js').ModalSpectralCase[] };
  /**
   * Each direction with its own system (E.030 22.1): R0 of Table 10, the period of its CT (36.1) and its C. Absent,
   * both directions are E.070 masonry: R of the earthquake level and the one period, as always.
   */
  directions?: Readonly<Record<'x' | 'y', DirectionSeismicOptions>>;
}

type SeismicReduction = ReturnType<typeof SeismicReductionFactor.resolve>;
type DirectionalSeismicResult = ReturnType<typeof StaticSeismicLoadService['single']> & { system: string };
/** The static seismic loads; `directions` only when the directions have systems of their own. */
export type StaticSeismicResult = ReturnType<typeof StaticSeismicLoadService['single']> & { directions?: Readonly<Record<'x' | 'y', DirectionalSeismicResult>> };

export interface DirectionSeismicOptions {
  system: string;
  r0: number;
  periodSeconds: number;
  amplificationFactor: number;
}

/** Moderate response uses Rbase=6 times Ia and Ip, without another 0.5 multiplier. */
export class StaticSeismicLoadService {
  static calculate(mass: BuildingCenterOfMassResult, levels: readonly SpatialLevelInput[], baseElevation: number, options: StaticSeismicOptions): StaticSeismicResult {
    return options.directions
      ? StaticSeismicLoadService.byDirection(mass, levels, baseElevation, options, options.directions)
      : StaticSeismicLoadService.single(mass, levels, baseElevation, options, SeismicReductionFactor.resolve(options));
  }

  /** Both directions alike: one R, one period, one base shear. */
  static single(mass: BuildingCenterOfMassResult, levels: readonly SpatialLevelInput[], baseElevation: number, options: StaticSeismicOptions, reduction: SeismicReduction) {
    for (const value of [options.zoneFactor, options.useFactor, options.soilFactor, options.amplificationFactor]) {
      if (!(value > 0) || !Number.isFinite(value)) throw new RangeError('Seismic factors must be finite and positive.');
    }
    if (!levels.length || levels.length !== mass.levels.length || levels.some((level, i) => level.id !== mass.levels[i]?.id)) {
      throw new Error('Seismic levels must match the ordered weight levels.');
    }
    if (!options.caseNames.x.trim() || !options.caseNames.y.trim() || options.caseNames.x === options.caseNames.y) {
      throw new Error('Configure distinct non-empty X/Y seismic case names.');
    }
    const e030 = e030Edition(options.edition);
    const periodSeconds = options.periodSeconds ?? e030.staticAnalysis.approximatePeriod(
      levels.at(-1)!.elevation - baseElevation, 'masonryDualOrWalls',
    );
    if (!(periodSeconds > 0) || !Number.isFinite(periodSeconds)) throw new RangeError('The period must be finite and positive.');
    const input={...options,reductionFactor:reduction.reductionFactor};
    const baseShear = e030.staticAnalysis.baseShear({ ...input, seismicWeight: mass.totalWeight });
    const forces = e030.staticAnalysis.distributeByHeight(baseShear.baseShearKN, levels.map((level, i) => ({
      level: level.id, weight: mass.levels[i]!.result.totalWeight, height: level.elevation - baseElevation,
    })), periodSeconds).map((force, i) => ({ ...force, height: levels[i]!.elevation - baseElevation }));
    const loadCases: SpatialLoadCaseInput[] = (['x', 'y'] as const).map(direction => ({
      id: options.caseNames[direction],
      levelLoads: forces.map(force => ({ levelId: String(force.level), fx: direction === 'x' ? force.forceKN : 0,
        fy: direction === 'y' ? force.forceKN : 0, mz: 0 })),
    }));
    const exponent = e030.staticAnalysis.heightExponent(periodSeconds);
    const distributionTerms = forces.map((force, i) => mass.levels[i]!.result.totalWeight * force.height ** exponent);
    const distributionDenominator = distributionTerms.reduce((sum, term) => sum + term, 0);
    return { input, reduction, periodSeconds, exponent, distributionTerms, distributionDenominator, baseShear, forces, loadCases };
  }

  /**
   * Directions of different systems: each its own R, T, C, base shear and height distribution, and its case loaded
   * with its own forces. The top-level fields are X's; every reader of a direction reads `directions`.
   */
  private static byDirection(mass: BuildingCenterOfMassResult, levels: readonly SpatialLevelInput[], baseElevation: number, options: StaticSeismicOptions, directions: Readonly<Record<'x' | 'y', DirectionSeismicOptions>>) {
    const one = (direction: 'x' | 'y') => {
      const own = directions[direction];
      const reduction = SeismicReductionFactor.ofSystem({ r0: own.r0, ...(options.irregularityHeightFactor === undefined ? {} : { irregularityHeightFactor: options.irregularityHeightFactor }), ...(options.irregularityPlanFactor === undefined ? {} : { irregularityPlanFactor: options.irregularityPlanFactor }) });
      const { directions: _all, ...common } = options;
      const result = StaticSeismicLoadService.single(mass, levels, baseElevation, { ...common, amplificationFactor: own.amplificationFactor, periodSeconds: own.periodSeconds, reductionFactor: own.r0 }, reduction);
      return { ...result, system: own.system, loadCases: result.loadCases.filter((loadCase) => loadCase.id === options.caseNames[direction]) };
    };
    const x = one('x'), y = one('y');
    return { ...x, loadCases: [...x.loadCases, ...y.loadCases], directions: { x, y } };
  }
}
