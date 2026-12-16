import type {BuildingStructuringResult,BuildingVerificationResult} from '../../../shared/contracts.js';
import {wallKey,type ResultTable} from './types.js';
import {prepareTable} from '../data-table/ui/prepareTable.js';
import {textColumn,wallColumn,numericColumn,statusColumn,directionColumn,measurement} from './columns.js';
import {firstLevelThickness} from '../selectors.js';
export const structuringTables: readonly ResultTable[] = [
  {id:'density',label:'Densidad de muros',available:jobs=>!!jobs.structuring,
    prepare:({jobs,format,pick})=>prepareTable<BuildingStructuringResult['density'][number]>({rows:jobs.structuring!.data.density,rowKey:row=>row.direction,
      ...pick<BuildingStructuringResult['density'][number]>(row=>({kind:'density',direction:row.direction})),columns:[
        textColumn('dir','Dir.',row=>row.direction.toUpperCase(),true),
        numericColumn('provided','ΣL·t/Ap',row=>row.result.demand?.value,format,undefined,{percent:true}),
        numericColumn('required','Requerida',row=>row.result.limit?.value,format,undefined,{percent:true}),statusColumn(row=>row.result.status),
      ]})},
  {id:'thickness',label:'Espesor mínimo, primer nivel',available:jobs=>!!jobs.structuring,
    prepare:({jobs,format,pick})=>prepareTable<BuildingStructuringResult['thickness'][number]>({rows:firstLevelThickness(jobs.structuring!.data),order:['tag','level'],rowKey:row=>wallKey(row.tag,row.levelId),
      ...pick<BuildingStructuringResult['thickness'][number]>(row=>({kind:'wall',id:row.tag,levelId:row.levelId})),columns:[
        textColumn('level','Nivel',row=>row.levelId,true),wallColumn('tag',row=>row.tag),directionColumn(row=>row.direction),
        numericColumn('t',`t (${format.unit('length')})`,row=>row.thickness,format,'length'),
        numericColumn('h',`h (${format.unit('length')})`,row=>row.clearHeight,format,'length'),
        numericColumn('min',`t mín (${format.unit('length')})`,row=>measurement(row.result.limit,'length'),format,'length'),statusColumn(row=>row.result.status),
      ]})},
];
export const loadTables: readonly ResultTable[] = [
  {id:'weights',label:'Peso por nivel',available:jobs=>!!(jobs.metering??jobs.verification),
    prepare:({jobs,format,pick})=>prepareTable<BuildingVerificationResult['levels'][number]>({rows:(jobs.metering??jobs.verification)!.data.levels,rowKey:row=>row.id,
      ...pick<BuildingVerificationResult['levels'][number]>(row=>({kind:'level',id:row.id})),columns:[
        textColumn('level','Nivel',row=>row.id,true),
        numericColumn('seismic',`P sísmico (${format.unit('force')})`,row=>row.seismicWeight,format,'force'),
        numericColumn('service',`P servicio (${format.unit('force')})`,row=>row.totalServiceWeight,format,'force'),
      ]})},
  {id:'axial',label:'Esfuerzo axial (primer nivel)',available:jobs=>!!jobs.verification,
    prepare:({jobs,format,pick})=>prepareTable<BuildingVerificationResult['axial'][number]>({rows:jobs.verification!.data.axial,order:['tag','level'],rowKey:row=>wallKey(row.tag,row.levelId),
      ...pick<BuildingVerificationResult['axial'][number]>(row=>({kind:'wall',id:row.tag,...(row.levelId?{levelId:row.levelId}:{})})),columns:[
        textColumn('level','Nivel',row=>row.levelId,true),wallColumn('tag',row=>row.tag),directionColumn(row=>row.direction),
        numericColumn('sigma',`σm (${format.unit('stress')})`,row=>measurement(row.result.demand,'stress'),format,'stress'),
        numericColumn('fa',`Fa (${format.unit('stress')})`,row=>measurement(row.result.limit,'stress'),format,'stress'),
        numericColumn('pd',`PD (${format.unit('force')})`,row=>row.serviceDeadLoad,format,'force',{visibility:'optional'}),
        numericColumn('pl',`PL (${format.unit('force')})`,row=>row.serviceLiveLoad,format,'force',{visibility:'optional'}),
        statusColumn(row=>row.result.status),
      ]})},
];
