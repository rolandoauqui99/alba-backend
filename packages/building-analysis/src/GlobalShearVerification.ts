import {E070GlobalShearMath} from '@app-alba/peru-rne/masonry-shear-math';
import type {LocalShearResult} from './LocalShearVerification.js';
import type {GlobalShearRow,GlobalShearResult} from './GlobalShearTypes.js';
export interface GlobalShearInput {local:LocalShearResult;levels:readonly {id:string;storyShearKN:number;designStoryShearKN?:{x:number;y:number}}[];cases:readonly {engine:string;caseId:string;direction?:'x'|'y'}[]}
/** Same-case sums of participating masonry wall capacities; never sums individual governing envelopes. */
export class GlobalShearVerification {
 constructor(private readonly rule:Pick<E070GlobalShearMath,'evaluate'|'severeFromModerate'>=new E070GlobalShearMath()){}
 calculate({local,levels,cases}:GlobalShearInput):GlobalShearResult {
  if(!levels.length||new Set(levels.map(l=>l.id)).size!==levels.length||!cases.length)throw new Error('Faltan entrepisos o casos para el corte global.');
  const rows:GlobalShearRow[]=[],seenCases=new Set<string>();
  for(const c of cases){
   if(c.direction!=='x'&&c.direction!=='y')throw new Error(`Caso sin dirección principal declarada: ${c.engine}/${c.caseId}. Ejecuta nuevamente Análisis sísmico.`);
   const caseKey=JSON.stringify([c.engine,c.caseId]);if(seenCases.has(caseKey))throw new Error('Caso global duplicado.');seenCases.add(caseKey);
   for(const level of levels){
    const walls=local.rows.filter(w=>w.engine===c.engine&&w.caseId===c.caseId&&w.levelId===level.id&&w.direction===c.direction);
    if(!walls.length||new Set(walls.map(w=>w.wallId)).size!==walls.length)throw new Error(`Muros resistentes ausentes o duplicados: ${c.caseId}/${level.id}/${c.direction}`);
    // A modal case has its own shear in each direction; the static one is the same in both.
    const storyShear=level.designStoryShearKN?.[c.direction]??level.storyShearKN;
    const value=this.rule.evaluate(walls.reduce((sum,w)=>sum+w.capacity,0),this.rule.severeFromModerate(storyShear));
    rows.push({id:JSON.stringify([c.engine,c.caseId,level.id,c.direction]),engine:c.engine,caseId:c.caseId,levelId:level.id,direction:c.direction,wallCount:walls.length,moderateShear:storyShear,...value,walls:walls.map(({wallId,capacity,alpha,gravity})=>({wallId,capacity,alpha,gravity})),
     result:{code:'RNE-E.070',edition:'2006',clause:'26.4',title:'Resistencia global al corte',status:value.status,message:'',demand:{value:value.demand,unit:'kN'},limit:{value:value.capacity,unit:'kN'},details:{}}});
   }
  }
  const summary=new Map<string,GlobalShearRow>();
  for(const row of rows){const key=JSON.stringify([row.engine,row.levelId,row.direction]),previous=summary.get(key);if(!previous||row.utilization>previous.utilization)summary.set(key,row);}
  for(const engine of new Set(cases.map(c=>c.engine)))for(const level of levels)for(const direction of ['x','y'])if(!summary.has(JSON.stringify([engine,level.id,direction])))throw new Error(`Falta verificación global ${engine}/${level.id}/${direction.toUpperCase()}.`);
  return {rows,summary:[...summary.values()]};
 }
}
