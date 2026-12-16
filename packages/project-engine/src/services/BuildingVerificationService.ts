import {randomUUID} from 'node:crypto';
import {AutoCadBuildingVerificationService,AutoCadBuildingStructuringService,type BuildingVerificationResult} from '@app-alba/building-analysis';
import type {BuildingLoadPreparation} from '@app-alba/structural-core/axial/BuildingLoadPreparation';
import {ProjectGeometrySnapshot} from '@app-alba/structural-analysis/project';
import type {BuildingVerificationRequest,BuildingStructuringRequest,BuildingLoadsReference} from '../shared/contracts.js';
export interface PreparedBuildingLoadsProvider {require(input:BuildingLoadsReference):BuildingLoadPreparation}
/** Holds one metering snapshot. Analysis consumes it through a read-only provider contract. */
export class BuildingVerificationService implements PreparedBuildingLoadsProvider {
 private current:{id:string;key:string;preparation:BuildingLoadPreparation;result:BuildingVerificationResult}|undefined;
 private key(request:BuildingVerificationRequest){return JSON.stringify({input:request.input,layers:request.geometry.layers,tags:request.geometry.tags});}
 isAvailable(request:BuildingLoadsReference):boolean{return !!this.current&&request.preparationId===this.current.id&&this.current.key===this.key(request);}
 require(request:BuildingLoadsReference):BuildingLoadPreparation {
  if(!this.isAvailable(request))throw new Error('El metrado preparado no está disponible o cambió. Ejecuta Metrados.');
  return this.current!.preparation;
 }
 calculateStructuring(request:BuildingStructuringRequest){return AutoCadBuildingStructuringService.calculate(ProjectGeometrySnapshot.fromDocument(request.geometry),request.input);}
 async calculate(request:BuildingVerificationRequest):Promise<BuildingVerificationResult>{return this.prepare(request,true);}
 async calculateMetering(request:BuildingVerificationRequest):Promise<BuildingVerificationResult>{return this.prepare(request,false);}
 verify(request:BuildingLoadsReference):BuildingVerificationResult {
  const preparation=this.require(request);
  const verified=AutoCadBuildingVerificationService.verifyPrepared(preparation,request.input,this.current!.result);
  this.current={...this.current!,...verified};
  return {...verified.result,preparedLoadsId:this.current.id};
 }
 private async prepare(request:BuildingVerificationRequest,verifyAxial:boolean):Promise<BuildingVerificationResult>{
  this.current=undefined;
  const key=this.key(request),prepared=await AutoCadBuildingVerificationService.prepare(ProjectGeometrySnapshot.fromDocument(request.geometry),request.input,false,verifyAxial);
  // Metering carries no density: E.070 wall density is stage 2's own result (the axial check never kept it either).
  const preparation={...prepared.preparation,axial:{...prepared.preparation.axial,density:[]}};
  const id=randomUUID();this.current={id,key,preparation,result:prepared.result};
  return {...prepared.result,preparedLoadsId:id};
 }
}
