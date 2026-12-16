import type {CalculationProcedure,ProcedureValue} from '@app-alba/structural-core/verification/CalculationProcedure';
import type {WeightContributionDetail} from '@app-alba/building-analysis';
import type {RuleResult} from '@app-alba/peru-rne';
import type {ProjectDocument} from '../project/ProjectDocument.js';
import type {Selection} from '../project/workspaceStore.js';
import {currentJobRecords} from '../project/jobs.js';
import {sameTag,selectedWallName} from './selectors.js';

export interface ResultDetail {
 title:string;
 /** Presentation choices do not change the stored calculation evidence. */
 procedureMode?:'results';
 verificationTitle?:string;
 resultSymbols?:readonly string[];
 weightLayout?:'components';
 layout?:'grouped';
 weightGroupTitle?:string;
 weightSummaryTotals?:boolean;
 weightLevels?:readonly string[];
 inputs:readonly ProcedureValue[];
 inputGroups?:readonly {title:string;symbols:readonly string[];afterWeights?:boolean}[];
 procedure?:CalculationProcedure;
 check?:RuleResult;
 walls?:readonly {tag:string;length:number;thickness:number}[];
 weights:readonly {title:string;total:number;contributions:readonly WeightContributionDetail[];showParticipation?:boolean}[];
}
/** Selects existing evidence. Never evaluates equations, accumulates weights or invokes a solver. */
export function selectedResultDetail(document:ProjectDocument,selection:Selection,kind:'default'|'seismic-weight'='default'):ResultDetail|undefined {
 const jobs=currentJobRecords(document);
 const result=(kind==='seismic-weight'?(jobs.metering??jobs.verification):(jobs.verification??jobs.metering))?.data;
 if(kind==='seismic-weight'){
  const name=selectedWallName(document.settings,selection);
  if(!result||!name)return undefined;
  const contributions=result.levels.flatMap(level=>level.seismicContributions??[]).filter(item=>sameTag(item.owner,name));
  if(!contributions.length)return undefined;
  const permanent=contributions.filter(item=>!item.live),live=contributions.filter(item=>item.live);
  const deadWeight=permanent.reduce((sum,item)=>sum+item.weight,0),liveWeight=live.reduce((sum,item)=>sum+item.weight,0);
  return {title:`Peso sísmico - ${contributions[0]!.owner}`,inputs:[
   {symbol:'Peso permanente',value:deadWeight,dimension:'force'},
   {symbol:'Carga viva participante',value:liveWeight,dimension:'force'},
   {symbol:'Total',value:deadWeight+liveWeight,dimension:'force'},
  ],inputGroups:[{title:'Peso sísmico',symbols:['Peso permanente','Carga viva participante','Total'],afterWeights:true}],
   weightLayout:'components',weightGroupTitle:'Metrados',weightSummaryTotals:false,weightLevels:result.levels.map(level=>level.id),
   weights:[{title:'Cargas permanentes',total:deadWeight,contributions:permanent},{title:'Carga viva participante',total:liveWeight,contributions:live,showParticipation:true}]};
 }
 if(selection?.kind==='density'){
  const row=currentJobRecords(document).structuring?.data.density.find(row=>row.direction===selection.direction);
  if(!row?.procedure)return undefined;
  return {title:`Densidad en ${row.direction.toUpperCase()}`,inputs:[{symbol:'ΣLt',value:row.providedWallArea,dimension:'area'},{symbol:'Ap',value:row.floorArea,dimension:'area'},{symbol:'Muros',value:row.wallCount,dimension:'number'}],procedure:row.procedure,check:row.result,...(row.contributions?{walls:row.contributions}:{}),weights:[]};
 }
 if(!result)return undefined;
 // A level's weights are exported with the metering results, not shown here.
 if(selection?.kind==='level')return undefined;
 const name=selectedWallName(document.settings,selection);
 const row=result.axial.find(row=>name&&sameTag(row.tag,name));
 if(!row?.procedure)return undefined;
 const contributions=result.levels.flatMap(level=>level.serviceContributions??[]).filter(item=>sameTag(item.owner,row.tag));
 return {title:`Verificación axial - ${row.tag}`,procedureMode:'results',verificationTitle:'Verificación',resultSymbols:['σm','Fa'],weightLayout:'components',layout:'grouped',weightGroupTitle:'Metrados',weightSummaryTotals:false,weightLevels:[...new Set([...result.levels.map(level=>level.id),...result.levels.flatMap(level=>(level.serviceContributions??[]).map(item=>item.levelId))])],procedure:row.procedure,check:row.result,
  inputs:[{symbol:'L',value:row.wallLength,dimension:'length'},{symbol:'t',value:row.effectiveThickness,dimension:'length'},...(row.clearHeight===undefined?[]:[{symbol:'h',value:row.clearHeight,dimension:'length' as const}]),{symbol:'Área interna acumulada',value:row.accumulatedTributaryArea,dimension:'area'},...(row.accumulatedExternalPlanArea===undefined?[]:[{symbol:'Área externa acumulada',value:row.accumulatedExternalPlanArea,dimension:'area' as const}]),{symbol:'PD',value:row.serviceDeadLoad,dimension:'force'},{symbol:'PL',value:row.serviceLiveLoad,dimension:'force'},{symbol:'Total',value:row.serviceDeadLoad+row.serviceLiveLoad,dimension:'force'}],
  inputGroups:[{title:'Geometría',symbols:['L','t','h']},{title:'Áreas',symbols:['Área interna acumulada','Área externa acumulada']},{title:'Peso de servicio',symbols:['PD','PL','Total'],afterWeights:true}],
  weights:[{title:'Cargas permanentes acumuladas',total:row.serviceDeadLoad,contributions:contributions.filter(item=>!item.live)},{title:'Cargas vivas acumuladas',total:row.serviceLiveLoad,contributions:contributions.filter(item=>item.live)}]};
}
