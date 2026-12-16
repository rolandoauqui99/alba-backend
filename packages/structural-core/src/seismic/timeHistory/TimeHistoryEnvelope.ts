import type { TimeHistoryRunResult } from '../../domain/TimeHistory.js';
import type { WallStoryAction } from '../../domain/types.js';
import type { StoryDisplacementRow, StoryMotion } from '../StoryDisplacements.js';

/** How the runs give the design values, as the edition of E.030 says: the mean of their maxima, or the largest. */
export type TimeHistoryDesignValues = 'mean' | 'maximum';

/** The design values of the runs: of each, its largest value, then the mean or the largest of those. kN, m. */
export interface TimeHistoryEnvelope {
  runs: number;
  /** Absent in results saved before an edition could take the largest: the mean. */
  values?: TimeHistoryDesignValues;
  stories: readonly StoryDisplacementRow[];
  wallActions: readonly WallStoryAction[];
  peakBaseShear: { x: number; y: number };
}

const mean = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
const largest = (values: readonly number[]) => Math.max(...values);

/** Over every run, of each run's largest value, the mean or the largest: storey by storey and wall by wall. */
export function designMaxima(results: readonly TimeHistoryRunResult[], values: TimeHistoryDesignValues): TimeHistoryEnvelope {
  if (!results.length) throw new Error('No hay resultados que combinar.');
  const combine = values === 'mean' ? mean : largest;
  const meanMotion = (motions: readonly StoryMotion[]): StoryMotion => ({ ux: combine(motions.map((m) => m.ux)), uy: combine(motions.map((m) => m.uy)), driftX: combine(motions.map((m) => m.driftX)), driftY: combine(motions.map((m) => m.driftY)) });
  const [first] = results;
  const stories = first!.stories.map((story, i) => ({
    levelId: story.levelId, storyHeight: story.storyHeight,
    master: meanMotion(results.map((result) => result.stories[i]!.master)),
    maximum: meanMotion(results.map((result) => result.stories[i]!.maximum)),
  }));
  const wallActions = first!.wallActions.map((action, i) => ({
    ...action,
    axial: combine(results.map((result) => result.wallActions[i]!.axial)),
    shear: combine(results.map((result) => result.wallActions[i]!.shear)),
    moment: combine(results.map((result) => result.wallActions[i]!.moment)),
  }));
  return { runs: results.length, values, stories, wallActions, peakBaseShear: { x: combine(results.map((r) => r.peakBaseShear.x)), y: combine(results.map((r) => r.peakBaseShear.y)) } };
}

/** The mean, over every run, of each run's largest value. */
export const averageMaxima = (results: readonly TimeHistoryRunResult[]): TimeHistoryEnvelope => designMaxima(results, 'mean');
