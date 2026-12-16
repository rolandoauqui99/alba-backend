import type { WallShearBackbone } from '../seismic/pushover/ConfinedMasonryBackbone.js';
import type { AnalysisDirection } from './types.js';

/** A confined masonry wall of one storey whose shear the pushover lets crack: its diagonal cracking shear, kN. */
export interface PushoverWall {
  wallId: string;
  levelId: string;
  /** Vm of E.070 26.3, with its gravity load and α. */
  crackingShear: number;
}

/**
 * A sill of the first storey: a post of masonry from the base to the window, with no tie-columns. It cracks in shear
 * as a wall does, along the envelope without dowels, from its own Vm.
 */
export interface PushoverSill {
  /** Its bar in the model. */
  frameId: string;
  crackingShear: number;
}

/**
 * A nonlinear static analysis of the model in one direction and sense: the walls given crack in shear along their
 * envelope, every other element stays elastic. The lateral forces keep the shape of the pattern, the roof is pushed.
 */
export interface PushoverDefinition {
  direction: AnalysisDirection;
  sense: 1 | -1;
  /** Share of each floor in the lateral force, by level id: they add up to 1. */
  pattern: Readonly<Record<string, number>>;
  walls: readonly PushoverWall[];
  sills: readonly PushoverSill[];
  /** Roof displacement over the height of the building at which the push stops if nothing stops it before. */
  targetRoofDrift: number;
  /** Steps to reach it, before any is halved. */
  steps: number;
  /** The push stops once the base shear, past its peak, drops below this share of it. */
  stopAtStrengthShare: number;
}

/** The states of a wall along its envelope, the first point of the curve each is reached at. */
export interface PushoverWallResult {
  /** A confined wall, or a sill post (its id, that of its bar). */
  kind: 'wall' | 'sill';
  wallId: string;
  levelId: string;
  direction: AnalysisDirection;
  /** The envelope of the whole wall, and its height. */
  backbone: WallShearBackbone;
  height: number;
  reached: Partial<Record<keyof WallShearBackbone, number>>;
  /** Its shear and its displacement over its height at the last point. */
  finalShear: number;
  finalDrift: number;
}

export interface PushoverPoint {
  /** Roof displacement in the direction pushed, m, and the base shear, kN; both with the sense of the push. */
  roofDisplacement: number;
  baseShear: number;
  /** Drift of each storey in the direction pushed, by level id, bottom to top. */
  drifts: Readonly<Record<string, number>>;
  /** ux, uy (m) and rz (rad) of each floor, in the order of the levels of the result: the deformed building, to replay it. */
  motion: readonly number[];
}

export type PushoverStop = 'target' | 'strength' | 'convergence';

export interface PushoverResult {
  direction: AnalysisDirection;
  sense: 1 | -1;
  /** Height of the roof over the base, m. */
  height: number;
  levelIds: readonly string[];
  curve: readonly PushoverPoint[];
  walls: readonly PushoverWallResult[];
  /** Walls of the model that stayed elastic: not confined masonry, or with no cracking shear given. */
  elasticWalls: readonly string[];
  stop: PushoverStop;
  /** Why it stopped, said to the engineer. */
  stopReason: string;
  /**
   * At the last point, the base shear in the direction pushed by what reaches each support: walls in their plane,
   * walls out of it, sill posts, and any other support. kN, with the sense of the push.
   */
  baseShearByGroup: Readonly<Record<'inPlane' | 'outOfPlane' | 'sills' | 'other', number>>;
}
