import type { EngineCaseSummary, EngineSummary } from '../../shared/contracts.js';
import { combinedCase } from '../../shared/caseCombination.js';
import type { StageId } from './stageSpec.js';

type Direction = 'x' | 'y';
const DIRECTIONS: readonly Direction[] = ['x', 'y'];

/** Stages whose results are design checks: what is shown in them is the demand each wall must meet. */
const DESIGN_STAGES: ReadonlySet<StageId> = new Set<StageId>(['moderate', 'severe', 'confinement', 'complementary']);

/** The case a direction is understood with: its earthquake alone, with its sign. Results saved earlier: their first one. */
export function referenceCase(engine: EngineSummary, direction: Direction): EngineCaseSummary | undefined {
  const own = engine.cases.filter((item) => item.direction === direction);
  // Results saved earlier: the one without accidental eccentricity, or a modal one, which carries it in itself.
  return own.find((item) => item.role === 'reference') ?? own.find((item) => !item.role && !item.accidentalTorsion) ?? own.find((item) => !item.role);
}

/** The combinations the walls are designed with, those of the engineer marked for design, by their direction. */
const designCases = (engine: EngineSummary): readonly EngineCaseSummary[] =>
  DIRECTIONS.flatMap((direction) => engine.cases.filter((item) => item.role === 'design' && item.direction === direction && item.converged));

/** What the walls are checked with: the design combinations; results saved earlier, without roles, all their cases. */
export const checkedCases = (engine: EngineSummary): readonly EngineCaseSummary[] =>
  engine.cases.some((item) => item.role) ? engine.cases.filter((item) => item.role === 'design') : engine.cases;

/** Cases looked at together under a title; without one, a list of their own. */
export interface CaseGroup { label?: string; cases: readonly EngineCaseSummary[] }


/**
 * The cases as they are looked at: the combinations of the engineer, in the order he gave them, and apart every case the
 * analysis ran; in a design stage, the design combinations alone. Results saved earlier, without roles, as they are.
 */
export function caseGroups(engine: EngineSummary, stage?: StageId): readonly CaseGroup[] {
  if (!engine.cases.some((item) => item.role)) return [{ cases: engine.cases }];
  if (stage && DESIGN_STAGES.has(stage)) return [{ cases: designCases(engine) }];
  // The cases in the order the engineer defined them: the static ones, then the response spectrum ones.
  const solved = engine.cases.filter((item) => item.role === 'reference' || item.role === 'component' || item.role === 'case');
  return [
    { label: 'Combinaciones', cases: engine.cases.filter((item) => item.role === 'design' || item.role === 'combination') },
    { label: 'Casos', cases: solved },
  ].filter((group) => group.cases.length);
}

/** The cases looked at, one after the other. */
export const viewCases = (engine: EngineSummary, stage?: StageId): readonly EngineCaseSummary[] => caseGroups(engine, stage).flatMap((group) => group.cases);

/** How a case is named on screen: the name the engineer gave it. */
export const caseLabel = (loadCase: EngineCaseSummary): string => loadCase.caseId;

/** A case of magnitudes, without sign: a modal one, or a combination of absolute values, an envelope or of modal cases. */
export const unsignedCase = (loadCase: EngineCaseSummary) => !!loadCase.modal || !!loadCase.unsigned;

/**
 * A direction's earthquake with its accidental torsion one way and the other, with their signs: what the ends of each
 * floor are compared with for the torsional irregularity of E.030. None without a torsion case.
 */
export function withAccidentalTorsion(engine: EngineSummary, direction: Direction): readonly EngineCaseSummary[] {
  const base = referenceCase(engine, direction), torsion = engine.cases.find((item) => item.direction === direction && item.role === 'component' && item.converged);
  if (!base || !torsion) return [];
  return [1, -1].map((sign) => combinedCase([base, torsion], (values) => values[0]! + sign * values[1]!,
    { caseId: `${base.caseId}${sign > 0 ? '+' : '-'}${torsion.caseId}`, direction, accidentalTorsion: true }));
}
