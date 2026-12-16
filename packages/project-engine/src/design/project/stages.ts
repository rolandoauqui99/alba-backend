import { isJobCurrent, jobRequirements } from './jobs.js';
import type { JobId, ProjectDocument } from './ProjectDocument.js';

export type { StageId, StageStatus, StageSpec, StageOutcome } from './stageSpec.js';
import type { StageId, StageSpec, StageStatus } from './stageSpec.js';
import { ALL_STAGES, projectStages } from './modules/registry.js';

/** Every stage of the application, common and of each module, in order: what the flow is built from. */
export const STAGES: readonly StageSpec[] = ALL_STAGES;
export { projectStages };

export const stageById = (id: StageId): StageSpec => STAGES.find((stage) => stage.id === (id==='severe'?'moderate':id))!;

export function stageStatus(document: ProjectDocument, stage: StageSpec, runningJob?: JobId): StageStatus {
  if (stage.unavailable) return 'unavailable';
  // Its results read live from the project, nothing to run.
  if (!stage.job) return 'configured';
  if (runningJob === stage.job) return 'running';
  const record = document.jobs[stage.job];
  if (!record) return jobRequirements(document,stage.job).length ? 'pending' : 'configured';
  if (!isJobCurrent(document, stage.job)) return 'stale';
  return stage.outcome?.(document) ?? 'executed';
}

export const STATUS_LABELS: Readonly<Record<StageStatus, string>> = {
  unavailable: 'No disponible',
  pending: 'Pendiente',
  configured: 'Configurado',
  running: 'En ejecución',
  executed: 'Ejecutado',
  pass: 'Conforme',
  fail: 'No conforme',
  stale: 'Desactualizado',
};

/** Whether the next step may follow a step in this state: in free mode a non-conforming result goes on as well. */
export function stageAllowsNext(document:ProjectDocument,status:StageStatus):boolean {
 return status==='executed'||status==='pass'||(status==='fail'&&document.settings.workflowMode==='free');
}

/** A step is selectable for consultation, but may run only after its predecessor is current, and conforming in strict mode. */
/**
 * The stage a stage follows in a project: a module's stage that goes before it, where the project has that module;
 * else the one it depends on, passing over those the project's modules do not bring.
 */
export function stagePredecessor(settings:ProjectDocument['settings'],stage:StageSpec):StageSpec|undefined {
 const present=projectStages(settings);
 const inserted=present.filter(item=>item.precedes===stage.id).sort((a,b)=>b.number-a.number)[0];
 if(inserted)return inserted;
 if(!stage.dependsOn)return undefined;
 let previous=stageById(stage.dependsOn);
 while(!present.includes(previous)){
  const before=present.filter(item=>item.precedes===previous.id).sort((a,b)=>b.number-a.number)[0];
  if(before)return before;
  if(!previous.dependsOn)return undefined;
  previous=stageById(previous.dependsOn);
 }
 return previous;
}
export function stageRequirement(document:ProjectDocument,stage:StageSpec):string|undefined {
 const previous=stagePredecessor(document.settings,stage);
 if(!previous)return undefined;
 if(previous.blocksNext)return previous.blocksNext;
 if(stageAllowsNext(document,stageStatus(document,previous)))return undefined;
 return document.settings.workflowMode==='free'?`Primero ejecuta ${previous.title} con resultados vigentes.`:`Primero ejecuta ${previous.title} con resultados vigentes y conformes.`;
}
