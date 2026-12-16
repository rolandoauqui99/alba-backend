import type { E030SeismicZone, E030SoilProfile } from '@app-alba/peru-rne';
import type { ModalShape } from './ModalShape.js';
import type { SpatialStaticCaseResult } from './types.js';

export type ModalCombination = 'CQC' | 'ALTERNATIVE';

/** What a model asks of the modal spectral analysis. kN, m, s. */
/**
 * A response spectrum case: the earthquake of a direction, its modes combined, and the response to its accidental
 * torsion added, its eccentricity this ratio of the plan of each level across the direction; 0, none.
 */
export interface ModalSpectralCase { id: string; direction: 'x' | 'y'; eccentricity: number }

export interface ModalSpectralDefinition {
  /** The edition of E.030 the modal spectral analysis follows. */
  edition: import('@app-alba/peru-rne').E030EditionId;
  zone: E030SeismicZone;
  soilProfile: E030SoilProfile;
  vs30Mps?: number;
  useFactor: number;
  /** R including Ia and Ip. */
  reductionFactor: number;
  seismicWeightKN: number;
  baseElevation: number;
  /** Without height or plan irregularity: 0.80 V and 0.75 R, otherwise 0.90 V and 0.85 R. */
  regular: boolean;
  staticBaseShearKN: number;
  combination: ModalCombination;
  dampingRatio: number;
  /** Omitted: every mode of the diaphragms, three per level. */
  numberOfModes?: number;
  /** The spectral cases, each the response of a direction with its own accidental eccentricity. */
  cases: readonly ModalSpectralCase[];
  /** The plan of each level, m: what the eccentricity of a case is a ratio of. Required for an eccentric case. */
  dimensions?: Readonly<Record<string, { x: number; y: number }>>;
  /** Table 14 row of the drift limit, that of the adopted system; omitted, masonry's (E.070 buildings). */
  driftMaterial?: import('@app-alba/peru-rne').PredominantMaterial;
  /**
   * Directions of different systems (E.030 22.1): each its own spectrum (R), static base shear to scale to and drift
   * row, in place of the three above, which are then X's.
   */
  byDirection?: Readonly<Record<'x' | 'y', { reductionFactor: number; staticBaseShearKN: number; driftMaterial: import('@app-alba/peru-rne').PredominantMaterial }>>;
}

export interface ModalPeriodRow {
  mode: number;
  period: number;
  frequency: number;
  /** Share of the mass taken by the mode, 0 to 1. */
  massRatioX: number;
  massRatioY: number;
  massRatioRz: number;
  cumulativeX: number;
  cumulativeY: number;
  cumulativeRz: number;
}

export interface ModalStoryRow {
  levelId: string;
  /** Design values: already scaled to the minimum base shear. */
  forceKN: number;
  storyShearKN: number;
  /** Largest wall drift of the level along the earthquake, elastic and after 0.75 R or 0.85 R. */
  elasticDrift: number;
  inelasticDrift: number;
  driftLimit: number;
  driftStatus: string;
  governingWallId: string;
}

export interface ModalDirectionResult {
  direction: 'x' | 'y';
  caseId: string;
  effectiveMassRatio: number;
  massCompliant: boolean;
  dynamicBaseShearKN: number;
  staticBaseShearKN: number;
  requiredBaseShearKN: number;
  scaleFactor: number;
  stories: readonly ModalStoryRow[];
}

/** The E.030 design spectrum the analysis used: Sa = ZUCS/R · g, in m/s². */
export interface ModalDesignSpectrum {
  zoneFactor: number;
  useFactor: number;
  soilFactor: number;
  reductionFactor: number;
  tpSeconds: number;
  tlSeconds: number;
  /** The curve, from T = 0, with its corners at 0.2 Tp, Tp and TL. */
  points: readonly { period: number; sa: number }[];
  /** Where each mode falls on it. */
  modes: readonly { mode: number; period: number; sa: number }[];
}

export interface ModalSpectralResult {
  combination: ModalCombination;
  /** Results saved earlier do not have it. With a spectrum per direction, X's. */
  spectrum?: ModalDesignSpectrum;
  /** Directions of different systems: the spectrum of each. */
  spectra?: Readonly<Record<'x' | 'y', ModalDesignSpectrum>>;
  modes: readonly ModalPeriodRow[];
  shapes: readonly ModalShape[];
  directions: readonly ModalDirectionResult[];
  /** One per spectral case: magnitudes, scaled, with the accidental torsion added where it is eccentric. */
  cases: readonly SpatialStaticCaseResult[];
}
