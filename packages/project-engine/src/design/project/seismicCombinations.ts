import type { EngineCaseSummary, EngineSummary } from '../../shared/contracts.js';
import { absoluteSum, combinedCase, largestMagnitude, linearSum, squareRootSum, type CaseValueRule } from '../../shared/caseCombination.js';
import type { ProjectSettings } from './ProjectDocument.js';
import { projectE030 } from './norms.js';
import { unsignedCase } from './seismicCases.js';
import { casesToRun, loadPatterns, loadPatternsOf, type LoadPattern, type ProjectCase } from './analysisCases.js';

type Direction = 'x' | 'y';
export type CombinationType = 'linear' | 'absolute' | 'srss' | 'envelope';
/** A case solved by the analysis, or a combination defined before the one it is a term of. */
export interface CombinationTerm { caseId: string; factor: number }
/**
 * A combination the engineer defines on the results of the solved seismic cases and of the combinations before it.
 * Design: the direction whose walls it is the demand of, the one steps 7 to 9 check them with; none, only to look at.
 * Skipped: not made when the analysis is run.
 */
export interface SeismicCombination { name: string; type: CombinationType; design?: Direction; skipped?: true; terms: readonly CombinationTerm[] }

export const COMBINATION_TYPES: readonly { type: CombinationType; label: string }[] = [
  { type: 'linear', label: 'Suma' }, { type: 'absolute', label: 'Suma de absolutos' }, { type: 'srss', label: 'Raíz de la suma de los cuadrados' }, { type: 'envelope', label: 'Envolvente' },
];
const RULES: Record<CombinationType, (factors: readonly number[]) => CaseValueRule> = { linear: linearSum, absolute: absoluteSum, srss: squareRootSum, envelope: largestMagnitude };

/** Solved by the analysis itself: what a combination is made of, first of all. */
const solved = (item: EngineCaseSummary) => item.role === 'reference' || item.role === 'component' || item.role === 'case';

/**
 * Those a project starts with, until the engineer edits them: the demand of each direction as E.030 asks for it, its
 * earthquake, its accidental torsion and, from its 2026 edition, 30% of the other one, in absolute value (37 b, 28.1, 33.3).
 */
function initialCombinations(settings: ProjectSettings): readonly SeismicCombination[] {
  const perpendicular = projectE030(settings).staticAnalysis.combinesDirections, patterns = loadPatterns(settings);
  // The cases a project starts with are its patterns alone: the earthquake of each direction and its torsion.
  const of = (type: 'seismic' | 'torsion', direction: Direction) => patterns.find((pattern) => pattern.type === type && pattern.direction === direction)?.id;
  return (['x', 'y'] as const).map((direction) => {
    const other = direction === 'x' ? 'y' : 'x', own = [of('seismic', direction), of('torsion', direction)].filter((id): id is string => !!id), across = of('seismic', other);
    return { name: `Envolvente ${direction.toUpperCase()}`, type: 'absolute', design: direction, terms: [
      ...own.map((caseId) => ({ caseId, factor: 1 })), ...(perpendicular && across ? [{ caseId: across, factor: 0.3 }] : []),
    ] };
  });
}

const initial = new WeakMap<readonly LoadPattern[], Map<string, readonly SeismicCombination[]>>();
/** The combinations of the project: the engineer's, or those it starts with. */
export function seismicCombinationsOf(settings: ProjectSettings): readonly SeismicCombination[] {
  if (settings.seismicCombinations) return settings.seismicCombinations;
  const edition = settings.building.seismicParameters.edition;
  // They follow the patterns and the edition, until the engineer edits them.
  const patterns = loadPatternsOf(settings);
  let byEdition = initial.get(patterns);
  if (!byEdition) initial.set(patterns, byEdition = new Map());
  let value = byEdition.get(edition);
  if (!value) byEdition.set(edition, value = initialCombinations(settings));
  return value;
}

/** What keeps a combination from being made: no name, a name already taken, or no case. */
export function combinationProblem(combination: SeismicCombination, combinations: readonly SeismicCombination[], taken: readonly string[]): string | undefined {
  const name = combination.name.trim();
  if (!name) return 'Falta el nombre';
  if (taken.includes(name) || combinations.filter((other) => other.name.trim() === name).length > 1) return `El nombre ${name} ya existe`;
  if (!combination.terms.length) return `${name} no tiene casos`;
  return undefined;
}

/** What a combination can take: every case of the project, and the combinations before it, by their name. */
export const combinationTerms = (cases: readonly ProjectCase[], combinations: readonly SeismicCombination[], index: number) => ({
  cases: cases.map(({ caseId, label }) => ({ caseId, label })),
  combinations: combinations.slice(0, index).map((item) => ({ caseId: item.name.trim(), label: item.name.trim() })).filter((item) => item.caseId),
});

/** None is kept as none: the project then has no combination, not those it starts with. */
export const withSeismicCombinations = (settings: ProjectSettings, combinations: readonly SeismicCombination[]): ProjectSettings =>
  ({ ...settings, seismicCombinations: combinations });

/** The combinations that are made: those not skipped, each of what is made before it, with no problem. */
function madeCombinations(combinations: readonly SeismicCombination[], solvedIds: readonly string[]): readonly SeismicCombination[] {
  const made: SeismicCombination[] = [], available = new Set(solvedIds);
  for (const combination of combinations) {
    if (combination.skipped || combinationProblem(combination, combinations, solvedIds) || combination.terms.some((term) => !available.has(term.caseId))) continue;
    made.push(combination); available.add(combination.name.trim());
  }
  return made;
}

/** The combinations as the analysis writes them to ETABS and SAP2000: those made with the cases it runs, by their name. */
export const analysisCombinations = (settings: ProjectSettings) => madeCombinations(seismicCombinationsOf(settings), casesToRun(settings).map((item) => item.id))
  .map(({ name, type, design, terms }) => ({ id: name.trim(), type, ...(design ? { design } : {}), terms }));

/** The directions without a combination to design their walls with, among those made with the cases that are run. */
export const directionsWithoutDesign = (settings: ProjectSettings): readonly Direction[] => {
  const made = madeCombinations(seismicCombinationsOf(settings), casesToRun(settings).map((item) => item.id));
  return (['x', 'y'] as const).filter((direction) => !made.some((item) => item.design === direction));
};

const cache = new WeakMap<EngineSummary, { combinations: readonly SeismicCombination[]; value: EngineSummary }>();

/**
 * The cases of an engine with the engineer's combinations after them, each on the results of the cases and the
 * combinations it takes. One skipped, or that cannot be made, is left out.
 */
export function withCombinations(engine: EngineSummary, combinations: readonly SeismicCombination[] | undefined): EngineSummary {
  if (!combinations?.length) return engine;
  const cached = cache.get(engine);
  if (cached?.combinations === combinations) return cached.value;
  const own = engine.cases.filter(solved), made: EngineCaseSummary[] = [];
  for (const combination of madeCombinations(combinations, own.map((item) => item.caseId))) {
    const parts = combination.terms.map((term) => [...own, ...made].find((item) => item.caseId === term.caseId)!);
    const directions = new Set(parts.map((item) => item.direction));
    // A sum keeps the signs, and so does an envelope, of the value it takes; a sum of absolute values or of squares has none.
    const signed = (combination.type === 'linear' || combination.type === 'envelope') && parts.every((item) => !unsignedCase(item));
    const direction = combination.design ?? (directions.size === 1 ? parts[0]!.direction : undefined);
    made.push(combinedCase(parts, RULES[combination.type](combination.terms.map((term) => term.factor)), {
      caseId: combination.name.trim(), role: combination.design ? 'design' : 'combination', terms: combination.terms,
      accidentalTorsion: parts.some((item) => item.accidentalTorsion), ...(direction ? { direction } : {}), ...(signed ? {} : { unsigned: true }),
    }, signed));
  }
  const value = made.length ? { ...engine, cases: [...engine.cases, ...made] } : engine;
  cache.set(engine, { combinations, value });
  return value;
}
