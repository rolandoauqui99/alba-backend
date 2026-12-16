import type { ForceLengthUnits } from '@app-alba/engineering-units';
import { shallowFoundationParameters } from '../../adapters/RneDimensionalParameters.js';
import type { NormRuleEngine } from '../../core/rules.js';
import { assertFinite, assertPositive } from '../../core/rules.js';
import type { RuleResult } from '../../core/types.js';
import { e050Rules } from './metadata.js';

/** What a pressure is checked for: the service loads alone, or with the earthquake (E.050 17.1 and 5.11). */
export type E050Loading = 'static' | 'seismic';

/** One row of E.050 Table 8: a limit of angular distortion α = δ/L and what it bounds. */
export interface E050DistortionLimit { readonly id: string; readonly limit: number; readonly description: string }

/** E.050 Table 8, in its order. */
export const E050_2018_DISTORTION_LIMITS: readonly E050DistortionLimit[] = Object.freeze([
  { id: 'structural-damage', limit: 1 / 150, description: 'Daño estructural en edificios convencionales.' },
  { id: 'visible-tilt', limit: 1 / 250, description: 'Pérdida de verticalidad visible en edificios altos y rígidos.' },
  { id: 'cranes', limit: 1 / 300, description: 'Dificultades con puentes grúas.' },
  { id: 'first-cracks', limit: 1 / 300, description: 'Primeras grietas en paredes.' },
  { id: 'no-cracks', limit: 1 / 500, description: 'Límite seguro para edificios en los que no se permiten grietas.' },
  { id: 'rigid-rings', limit: 1 / 500, description: 'Cimentaciones rígidas circulares o anillos de estructuras rígidas, altas y esbeltas.' },
  { id: 'thick-mat', limit: 1 / 650, description: 'Edificios rígidos de concreto sobre un solado de unos 1,20 m.' },
  { id: 'machinery', limit: 1 / 750, description: 'Maquinaria sensible a asentamientos.' },
]);

/**
 * Shallow foundations by E.050 (2018): footings and continuous footings (cimientos corridos). The rules check what the
 * structure brings to the soil against what the soil study (EMS) gives; the soil itself, its bearing capacity and its
 * settlements, are the study's. Values go in and come out in the units the instance is made for; checks are ratios.
 */
export class E050ShallowFoundations2018 {
  protected readonly rules: NormRuleEngine = e050Rules;
  protected readonly clauses = { safetyFactor: '21', allowable: '22.2', depth: '26.2', eccentric: '28.2', distortion: '19.1' };
  /** 21.1 and 21.2: minimum safety factors against a shear failure of the soil. */
  public readonly safetyFactors: Readonly<Record<E050Loading, number>> = Object.freeze({ static: 3.0, seismic: 2.5 });
  /** 26.2: least depth of any foundation not on rock. */
  public readonly minimumDepth: number;
  public constructor(units: ForceLengthUnits) { this.minimumDepth = shallowFoundationParameters(units).minimumDepth; }

  /**
   * 22.2: the allowable pressure is the least of the bearing capacity divided by the safety factor of the loading and
   * the pressure that causes the tolerable settlement; at least one of them must be given.
   */
  public allowablePressure(input: { readonly ultimateCapacity?: number; readonly settlementPressure?: number; readonly loading: E050Loading }): number {
    const candidates = [
      ...(input.ultimateCapacity === undefined ? [] : [input.ultimateCapacity / this.safetyFactors[input.loading]]),
      ...(input.settlementPressure === undefined ? [] : [input.settlementPressure]),
    ];
    if (!candidates.length) throw new Error('E.050 22.2: give the bearing capacity or the pressure of the tolerable settlement.');
    candidates.forEach((value) => assertPositive(value, 'pressure'));
    return Math.min(...candidates);
  }

  /**
   * 28.1 and 28.2: a vertical load Q with moments Mx and My is Q at eccentricities ex = Mx/Q and ey = My/Q, taken by
   * the effective area B'L', each side shortened by twice its eccentricity. Sides of zero mean the load falls outside.
   */
  public effectiveDimensions(width: number, length: number, load: number, momentAlongWidth = 0, momentAlongLength = 0): { width: number; length: number; area: number } {
    assertPositive(width, 'width'); assertPositive(length, 'length'); assertPositive(load, 'load');
    assertFinite(momentAlongWidth, 'moment'); assertFinite(momentAlongLength, 'moment');
    const effectiveWidth = Math.max(0, width - 2 * Math.abs(momentAlongWidth) / load), effectiveLength = Math.max(0, length - 2 * Math.abs(momentAlongLength) / load);
    return { width: effectiveWidth, length: effectiveLength, area: effectiveWidth * effectiveLength };
  }

  /**
   * 23.3: a foundation that is not a rectangle taken as one with its area and its moment of inertia about the axis of
   * the resultant moment: its length along the moment, √(12 I / A), and its width, A over that length.
   */
  public equivalentRectangle(area: number, inertia: number): { width: number; length: number } {
    assertPositive(area, 'area'); assertPositive(inertia, 'inertia');
    const length = Math.sqrt(12 * inertia / area);
    return { width: area / length, length };
  }

  /** The uniform pressure of a load over an effective area; none when the load falls outside the foundation. */
  public pressure(load: number, effectiveArea: number): number | undefined {
    assertFinite(load, 'load'); assertFinite(effectiveArea, 'area');
    return effectiveArea > 0 ? load / effectiveArea : undefined;
  }

  /** 26.2: the depth of foundation, from the ground to its base, at least 0,80 m except on rock, where the PR sets it. */
  public checkDepth(depth: number, onRock = false): RuleResult {
    assertFinite(depth, 'depth');
    if (onRock) return this.rules.rule(this.clauses.depth, 'Profundidad de cimentación', 'manual', 'Sobre roca la profundidad la define el profesional responsable.');
    return this.rules.minimum(this.clauses.depth, 'Profundidad de cimentación', depth / this.minimumDepth, 1, 'ratio');
  }

  /**
   * 22.2 with 28.2: the pressure a load brings to the soil over its effective area, over the allowable. A load whose
   * effective area is none falls outside the foundation, and fails.
   */
  public checkPressure(load: number, effectiveArea: number, allowable: number, loading: E050Loading): RuleResult {
    assertPositive(allowable, 'allowable');
    const title = loading === 'static' ? 'Presión en el suelo con cargas de servicio' : 'Presión en el suelo con sismo', pressure = this.pressure(load, effectiveArea);
    if (pressure === undefined) return this.rules.rule(this.clauses.eccentric, title, 'fail', 'La carga cae fuera del cimiento: no queda área efectiva.');
    return this.rules.maximum(this.clauses.allowable, title, pressure / allowable, 1, 'ratio');
  }

  /** 19.1: the angular distortion of the differential settlement, within the limit of Table 8 adopted. */
  public checkDistortion(distortion: number, limit: number): RuleResult {
    return this.rules.maximum(this.clauses.distortion, 'Distorsión angular', distortion, limit, 'ratio');
  }
}
