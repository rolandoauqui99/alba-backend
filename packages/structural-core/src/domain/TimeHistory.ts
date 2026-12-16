import type { StoryDisplacementRow } from '../seismic/StoryDisplacements.js';
import type { WallStoryAction } from './types.js';

/**
 * One run of the linear time-history analysis: both components of a pair at once, as recorded (x along X) or turned
 * a quarter (x along Y). Accelerations already scaled, m/s², at a constant step.
 */
export interface TimeHistoryRun {
  pairId: string;
  orientation: 'recorded' | 'rotated';
  dt: number;
  x: readonly number[];
  y: readonly number[];
}

/** A history kept to draw it: time and values, thinned to a thousand points at most. */
export interface TimeSeries { time: readonly number[]; values: readonly number[] }

/** What a run gives: the largest value of each response over the whole record. kN, m. */
export interface TimeHistoryRunResult {
  pairId: string;
  orientation: TimeHistoryRun['orientation'];
  /** Largest |drift| and |displacement| of each storey, at its centre of mass and over the floor. */
  stories: readonly StoryDisplacementRow[];
  /** Largest |P|, |V| and |M| at the base of each wall pier. */
  wallActions: readonly WallStoryAction[];
  /** Largest base shear in each direction. */
  peakBaseShear: { x: number; y: number };
  /** Displacement of the top centre of mass, and base shear. */
  roof: { x: TimeSeries; y: TimeSeries };
  baseShear: { x: TimeSeries; y: TimeSeries };
}

/** One run solved again to draw it: the steps it shows, and every how many a frame is kept. */
export interface FloorMotionDefinition {
  dampingRatio: number;
  run: TimeHistoryRun;
  firstStep: number;
  lastStep: number;
  every: number;
}

/** How the diaphragms move during part of a run, relative to the ground. m, rad, s. */
export interface FloorMotionHistory {
  levelIds: readonly string[];
  /** Instant of the first frame, and time between frames. */
  start: number;
  step: number;
  /** ux, uy and rz of each floor, floor after floor, frame after frame. */
  values: readonly number[];
}

export interface LinearTimeHistoryDefinition {
  /** Constant for every mode, a fraction of critical; E.030 48.5 allows 0.05 at most. */
  dampingRatio: number;
  runs: readonly TimeHistoryRun[];
}
