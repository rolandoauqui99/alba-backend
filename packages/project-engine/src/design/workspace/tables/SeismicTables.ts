import type {AnalysisLevelSummary} from '../../../shared/contracts.js';
import { seismicCombinationsOf } from '../../project/seismicCombinations.js';
import type {StoryDisplacementRow} from '@app-alba/structural-core';
import {type ResultTable,type TableContext} from './types.js';
type TableJobs=TableContext['jobs'];
import {prepareTable} from '../data-table/ui/prepareTable.js';
import {textColumn,numericColumn} from './columns.js';
import type {ModalDirectionResult,ModalPeriodRow} from '@app-alba/structural-core/domain/ModalSpectral';
import {activeCase,activeEngine} from '../selectors.js';
import {prepareWallForces} from './WallForcesTable.js';
const hasModal=(jobs:TableJobs)=>!!jobs.analysis?.data.engines.some(item=>item.modal);
const modalOf=(jobs:TableJobs,engine:string|undefined)=>{const result=jobs.analysis!.data;return activeEngine(result,engine)?.modal??result.engines.find(item=>item.modal)!.modal!;};
export const seismicTables: readonly ResultTable[] = [
  {id:'forces',label:'Fuerzas sísmicas',available:jobs=>!!jobs.analysis,
    prepare:({jobs,format,engine})=>{
      // With the modal analysis its forces are the ones used; the static distribution stays to compare, out of sight unless asked for.
      const modal=hasModal(jobs)?modalOf(jobs,engine):undefined,force=`(${format.unit('force')})`;
      const staticGroup=modal?{group:'Estático',visibility:'optional' as const}:{};
      const dynamic=(modal?.directions??[]).flatMap(direction=>{const story=(level:string)=>direction.stories.find(item=>item.levelId===level);return [
        numericColumn<AnalysisLevelSummary>(`f|${direction.caseId}`,`F ${force}`,row=>story(row.id)?.forceKN,format,'force',{group:direction.caseId}),
        numericColumn<AnalysisLevelSummary>(`v|${direction.caseId}`,`V ${force}`,row=>story(row.id)?.storyShearKN,format,'force',{group:direction.caseId})];});
      return prepareTable<AnalysisLevelSummary>({rows:jobs.analysis!.data.levels,rowKey:row=>row.id,columns:[
        textColumn('level','Nivel',row=>row.id,true),numericColumn('h',`h (${format.unit('length')})`,row=>row.elevation,format,'length'),
        numericColumn('p',`P ${force}`,row=>row.seismicWeightKN,format,'force'),
        ...dynamic,
        numericColumn('f',`F ${force}`,row=>row.forceKN,format,'force',staticGroup),numericColumn('v',`V ${force}`,row=>row.storyShearKN,format,'force',staticGroup),
      ]});
    }},
  {id:'modal-periods',label:'Modos de vibración',available:hasModal,
    prepare:({jobs,format,engine})=>prepareTable<ModalPeriodRow>({rows:modalOf(jobs,engine).modes,rowKey:row=>String(row.mode),columns:[
      numericColumn('mode','Modo',row=>row.mode,{...format,number:value=>String(value)}),numericColumn('t','T (s)',row=>row.period,format),numericColumn('f','f (Hz)',row=>row.frequency,format),
      numericColumn('mx','Masa X',row=>row.massRatioX,format,undefined,{percent:true}),numericColumn('my','Masa Y',row=>row.massRatioY,format,undefined,{percent:true}),numericColumn('mz','Masa Rz',row=>row.massRatioRz,format,undefined,{percent:true}),
    ]})},
  {id:'modal-base-shear',label:'Cortante basal dinámico',available:hasModal,
    prepare:({jobs,format,engine})=>prepareTable<ModalDirectionResult>({rows:modalOf(jobs,engine).directions,rowKey:row=>row.caseId,columns:[
      textColumn('case','Caso',row=>row.caseId),numericColumn('mass','Masa',row=>row.effectiveMassRatio,format,undefined,{percent:true}),
      numericColumn('vd',`V dinámico (${format.unit('force')})`,row=>row.dynamicBaseShearKN,format,'force'),numericColumn('ve',`V estático (${format.unit('force')})`,row=>row.staticBaseShearKN,format,'force'),
      numericColumn('vm',`V mínimo (${format.unit('force')})`,row=>row.requiredBaseShearKN,format,'force'),numericColumn('scale','Factor',row=>row.scaleFactor,format),
      numericColumn('vf',`V diseño (${format.unit('force')})`,row=>row.dynamicBaseShearKN*row.scaleFactor,format,'force'),
    ]})},
  {id:'wall-forces',label:'Fuerzas elásticas',available:jobs=>!!jobs.analysis,prepare:context=>prepareWallForces({...context,result:context.jobs.analysis!.data})},
  {id:'stories',label:'Desplazamientos y derivas',available:jobs=>!!jobs.analysis?.data.engines.some(engine=>engine.cases.some(loadCase=>loadCase.stories?.length)),
    prepare:({jobs,format,engine,caseId,settings})=>{
      const loadCase=activeCase(activeEngine(jobs.analysis!.data,engine,settings && seismicCombinationsOf(settings)),caseId);
      const motion=(group:string,key:string,read:(row:StoryDisplacementRow)=>StoryDisplacementRow['master'])=>[
        numericColumn<StoryDisplacementRow>(key+'ux',`Ux (${format.unit('length')})`,row=>read(row).ux,format,'length',{group}),numericColumn<StoryDisplacementRow>(key+'uy',`Uy (${format.unit('length')})`,row=>read(row).uy,format,'length',{group}),
        numericColumn<StoryDisplacementRow>(key+'dx','Δx/h',row=>read(row).driftX,format,undefined,{drift:true,group}),numericColumn<StoryDisplacementRow>(key+'dy','Δy/h',row=>read(row).driftY,format,undefined,{drift:true,group}),
      ];
      return prepareTable<StoryDisplacementRow>({rows:loadCase?.converged?[...(loadCase.stories??[])].reverse():[],rowKey:row=>row.levelId,empty:'Sin desplazamientos para el caso seleccionado; ejecuta de nuevo el análisis sísmico',columns:[
        textColumn('level','Nivel',row=>row.levelId,true),numericColumn('h',`h entrepiso (${format.unit('length')})`,row=>row.storyHeight,format,'length'),
        ...motion('Nodo maestro','m',row=>row.master),...motion('Máximo del nivel','x',row=>row.maximum),
      ]});
    }},
];
