import type {LocalShearRow,GlobalShearRow} from '../../../shared/contracts.js';
import type {ResultTable,TableContext} from './types.js';
import {prepareTable} from '../data-table/ui/prepareTable.js';
import {textColumn,wallColumn,numericColumn,statusColumn,directionColumn} from './columns.js';
import {activeEngine} from '../selectors.js';
import {seismicCombinationsOf} from '../../project/seismicCombinations.js';
type ShearScope = Pick<TableContext,'jobs'|'engine'|'caseId'|'levelId'|'settings'>;
/** The rows of the case in view; under the demand of a direction, those of its walls or storeys, the ones it checks. */
function scopedRows<T extends {engine:string;caseId:string;levelId:string;direction:'x'|'y'}>(rows:readonly T[],scope:ShearScope):readonly T[]{
 const own=activeEngine(scope.jobs.analysis?.data,scope.engine,scope.settings&&seismicCombinationsOf(scope.settings))?.cases.find(item=>item.caseId===scope.caseId);
 const direction=own?.role==='design'?own.direction:undefined;
 return rows.filter(row=>(!scope.engine||row.engine===scope.engine)&&(!scope.caseId||row.caseId===scope.caseId)&&(!scope.levelId||row.levelId===scope.levelId)&&(!direction||row.direction===direction));
}
/** The level and case of a row, out of sight while the toolbar scopes the table to them: to show it whole. */
const scopeColumns=<T extends {levelId:string;caseId:string}>()=>[{...textColumn<T>('level','Nivel',row=>row.levelId,true),visibility:'optional' as const},{...textColumn<T>('case','Caso',row=>row.caseId,true),visibility:'optional' as const}];
/** A row stands for its wall on its level. */
const shearWall=(row:LocalShearRow)=>({kind:'wall' as const,id:row.wallId,levelId:row.levelId});
/** Shared summary/detail definitions; filtering and sorting remain owned by the table module. Rows pick their wall, or `onPick` takes them. */
export function localShearTable(rows:readonly LocalShearRow[],{format,pick}:Pick<TableContext,'format'> & Partial<Pick<TableContext,'pick'>>,onPick?:(row:LocalShearRow)=>void,scoped=false){
 return prepareTable<LocalShearRow>({rows,rowKey:row=>row.id,...(onPick?{onSelect:onPick}:pick?pick(shearWall):{}),columns:[
  ...(!scoped?[textColumn<LocalShearRow>('level','Nivel',row=>row.levelId,true)]:[]),wallColumn('wall',row=>row.wallId),directionColumn(row=>row.direction),
  ...(!scoped?[textColumn<LocalShearRow>('engine','Motor',row=>row.engine,true),textColumn<LocalShearRow>('case','Caso',row=>row.caseId,true)]:[]),
  numericColumn('ve',`Ve (${format.unit('force')})`,row=>row.shear,format,'force'),
  numericColumn('me',`Me (${format.unit('moment')})`,row=>row.moment,format,'moment',{visibility:'optional'}),
  numericColumn('pg',`Pg (${format.unit('force')})`,row=>row.gravity,format,'force',{visibility:'optional'}),
  numericColumn('alpha','α',row=>row.alpha,format,undefined,{visibility:'optional'}),
  numericColumn('vm',`Vm (${format.unit('force')})`,row=>row.capacity,format,'force'),
  numericColumn('limit',`0.55 Vm (${format.unit('force')})`,row=>row.allowable,format,'force'),statusColumn(row=>row.result.status),
 ]});
}
/** E.070 26.4: the severe earthquake of each wall in its own direction, and whether it cracks. */
function crackingTable(rows:readonly LocalShearRow[],{format,pick}:Pick<TableContext,'format'|'pick'>){
 return prepareTable<LocalShearRow>({rows,rowKey:row=>row.id,...pick(shearWall),columns:[
  ...scopeColumns<LocalShearRow>(),wallColumn('wall',row=>row.wallId),directionColumn(row=>row.direction),
  numericColumn('ve',`Ve (${format.unit('force')})`,row=>row.shear,format,'force'),
  numericColumn('me',`Me (${format.unit('moment')})`,row=>row.moment,format,'moment'),
  numericColumn('vm',`Vm (${format.unit('force')})`,row=>row.capacity,format,'force'),
  numericColumn('amplification','Vm1/Ve1',row=>row.amplification,format),
  numericColumn('vu',`Vu (${format.unit('force')})`,row=>row.ultimateShear,format,'force'),
  numericColumn('mu',`Mu (${format.unit('moment')})`,row=>row.ultimateMoment,format,'moment'),
  textColumn<LocalShearRow>('cracked','Agrietado',row=>row.cracked?'Sí':'No',true),
 ]});
}
export const localShearTables:readonly ResultTable[]=[
 {id:'local-shear',label:'Verificación local',available:jobs=>!!jobs['local-shear'],prepare:context=>{const rows=context.jobs['local-shear']!.data.rows;return localShearTable(scopedRows(rows,context),context,undefined,true);}},
 {id:'global-shear',label:'Verificación global',available:jobs=>!!jobs['local-shear']?.data.global,prepare:({jobs,format,pick,...scope})=>prepareTable<GlobalShearRow>({rows:scopedRows(jobs['local-shear']!.data.global!.rows,{jobs,...scope}),rowKey:row=>row.id,...pick<GlobalShearRow>(row=>({kind:'level',id:row.levelId})),columns:[
 ...scopeColumns<GlobalShearRow>(),textColumn('direction','Dirección',row=>row.direction.toUpperCase(),true),
 numericColumn('capacity',`ΣVm (${format.unit('force')})`,row=>row.capacity,format,'force'),
 numericColumn('severe',`VEi severo (${format.unit('force')})`,row=>row.demand,format,'force'),
 statusColumn(row=>row.result.status),textColumn('elastic','ΣVm ≥ 3VEi',row=>row.elastic?'Sí':'No',true),
 numericColumn('walls','Muros',row=>row.wallCount,format,undefined,{visibility:'optional'}),
 ]})},
 {id:'cracking',label:'Agrietamiento',available:jobs=>!!jobs['local-shear']?.data.rows.some(row=>row.amplification!==undefined),prepare:context=>crackingTable(scopedRows(context.jobs['local-shear']!.data.rows.filter(row=>row.amplification!==undefined),context),context)},
];
