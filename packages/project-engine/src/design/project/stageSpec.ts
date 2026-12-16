import type { JobId, ProjectDocument } from './ProjectDocument.js';

export type StageId = 'geometry' | 'metering' | 'structuring' | 'loads' | 'model' | 'seismic' | 'moderate' | 'severe' | 'confinement' | 'complementary' | 'documentation';

export type StageStatus = 'unavailable' | 'pending' | 'configured' | 'running' | 'executed' | 'pass' | 'fail' | 'stale';

/** Normative outcome of a finished stage; undefined when the stage has no checks. */
export type StageOutcome = 'pass' | 'fail' | undefined;

export interface StageSpec {
  id: StageId;
  number: number;
  title: string;
  /** Stage whose results must exist first; the order shown in the navigator. A common stage names common ones only. */
  dependsOn?: StageId;
  /**
   * A module's stage that goes before this common one, where the module is in the project: the common stage then
   * follows it. So a module puts its steps in the flow without the common ones naming them.
   */
  precedes?: StageId;
  /** Run from its own window, not by the automatic flow. */
  manual?: boolean;
  job?: JobId;
  /** Missing capability, stated instead of offering a control that would not compute anything. */
  unavailable?: string;
  blocksNext?:string;
  outcome?(document: ProjectDocument): StageOutcome;
}

export function ruleOutcome(statuses: readonly string[]): StageOutcome {
  if (statuses.includes('fail')) return 'fail';
  return statuses.length && statuses.every((status) => status === 'pass') ? 'pass' : undefined;
}
