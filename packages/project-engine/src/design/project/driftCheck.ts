import type { RuleStatus } from '@app-alba/peru-rne';
import type { EngineCaseSummary, StructuralAnalysisResult } from '../../shared/contracts.js';
import type { ProjectSettings } from './ProjectDocument.js';
import { projectE030 } from './norms.js';
import { analysisSystems } from './structuralSystem.js';

type Direction = 'x' | 'y';

/** The drift of one storey of a case in its direction: elastic, as the analysis gives it, and as E.030 checks it. */
export interface StoryDriftCheck {
  levelId: string;
  storyHeight: number;
  /** Δ/h of the analysis, the largest of the level. */
  elastic: number;
  /** 0.75 R regular, 0.85 R irregular. */
  factor: number;
  inelastic: number;
  limit: number;
  status: RuleStatus;
}

/**
 * E.030 drift check of a case in its direction, storey by storey, top to bottom: the elastic drift of the analysis,
 * the largest of each level, amplified as article 50 asks, against the limit of Table 14 for the system of the
 * direction. Regular when the project uses Ia = Ip = 1.
 */
export function storyDriftChecks(settings: ProjectSettings, analysis: StructuralAnalysisResult, loadCase: EngineCaseSummary, direction: Direction): readonly StoryDriftCheck[] {
  if (!loadCase.converged || !loadCase.stories?.length) return [];
  const e030 = projectE030(settings), systems = analysisSystems(settings);
  const material = systems ? e030.systems.directionSystemParameters(systems[direction]).driftMaterial : 'masonry';
  const seismic = settings.seismic as ProjectSettings['seismic'] & { irregularityHeightFactor?: number; irregularityPlanFactor?: number };
  const regular = (seismic.irregularityHeightFactor ?? 1) === 1 && (seismic.irregularityPlanFactor ?? 1) === 1;
  const reduction = analysis.seismic.directions?.[direction].reductionFactor ?? analysis.seismic.reductionFactor;
  const factor = e030.driftAndSeparation.amplifiedDisplacement(1, reduction, regular);
  return [...loadCase.stories].reverse().map((story) => {
    const elastic = Math.abs(direction === 'x' ? story.maximum.driftX : story.maximum.driftY);
    const inelastic = e030.driftAndSeparation.amplifiedDisplacement(elastic, reduction, regular);
    const check = e030.driftAndSeparation.checkDrift(inelastic, material);
    return { levelId: story.levelId, storyHeight: story.storyHeight, elastic, factor, inelastic, limit: check.limit?.value ?? e030.driftAndSeparation.driftLimit(material), status: check.status };
  });
}
