import {E070LocalShearMath} from '@app-alba/peru-rne/masonry-shear-math';
import {severeAmplification} from '@app-alba/peru-rne/numeric/Confinement';
import {units} from '@app-alba/engineering-units';
import type {RuleResult} from '@app-alba/peru-rne';
import type {BuildingVerificationInput,BuildingVerificationResult} from './types.js';
import {adjustedElasticForces,type ElasticForceAdjustment} from './ElasticForceAdjustment.js';

export interface LocalShearAction {wallId:string;levelId:string;direction:'x'|'y';station:'bottom';shear:number;moment:number}
export interface LocalShearAnalysis {seismic:{level:'moderate'|'severe'};engines:readonly {engine:string;cases:readonly {direction?:'x'|'y';caseId:string;converged:boolean;wallActions:readonly LocalShearAction[]}[]}[]}
export interface LocalShearRow {id:string;wallId:string;levelId:string;direction:'x'|'y';engine:string;caseId:string;length:number;thickness:number;shearStrength:number;dead:number;live:number;liveFactor:number;gravity:number;shear:number;moment:number;alpha:number;capacity:number;allowable:number;utilization:number;result:RuleResult;
 /** E.070 26.4, only for the earthquake along the wall: Vm1/Ve1 of the first storey between 2 and 3, and the forces of the severe earthquake it gives. */
 amplification?:number;ultimateShear?:number;ultimateMoment?:number;
 /** First storey, or Vu at least Vm: the wall is designed as cracked. */
 cracked?:boolean}
export interface LocalShearResult {global?:import('./GlobalShearTypes.js').GlobalShearResult;calculationVersion:string;rows:readonly LocalShearRow[];summary:readonly LocalShearRow[];warnings:readonly string[]}
export interface LocalShearRequest {input:BuildingVerificationInput;metering:BuildingVerificationResult;verification:BuildingVerificationResult;analysis:LocalShearAnalysis;
 /** E.070: the walls of the first storey are taken as cracked; the engineer may instead leave them to Vu ≥ Vm. Unset: yes. */
 firstStoryCracked?:boolean;
 /** The engineer's treatment of the elastic forces, applied before anything is checked. Unset: as analysed. */
 elasticForces?:ElasticForceAdjustment}
/** Application adapter: joins current results by wall/story and adapts material stress once. No solver or CAD. */
export class LocalShearVerification {
 constructor(private readonly rule:Pick<E070LocalShearMath,'evaluate'>=new E070LocalShearMath()){}
 calculate({input,metering,verification,analysis,firstStoryCracked,elasticForces}:LocalShearRequest):LocalShearResult {
  if(analysis.seismic.level!=='moderate')throw new Error('El corte local requiere análisis de sismo moderado. Ejecuta ese caso; no se escalan resultados severos automáticamente.');
  if(!analysis.engines.length)throw new Error('No existen resultados sísmicos.');
  const factor=input.seismicLiveLoadFactor;
  if(!Number.isFinite(factor)||factor<0||factor>1)throw new Error('Participación gravitacional de carga viva inválida.');
  const strength=units.convert(metering.masonryProperties.masonryShearStrengthMpa,'MPa','kPa');
  const normalize=(s:string)=>s.trim().toUpperCase();
  const key=(wall:string,level:string)=>JSON.stringify([normalize(wall),level]);
  const walls=new Map((verification.axialByLevel??[]).map(w=>[key(w.tag,w.levelId!),w]));
  if(!walls.size)throw new Error('Falta el metrado gravitacional acumulado por muro y entrepiso. Ejecuta Verificación axial.');
  const levels=[...(input.levels??[])].sort((a,b)=>(a.elevation??0)-(b.elevation??0)),first=levels[0]?.id;
  const rows:LocalShearRow[]=[],warnings:string[]=[];
  // Concrete placas take their share of the seismic actions, but no E.070 masonry check (their design is E.060's).
  const placas=new Set((metering.placas??[]).map(normalize));
  if(placas.size)warnings.push(`Placas de concreto sin verificación E.070 de corte: ${[...placas].join(', ')}. El corte global suma solo la resistencia de los muros de albañilería.`);
  for(const engine of analysis.engines){
   if(!engine.cases.length)throw new Error(`Sin casos sísmicos: ${engine.engine}`);
   for(const loadCase of engine.cases){
    if(!loadCase.converged)throw new Error(`Análisis no convergente: ${engine.engine}/${loadCase.caseId}`);
    const seen=new Set<string>();
    for(const action of adjustedElasticForces(loadCase.wallActions,levels.map(level=>level.id),loadCase.direction,elasticForces)){
     if(placas.has(normalize(action.wallId)))continue;
     const id=key(action.wallId,action.levelId),wall=walls.get(id);
     if(!wall||action.direction!==wall.direction||action.station!=='bottom')throw new Error(`Solicitación sin geometría física compatible: ${action.wallId}/${action.levelId}`);
     if(seen.has(id))throw new Error(`Solicitación duplicada: ${action.wallId}/${action.levelId}`);seen.add(id);
     if(!Number.isFinite(wall.serviceDeadLoad)||wall.serviceDeadLoad<0||!Number.isFinite(wall.serviceLiveLoad)||wall.serviceLiveLoad<0)throw new Error('Metrado gravitacional inválido.');
     // Full physical story weights accumulated to the base section. Not diaphragm tributary masses.
     const gravity=wall.serviceDeadLoad+factor*wall.serviceLiveLoad;
     const value=this.rule.evaluate({material:input.masonryUnit.material,shearStrength:strength,length:wall.wallLength,thickness:wall.effectiveThickness,gravity,shear:action.shear,moment:action.moment});
     rows.push({id:JSON.stringify([engine.engine,loadCase.caseId,id]),wallId:wall.tag,levelId:action.levelId,direction:wall.direction,engine:engine.engine,caseId:loadCase.caseId,length:wall.wallLength,thickness:wall.effectiveThickness,shearStrength:strength,dead:wall.serviceDeadLoad,live:wall.serviceLiveLoad,liveFactor:factor,gravity,shear:Math.abs(action.shear),moment:Math.abs(action.moment),...value,
      result:{code:'RNE-E.070',edition:'2006',clause:'26.2–26.3',title:'Control local de fisuración',status:value.status,message:'',demand:{value:value.demand,unit:'kN'},limit:{value:value.allowable,unit:'kN'},details:{}}});
     if(action.moment===0)warnings.push(`${engine.engine}/${loadCase.caseId}: ${wall.tag}/${action.levelId}, momento nulo; se usa el límite de α correspondiente.`);
    }
    for(const id of walls.keys())if(!seen.has(id))throw new Error(`Cobertura incompleta de muros: ${engine.engine}/${loadCase.caseId}, ${id}`);
   }
  }
  // The severe earthquake, wall by wall and case by case, from the first storey of the same wall.
  const firsts=new Map(rows.filter(row=>row.levelId===first).map(row=>[JSON.stringify([row.engine,row.caseId,normalize(row.wallId)]),row]));
  const directions=new Map(analysis.engines.flatMap(engine=>engine.cases.map(c=>[JSON.stringify([engine.engine,c.caseId]),c.direction] as const)));
  const checked=rows.map((row):LocalShearRow=>{
   // A wall takes the severe earthquake of its own direction only: the other one barely loads it in its plane.
   if(directions.get(JSON.stringify([row.engine,row.caseId]))!==row.direction)return row;
   const base=firsts.get(JSON.stringify([row.engine,row.caseId,normalize(row.wallId)]));
   if(!base||!(base.shear>0))throw new Error(`Sin cortante elástico en el primer piso para amplificar: ${row.wallId}, ${row.engine}/${row.caseId}.`);
   const amplification=severeAmplification(base.capacity,base.shear),ultimateShear=row.shear*amplification;
   return {...row,amplification,ultimateShear,ultimateMoment:row.moment*amplification,cracked:(firstStoryCracked!==false&&row.levelId===first)||ultimateShear>=row.capacity};
  });
  const governing=new Map<string,LocalShearRow>();
  for(const row of checked){const id=JSON.stringify([row.engine,row.wallId,row.levelId]),previous=governing.get(id);if(!previous||row.utilization>previous.utilization)governing.set(id,row);}
  return {calculationVersion:'local-shear/3',rows:checked,summary:[...governing.values()],warnings:[...new Set(warnings)]};
 }
}
