import { compareWallTags } from '@app-alba/analysis-core/utils/compareWallTags';
import type { EngineCaseSummary } from '../../shared/contracts.js';
import { sameTag } from './selectors.js';
import { wallStories, type WallStory } from './wallDiagram.js';

/** The case a wall opens on: the envelope of its own direction, or the first one. */
export function openingCase(cases: readonly EngineCaseSummary[], wall: string | undefined): EngineCaseSummary | undefined {
  const direction = wall ? cases.flatMap((item) => item.wallActions).find((action) => sameTag(action.wallId, wall))?.direction : undefined;
  return cases.find((item) => item.role === 'design' && item.direction === direction) ?? cases[0];
}

/** Every wall the analysis gave forces to, in the order walls are listed. */
export const wallsOf = (cases: readonly EngineCaseSummary[]): string[] =>
  [...new Set(cases.flatMap((item) => item.wallActions.map((action) => action.wallId)))].sort(compareWallTags);

export interface WallForceFigure { wall: string; caseId: string; stories: readonly WallStory[] }

/**
 * What is drawn of each wall, in one case or, without it, in the one the wall opens on. A wall without forces in the
 * case, or whose case did not converge, is left out and named apart.
 */
export function wallForceFigures(levels: readonly { id: string; elevation: number }[], cases: readonly EngineCaseSummary[], walls: readonly string[], caseId?: string): { figures: WallForceFigure[]; left: string[] } {
  const figures: WallForceFigure[] = [], left: string[] = [];
  for (const wall of walls) {
    const loadCase = caseId ? cases.find((item) => item.caseId === caseId) : openingCase(cases, wall);
    const stories = loadCase?.converged ? wallStories(levels, loadCase.wallActions, wall) : [];
    if (loadCase && stories.length) figures.push({ wall, caseId: loadCase.caseId, stories }); else left.push(wall);
  }
  return { figures, left };
}
