import {LocalShearVerification,type LocalShearRequest,type LocalShearResult} from './LocalShearVerification.js';
import {GlobalShearVerification} from './GlobalShearVerification.js';
export interface BuildingShearRequest extends Omit<LocalShearRequest,'analysis'> {
 analysis:LocalShearRequest['analysis'] & {levels:readonly {id:string;storyShearKN:number;designStoryShearKN?:{x:number;y:number}}[]};
}
/** Coordinates two independent checks over a single set of wall resistances and solved actions. */
export class BuildingShearVerification {
 constructor(private readonly local=new LocalShearVerification(),private readonly global=new GlobalShearVerification()){}
 calculate(request:BuildingShearRequest):LocalShearResult {
  const local=this.local.calculate(request);
  const global=this.global.calculate({local,levels:request.analysis.levels,cases:request.analysis.engines.flatMap(engine=>engine.cases.map(c=>({engine:engine.engine,caseId:c.caseId,...(c.direction?{direction:c.direction}:{})})))});
  return {...local,calculationVersion:'building-shear/3',global,warnings:[...local.warnings,...global.summary.filter(r=>r.result.status==='fail').map(r=>`Corte global no conforme: ${r.engine}/${r.levelId}/${r.direction.toUpperCase()} (${r.caseId}).`)]};
 }
}
