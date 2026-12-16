import type { StructuralAnalysisResult } from '../../shared/contracts.js';
import { checkedCases } from './seismicCases.js';
import { withCombinations, type SeismicCombination } from './seismicCombinations.js';

/**
 * What the wall checks are made with: the combinations the engineer marked for design, made on the results of each
 * engine; only the engines that solved their cases, as the static ones alone do not for a combination of modal ones.
 */
export function designAnalysis(result: StructuralAnalysisResult, combinations: readonly SeismicCombination[]): StructuralAnalysisResult {
  const engines = result.engines.map((engine) => ({ ...engine, cases: checkedCases(withCombinations(engine, combinations)) }));
  const able = engines.filter((engine) => engine.cases.length);
  return { ...result, engines: able.length ? able : engines };
}
