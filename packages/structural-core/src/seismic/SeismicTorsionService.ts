import { e030Edition, type E030EditionId } from '@app-alba/peru-rne';
import type { SpatialStructuralModel, SpatialNodalLoad } from '../domain/types.js';
import type { CenterOfRigidityResult, WallRigidityOptions } from './CenterOfRigidityService.js';

export interface SeismicTorsionOptions {
  rigidity: WallRigidityOptions;
  /** Without the patterns given: the accidental torsion of each direction, with this ratio, where it is enabled. */
  accidental: { enabled: boolean; ratio: number };
  /** The load patterns, each with what it needs; unset, the earthquake of each direction and, as the option above says, its torsion. */
  patterns?: readonly SeismicLoadPattern[];
  /** Per-level physical diaphragm dimensions, metres; omitted => selected slab envelope. */
  dimensions?: Readonly<Record<string, { x: number; y: number }>>;
  /**
   * The static cases to run, each the patterns it applies with their factors; unset, every pattern alone. One of a
   * pattern that does not exist is left out.
   */
  staticCases?: readonly StaticSeismicCase[];
  /** The combinations the engineer defined, to be written with the cases; one of a case not run is left out. */
  combinations?: readonly SeismicResultCombination[];
}
/**
 * A load pattern the program makes with E.030: the earthquake of a direction at the centre of mass of each level, or
 * only the moments of its accidental eccentricity, F·e, the eccentricity its ratio of the plan across the direction.
 */
export type SeismicLoadPattern =
  | { id: string; type: 'seismic'; direction: 'x' | 'y' }
  | { id: string; type: 'torsion'; direction: 'x' | 'y'; eccentricityRatio: number };

/** E.030's accidental eccentricity of a plan dimension: its normative rule at 5%, the ratio given otherwise. m. */
export const accidentalEccentricity = (edition: E030EditionId, ratio: number, dimension: number): number =>
  ratio === 0.05 ? e030Edition(edition).staticAnalysis.accidentalEccentricity(dimension) : ratio * dimension;

/** A static linear case: the load patterns it applies, each with its factor. */
export interface StaticSeismicCase { id: string; patterns: readonly { pattern: string; factor: number }[] }
/**
 * A case the analysis solves, as written to ETABS and SAP2000: the earthquake of a direction at the centre of mass of
 * each level (lateral), only the moments of its accidental eccentricity, F·e at each level (accidental-torsion), or
 * any other sum of patterns (combined).
 */
export interface SeismicCaseDefinition {
  id: string;
  kind: 'lateral' | 'accidental-torsion' | 'combined';
  eccentricityRatio: number;
  direction: 'x' | 'y';
}
/**
 * A combination of the results of the cases, as the engineer defined it: their values added with their signs (linear),
 * their absolute values added (absolute), the square root of the sum of their squares (srss), or the largest in magnitude (envelope), each case with its factor. Design: the
 * direction whose walls it is the demand of; none, only to look at.
 */
export interface SeismicResultCombination {
  id: string;
  type: 'linear' | 'absolute' | 'srss' | 'envelope';
  design?: 'x' | 'y';
  terms: readonly { caseId: string; factor: number }[];
}
export interface EtabsSeismicApplication {
  cases: SeismicCaseDefinition[];
  combinations?: readonly SeismicResultCombination[];
}

export function validateSeismicApplication(model: SpatialStructuralModel, application: EtabsSeismicApplication): void {
  const ids = application.cases.map(item => item.id);
  if (ids.length !== model.loadCaseIds.length || new Set(ids).size !== ids.length || model.loadCaseIds.some(id => !ids.includes(id))) {
    throw new Error('La definicion de casos sismicos no coincide con el modelo.');
  }
  for (const item of application.cases) {
    if (!Number.isFinite(item.eccentricityRatio) || Math.abs(item.eccentricityRatio) > 1 || !['x', 'y'].includes(item.direction)) throw new Error(`Definicion sismica invalida: ${item.id}.`);
  }
  // A combination takes the cases and the combinations defined before it.
  const available = new Set(ids);
  for (const item of application.combinations ?? []) {
    if (!['linear', 'absolute', 'srss', 'envelope'].includes(item.type) || !item.terms.length || item.terms.some(term => !available.has(term.caseId) || !Number.isFinite(term.factor))) throw new Error(`Combinacion sismica invalida: ${item.id}.`);
    available.add(item.id);
  }
}

/** The case of the accidental torsion of a direction, by its name. */
export const torsionCaseId = (direction: 'x' | 'y') => `T${direction.toUpperCase()}`;

/** Forces stay at CM. The only additional moment is accidental torsion. */
export class SeismicTorsionService {
  /** `edition`: the one of E.030 whose accidental torsion applies, that of the static analysis. */
  static apply(edition: E030EditionId, model: SpatialStructuralModel, rigidity: CenterOfRigidityResult, options: SeismicTorsionOptions,
    caseNames: { x: string; y: string }, defaultDimensions: { x: number; y: number }) {
    if (!Number.isFinite(options.accidental.ratio) || options.accidental.ratio < 0 || options.accidental.ratio > 1) throw new Error('accidental.ratio debe estar entre 0 y 1.');
    for (const id of Object.keys(options.dimensions ?? {})) if (!rigidity.levels.some(level => level.levelId === id)) throw new Error(`Dimensiones de diafragma para nivel desconocido: ${id}.`);
    const cases: SeismicCaseDefinition[] = [];
    const loads: SpatialNodalLoad[] = [];
    const rows: { caseId: string; levelId: string; direction: 'x' | 'y'; fx: number; fy: number;
      dimension: number; ratio: number; eccentricity: number; naturalMoment: number; accidentalMoment: number; totalMomentAtCR: number }[] = [];
    const patternsOf = options.patterns ?? (['x', 'y'] as const).flatMap((direction): SeismicLoadPattern[] => [{ id: caseNames[direction], type: 'seismic', direction },
      ...(options.accidental.enabled && options.accidental.ratio > 0 ? [{ id: torsionCaseId(direction), type: 'torsion' as const, direction, eccentricityRatio: options.accidental.ratio }] : [])]);
    if (new Set(patternsOf.map(pattern => pattern.id)).size !== patternsOf.length) throw new Error('Los nombres de los patrones de carga se repiten.');
    const dimensionsOf = (levelId: string) => {
      const own = options.dimensions?.[levelId] ?? defaultDimensions;
      if (![own.x, own.y].every(value => Number.isFinite(value) && value > 0)) throw new Error(`Dimensiones de diafragma invalidas: ${levelId}.`);
      return own;
    };
    for (const pattern of patternsOf) {
      const { direction } = pattern, ratio = pattern.type === 'torsion' ? pattern.eccentricityRatio : 0;
      if (!Number.isFinite(ratio) || ratio < 0 || ratio > 1) throw new Error(`La excentricidad de ${pattern.id} debe estar entre 0 y 1.`);
      const baseLoads = model.loads.filter(load => load.caseId === caseNames[direction]);
      if (baseLoads.length !== rigidity.levels.length) throw new Error(`Faltan fuerzas por nivel para ${caseNames[direction]}.`);
      cases.push({ id: pattern.id, kind: pattern.type === 'seismic' ? 'lateral' : 'accidental-torsion', eccentricityRatio: ratio, direction });
      for (const load of baseLoads) {
        const floor = rigidity.levels.find(level => level.levelId === load.levelId)!;
        const dimensions = dimensionsOf(load.levelId), dimension = direction === 'x' ? dimensions.y : dimensions.x;
        const eccentricity = pattern.type === 'torsion' ? accidentalEccentricity(edition, ratio, dimension) : 0;
        const force = direction === 'x' ? load.fx : load.fy;
        const accidentalMoment = pattern.type === 'torsion' ? e030Edition(edition).staticAnalysis.accidentalTorsion(force, eccentricity) : 0;
        // A torsion pattern carries the moments only: the lateral forces are those of the earthquake.
        const fx = pattern.type === 'seismic' ? load.fx : 0, fy = pattern.type === 'seismic' ? load.fy : 0;
        const naturalMoment = floor.deltaX * fy - floor.deltaY * fx;
        loads.push({ ...load, caseId: pattern.id, fx, fy, mz: accidentalMoment });
        rows.push({ caseId: pattern.id, levelId: load.levelId, direction, fx, fy, dimension, ratio, eccentricity, naturalMoment, accidentalMoment, totalMomentAtCR: naturalMoment + accidentalMoment });
      }
    }
    // The patterns are the earthquake and the torsion of each direction; each static case applies those it names.
    const patterns = new Map(cases.map(item => [item.id, item]));
    const staticCases = (options.staticCases ?? cases.map(item => ({ id: item.id, patterns: [{ pattern: item.id, factor: 1 }] })))
      .filter(item => item.patterns.length && item.patterns.every(entry => patterns.has(entry.pattern) && Number.isFinite(entry.factor)));
    const run: SeismicCaseDefinition[] = [], caseLoads: SpatialNodalLoad[] = [];
    for (const item of staticCases) {
      const own = item.patterns.map(entry => patterns.get(entry.pattern)!);
      const alone = item.patterns.length === 1 && item.patterns[0]!.factor === 1 ? own[0]! : undefined;
      // A pattern alone is the earthquake or the torsion it is; anything else, a combined case.
      run.push({ id: item.id, kind: alone?.kind ?? 'combined', eccentricityRatio: alone?.eccentricityRatio ?? 0, direction: own[0]!.direction });
      // The loads of its patterns at each point, added with their factors.
      const at = new Map<string, SpatialNodalLoad>();
      for (const entry of item.patterns) for (const load of loads.filter(other => other.caseId === entry.pattern)) {
        const key = `${load.levelId}|${load.nodeId}`, previous = at.get(key);
        at.set(key, { ...load, caseId: item.id, fx: (previous?.fx ?? 0) + entry.factor * load.fx, fy: (previous?.fy ?? 0) + entry.factor * load.fy, mz: (previous?.mz ?? 0) + entry.factor * load.mz });
      }
      caseLoads.push(...at.values());
    }
    // Each combination of what is run, or made, before it.
    const available = new Set(run.map(item => item.id)), combinations: SeismicResultCombination[] = [];
    for (const item of options.combinations ?? []) if (item.terms.every(term => available.has(term.caseId))) { combinations.push(item); available.add(item.id); }
    const ids = [...run, ...combinations].map(item => item.id.toLowerCase());
    if (new Set(ids).size !== ids.length) throw new Error('Los nombres de casos sismicos colisionan.');
    const application: EtabsSeismicApplication = { cases: run, combinations };
    // The plan of each level, what an eccentricity of the spectral cases is a ratio of.
    const levelDimensions = Object.fromEntries(rigidity.levels.map(level => [level.levelId, dimensionsOf(level.levelId)]));
    return { model: { ...model, loads: caseLoads, loadCaseIds: run.map(item => item.id) }, application, rows, levelDimensions };
  }
}
