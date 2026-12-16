import type { BuildingProjectSettings } from '../../shared/contracts.js';
import type { ProjectSettings } from './ProjectDocument.js';

type Direction = 'x' | 'y';
type Seismic = BuildingProjectSettings['seismic'];
type RunCase = NonNullable<Seismic['cases']>[number];

/**
 * A load pattern, as in SAP2000, whose forces the program makes with E.030: the earthquake of a direction at the centre
 * of mass of each level, or only the moments of its accidental torsion, its eccentricity a ratio of the plan.
 */
export type LoadPattern = NonNullable<Seismic['patterns']>[number];
export type LoadPatternType = LoadPattern['type'];
export const LOAD_PATTERN_TYPES: readonly { type: LoadPatternType; label: string }[] = [
  { type: 'seismic', label: 'Sismo E.030' }, { type: 'torsion', label: 'Torsión accidental E.030' },
];

/**
 * An analysis case, as in SAP2000: a static linear one, the load patterns it applies with their factors, or a response
 * spectrum one, the earthquake of a direction with its own accidental eccentricity. Skipped: not run.
 */
export type AnalysisCase = RunCase & { skipped?: true };
export type AnalysisCaseType = AnalysisCase['type'];
export const ANALYSIS_CASE_TYPES: readonly { type: AnalysisCaseType; label: string }[] = [
  { type: 'static', label: 'Estático lineal' }, { type: 'spectrum', label: 'Espectro de respuesta' },
];

/** E.030's accidental eccentricity: 5% of the plan across the earthquake (29.5, 37). */
export const E030_ECCENTRICITY = 0.05;

/** The patterns a project starts with: the earthquake of each direction and its accidental torsion. */
const INITIAL_PATTERNS: readonly LoadPattern[] = (['x', 'y'] as const).flatMap((direction): LoadPattern[] => [
  { id: `S${direction.toUpperCase()}`, type: 'seismic', direction },
  { id: `T${direction.toUpperCase()}`, type: 'torsion', direction, eccentricityRatio: E030_ECCENTRICITY },
]);

/** The load patterns of the project: the engineer's, or those it starts with. */
export const loadPatternsOf = (settings: ProjectSettings): readonly LoadPattern[] => settings.loadPatterns ?? INITIAL_PATTERNS;
export const withLoadPatterns = (settings: ProjectSettings, patterns: readonly LoadPattern[]): ProjectSettings => ({ ...settings, loadPatterns: patterns });

/** What keeps a pattern from being made: no name, a name already taken, or an eccentricity out of 0 to 1. */
export function loadPatternProblem(pattern: LoadPattern, patterns: readonly LoadPattern[]): string | undefined {
  const name = pattern.id.trim();
  if (!name) return 'Falta el nombre';
  if (patterns.filter((other) => other.id.trim() === name).length > 1) return `El nombre ${name} ya existe`;
  if (pattern.type === 'torsion' && !(pattern.eccentricityRatio > 0 && pattern.eccentricityRatio <= 1)) return `${name}: la excentricidad debe estar entre 0 y 100 %`;
  return undefined;
}

/** The patterns the analysis makes: those that can be, by their name. */
export function loadPatterns(settings: ProjectSettings): readonly LoadPattern[] {
  const patterns = loadPatternsOf(settings);
  return patterns.filter((pattern) => !loadPatternProblem(pattern, patterns)).map((pattern) => ({ ...pattern, id: pattern.id.trim() }));
}

const initial = new WeakMap<readonly LoadPattern[], readonly AnalysisCase[]>();
/** The cases of the project: the engineer's, or those it starts with, each pattern alone. */
export function analysisCasesOf(settings: ProjectSettings): readonly AnalysisCase[] {
  if (settings.analysisCases) return settings.analysisCases;
  const patterns = loadPatternsOf(settings);
  let value = initial.get(patterns);
  if (!value) initial.set(patterns, value = patterns.map((pattern) => ({ id: pattern.id, type: 'static', patterns: [{ pattern: pattern.id, factor: 1 }] })));
  return value;
}

export const withAnalysisCases = (settings: ProjectSettings, cases: readonly AnalysisCase[]): ProjectSettings => ({ ...settings, analysisCases: cases });

/** The direction of a case: that of its first pattern, or the one it is the response spectrum of. */
export function caseDirection(item: AnalysisCase, patterns: readonly LoadPattern[]): Direction | undefined {
  return item.type === 'spectrum' ? item.direction : patterns.find((pattern) => pattern.id === item.patterns[0]?.pattern)?.direction;
}

/** What keeps a case from being run: no name, a name already taken, no pattern, a pattern that does not exist, or an eccentricity out of 0 to 1. */
export function analysisCaseProblem(item: AnalysisCase, cases: readonly AnalysisCase[], patterns: readonly LoadPattern[]): string | undefined {
  const name = item.id.trim();
  if (!name) return 'Falta el nombre';
  if (cases.filter((other) => other.id.trim() === name).length > 1) return `El nombre ${name} ya existe`;
  if (item.type === 'spectrum') return item.eccentricity >= 0 && item.eccentricity <= 1 ? undefined : `${name}: la excentricidad debe estar entre 0 y 100 %`;
  if (!item.patterns.length) return `${name} no tiene patrones`;
  const missing = item.patterns.find((entry) => !patterns.some((pattern) => pattern.id === entry.pattern));
  return missing ? `${name}: el patrón ${missing.pattern} no existe` : undefined;
}

/** A case the analysis of the project solves, by its name. */
export interface ProjectCase { caseId: string; label: string; direction: Direction | undefined; modal: boolean }

/** The cases of the project that can be run, by their name. */
export function projectCases(settings: ProjectSettings): readonly ProjectCase[] {
  const patterns = loadPatterns(settings), cases = analysisCasesOf(settings);
  return cases.filter((item) => !analysisCaseProblem(item, cases, patterns))
    .map((item) => ({ caseId: item.id.trim(), label: item.id.trim(), direction: caseDirection(item, patterns), modal: item.type === 'spectrum' }));
}

/** A case the chosen engine cannot solve: the simplified method of the E.070 solves static cases only. */
export const engineCannotRun = (item: AnalysisCase, settings: ProjectSettings): boolean => settings.engines[0] === 'simplified' && item.type === 'spectrum';

/** The cases step 6 runs: those of the project that can be, by the chosen engine, but those the engineer chose not to run. */
export function casesToRun(settings: ProjectSettings): readonly RunCase[] {
  const patterns = loadPatterns(settings), cases = analysisCasesOf(settings);
  return cases.filter((item) => !item.skipped && !analysisCaseProblem(item, cases, patterns) && !engineCannotRun(item, settings))
    .map(({ skipped: _skipped, ...item }) => ({ ...item, id: item.id.trim() }));
}
