import {ConsistentUnitSystem,units,type ForceLengthUnits} from '@app-alba/engineering-units';
import type {RuleResult} from '@app-alba/peru-rne';
import type {BuildingVerificationModel,DensityRuleInput,VerificationWall} from './MasonryVerificationEngine.js';
import {createMasonryVerificationEngine,type MasonryNumericReport} from './RneMasonryVerificationRules.js';
/** @deprecated Alias of ForceLengthUnits, kept for existing callers. */
export type VerificationUnitContext = ForceLengthUnits;
function reportAdapter(context:ForceLengthUnits) {
 const system=new ConsistentUnitSystem(context);
 return (r:MasonryNumericReport):RuleResult=>{
  const value=(n:number)=>r.kind==='stress'?units.convert(system.toSI(n,'stress'),'Pa','MPa'):n;
  return {code:'RNE-E.070',edition:'2006',clause:r.clause,title:r.title,status:r.status,message:r.message,
   demand:r.demand===null?null:{value:value(r.demand),unit:r.kind==='stress'?'MPa':'ratio'},
   limit:r.limit===null?null:{value:value(r.limit),unit:r.kind==='stress'?'MPa':'ratio'},details:{}};
 };
}
/** Boundary adapter: numeric checks and source/display units remain separate. */
export class MasonryVerificationUnitsAdapter {
 verifyDensity(walls:readonly VerificationWall[],options:Omit<DensityRuleInput,'walls'>,context:ForceLengthUnits){
  const report=reportAdapter(context);
  return createMasonryVerificationEngine().verifyDensity(walls,options).map(row=>({...row,report:report(row.report)}));
 }
 verify(input:BuildingVerificationModel,context:ForceLengthUnits){
  const result=createMasonryVerificationEngine().verify(input),report=reportAdapter(context);
  return {...result,axial:result.axial.map(row=>({...row,report:report(row.report)})),axialByLevel:result.axialByLevel.map(row=>({...row,report:report(row.report)})),density:result.density.map(row=>({...row,report:report(row.report)}))};
 }
}
