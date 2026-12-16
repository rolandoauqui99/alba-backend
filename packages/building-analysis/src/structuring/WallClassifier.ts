import {meetsGeometricMinimum} from '@app-alba/peru-rne/numeric/limits';
/** Structural role of a drawn wall; it decides which later stages include it. */
export type WallRole = 'load-bearing' | 'non-bearing' | 'partition';

export interface WallClassificationInput {
  id: string;
  tag: string | null;
  /** Plan length and thickness in consistent length units. */
  length: number;
  thickness: number;
  /** Slab area assigned to the wall; zero for walls parallel to a one-way span. */
  tributaryArea: number;
  /** Touches a slab panel, i.e. is connected to the diaphragm. */
  touchesSlab: boolean;
  /** Engineer's decision; always overrides the inference. */
  declaredRole?: WallRole;
}

export interface WallClassificationRules {
  /** E.070 19.2.b: only walls longer than this count for wall density (1.20 m). */
  minimumDensityLength: number;
  /** Minimum effective thickness of a load-bearing wall (E.070 19.1.a); omit to skip the check. */
  minimumBearingThickness?: number;
}

export interface WallClassification {
  id: string;
  tag: string | null;
  role: WallRole;
  source: 'declared' | 'inferred';
  /** Included in the E.070 density ratio Σ L·t / Ap. */
  countsForDensity: boolean;
  /** Receives slab gravity load (false for load-bearing walls parallel to a one-way span). */
  receivesSlabLoad: boolean;
  reasons: string[];
}

/**
 * Proposes a role for every wall from plan geometry, keeping the engineer's declared roles.
 * Pure: geometry extraction and code values are supplied by the caller.
 */
export class WallClassifier {
  static classify(walls: readonly WallClassificationInput[], rules: WallClassificationRules): WallClassification[] {
    validateRules(rules);
    return walls.map((wall) => {
      validateWall(wall);
      const reasons: string[] = [];
      const role = wall.declaredRole ?? inferRole(wall, rules, reasons);
      if (wall.declaredRole) reasons.push('Rol declarado por el ingeniero.');
      const receivesSlabLoad = role === 'load-bearing' && wall.tributaryArea > 0;
      if (role === 'load-bearing' && !receivesSlabLoad) reasons.push('No recibe carga de losa (paralelo a la dirección de armado); resiste solo sismo.');
      const countsForDensity = role === 'load-bearing' && wall.length > rules.minimumDensityLength;
      if (role === 'load-bearing' && !countsForDensity) reasons.push(`L ≤ ${rules.minimumDensityLength}: no se considera en la densidad de muros (E.070 19.2.b).`);
      return {
        id: wall.id,
        tag: wall.tag,
        role,
        source: wall.declaredRole ? 'declared' : 'inferred',
        countsForDensity,
        receivesSlabLoad,
        reasons,
      };
    });
  }
}

function inferRole(wall: WallClassificationInput, rules: WallClassificationRules, reasons: string[]): WallRole {
  if (rules.minimumBearingThickness !== undefined && !meetsGeometricMinimum(wall.thickness,rules.minimumBearingThickness)) {
    reasons.push(`t < ${rules.minimumBearingThickness}: no alcanza el espesor mínimo de muro portante (E.070 19.1.a); se propone tabique.`);
    return 'partition';
  }
  if (!wall.touchesSlab) {
    reasons.push('Sin contacto con la losa: no está conectado al diafragma (cerco o parapeto).');
    return 'non-bearing';
  }
  reasons.push('Conectado al diafragma.');
  return 'load-bearing';
}

function validateRules(rules: WallClassificationRules): void {
  if (!(rules.minimumDensityLength >= 0) || !Number.isFinite(rules.minimumDensityLength)) {
    throw new RangeError('minimumDensityLength must be a finite non-negative number.');
  }
  if (rules.minimumBearingThickness !== undefined && !(rules.minimumBearingThickness > 0 && Number.isFinite(rules.minimumBearingThickness))) {
    throw new RangeError('minimumBearingThickness must be a finite positive number.');
  }
}

function validateWall(wall: WallClassificationInput): void {
  for (const [name, value] of [['length', wall.length], ['thickness', wall.thickness], ['tributaryArea', wall.tributaryArea]] as const) {
    if (!Number.isFinite(value) || value < 0) throw new RangeError(`Wall ${wall.tag ?? wall.id}: ${name} must be a finite non-negative number.`);
  }
}
