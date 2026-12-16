import {OpenSeesNativeSession,type OpenSeesNativeSessionOptions} from 'opensees-ts';
import type {SpatialStructuralModel,SpatialStaticAnalysisResult,SpatialStaticCaseResult} from '@app-alba/structural-core/domain/types';
import {assembleCase,buildArtifact} from './OpenSees3DModelAssembly.js';
import {recoverStaticCase} from './OpenSeesStaticRecovery.js';

export interface UnitLoadTimings {assemblyMs:number;solveMs:number;recoveryMs:number;sessions:number;assemblies:number;solves:number}
/** Elastic static RHS batch. All patterns exist before analysis: K and its factorization stay unchanged. */
export class OpenSeesUnitLoadStrategy {
 timings:UnitLoadTimings={assemblyMs:0,solveMs:0,recoveryMs:0,sessions:0,assemblies:0,solves:0};
 constructor(private readonly options:OpenSeesNativeSessionOptions={}){}
 async analyze(model:SpatialStructuralModel):Promise<SpatialStaticAnalysisResult>{
  if(!model.loadCaseIds.length)throw new Error('No unit load cases.');
  this.timings={assemblyMs:0,solveMs:0,recoveryMs:0,sessions:1,assemblies:1,solves:0};
  const start=performance.now(),session=new OpenSeesNativeSession(this.options),cases:SpatialStaticCaseResult[]=[];
  try{
   const artifact=buildArtifact(model,model.loadCaseIds[0]!);
   assembleCase(session,model,artifact,false);
   model.loadCaseIds.forEach((caseId,index)=>{
    // A compact pulse is zero at all other case times, including time zero.
    const tag=index+1;
    session.ops.command('timeSeries',['Path',tag,'-dt',1,'-startTime',index,'-values',0,1,0]);
    session.ops.pattern('Plain',tag,tag);
    session.ops.loads(model.loads.filter(load=>load.caseId===caseId).map(load=>[artifact.nodeTags.get(load.nodeId)!,load.fx,load.fy,0,0,0,load.mz]));
   });
   session.ops.command('algorithm',['Linear','-factorOnce']);
   this.timings.assemblyMs=performance.now()-start;
   for(const [index,caseId] of model.loadCaseIds.entries()){
    let t=performance.now();
    // Revert only nodal/element state, not the domain or analysis objects. The elastic
    // factorization remains available; each RHS starts from zero displacement.
    if(index){session.ops.reset();session.ops.setTime(index);}
    const status=session.query.analyze(1);this.timings.solveMs+=performance.now()-t;this.timings.solves++;
    t=performance.now();// Every diaphragm: the flexibility couples each floor with the others.
    const result=recoverStaticCase(session,model,{...artifact,caseId},status,false);this.timings.recoveryMs+=performance.now()-t;
    if(!result.converged)throw new Error(`Invalid unit case ${caseId}: status=${status}, equilibrium=${result.equilibriumError}`);
    cases.push(result);
   }
   return {engine:'opensees',modelId:model.id,cases,diagnostics:[JSON.stringify(this.timings)]};
  }finally{session.close();}
 }
}
