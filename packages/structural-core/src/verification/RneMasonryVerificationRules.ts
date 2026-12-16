import type {CalculationProcedure,ProcedureValue} from './CalculationProcedure.js';
import {E070MinimumRequirementsMath} from '@app-alba/peru-rne/masonry-verification-math';
import {MasonryVerificationEngine,type AxialRule,type DensityRule,type AxialRuleInput,type DensityRuleInput} from './MasonryVerificationEngine.js';
/** Unitless report. A presentation adapter may attach unit labels after the calculation. */
export interface MasonryNumericReport {clause:string;title:string;status:'pass'|'fail'|'manual';message:string;demand:number|null;limit:number|null;kind:'stress'|'ratio'}
/** Normative formulas accept arbitrary consistent numbers; no engineering-units dependency. */
export class RneMasonryVerificationRules implements AxialRule<MasonryNumericReport>,DensityRule<MasonryNumericReport> {
 private readonly math=new E070MinimumRequirementsMath();
 evaluateAxial(i:AxialRuleInput){const stress=this.math.axialStress(i.deadLoad,i.liveLoad,i.length,i.thickness),allowable=i.fm===0?null:this.math.allowableAxialStress(i.fm,i.clearHeight,i.thickness);const status=allowable===null?'NOT_EVALUATED' as const:this.math.withinMaximum(stress,allowable)?'PASS' as const:'FAIL' as const;const report:MasonryNumericReport={clause:'19.1.b',title:'Esfuerzo axial máximo de servicio',status:status==='NOT_EVALUATED'?'manual':status==='PASS'?'pass':'fail',message:status==='NOT_EVALUATED'?'Define la resistencia de albañilería.':status==='PASS'?'Cumple.':'Excede el límite.',demand:stress,limit:allowable,kind:'stress'};const utilization=allowable!==null&&allowable>0?stress/allowable:null;
 const value=(symbol:string,value:number,dimension:ProcedureValue['dimension']):ProcedureValue=>({symbol,value,dimension});
 const procedure:CalculationProcedure={reference:'E.070:2006 19.1.b',steps:[
 {label:'Esfuerzo axial de servicio',expression:'({PD} + {PL}) / ({L} × {t})',inputs:[value('PD',i.deadLoad,'force'),value('PL',i.liveLoad,'force'),value('L',i.length,'length'),value('t',i.thickness,'length')],result:value('σm',stress,'stress')},
 ...(allowable===null?[]:[{label:'Esfuerzo admisible',expression:'min[0.2 × {fm} × (1 − ({h} / (35 × {t}))²), 0.15 × {fm}]',inputs:[value('fm',i.fm,'stress'),value('h',i.clearHeight,'length'),value('t',i.thickness,'length')],result:value('Fa',allowable,'stress')}]),
 ...(utilization===null?[]:[{label:'Utilización',expression:'{σm} / {Fa}',inputs:[value('σm',stress,'stress'),value('Fa',allowable!,'stress')],result:value('η',utilization,'number')}]),
 ]};
 return {stress,allowable,utilization,status,report,procedure};}
 evaluateDensity(i:DensityRuleInput){const provided=this.math.providedWallDensity(i.walls,i.floorArea),required=this.math.requiredWallDensity(i.zoneFactor,i.useFactor,i.soilFactor,i.stories);const report:MasonryNumericReport={clause:'19.2.b',title:'Densidad mínima de muros reforzados',status:i.areaConfirmed===false?'manual':this.math.meetsMinimum(provided,required)?'pass':'fail',message:i.areaConfirmed===false?'Confirma el área de planta típica Ap.':this.math.meetsMinimum(provided,required)?'Cumple.':'Densidad insuficiente.',demand:provided,limit:required,kind:'ratio'};const procedure:CalculationProcedure={reference:'E.070:2006 19.2.b',steps:[
 {label:'Densidad provista',expression:'Σ(L × t) / {Ap}',inputs:[{symbol:'Ap',value:i.floorArea,dimension:'area'}],result:{symbol:'ΣLt/Ap',value:provided,dimension:'number'}},
 {label:'Densidad requerida',expression:'{Z} × {U} × {S} × {N} / 56',inputs:[{symbol:'Z',value:i.zoneFactor,dimension:'number'},{symbol:'U',value:i.useFactor,dimension:'number'},{symbol:'S',value:i.soilFactor,dimension:'number'},{symbol:'N',value:i.stories,dimension:'number'}],result:{symbol:'Requerida',value:required,dimension:'number'}}
 ]};return {provided,required,report,procedure};}
}
export function createMasonryVerificationEngine(){const rules=new RneMasonryVerificationRules();return new MasonryVerificationEngine(rules,rules);}
