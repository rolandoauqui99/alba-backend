import {parapetChecks,sillChecks,stairBoxChecks,type ParapetCheck,type StairBoxCheck} from '../../project/complementary/roofChecks.js';
import type {Formatter} from '../format.js';
import type {ViewColumn} from '../data-table/ui/prepareTable.js';
import {PARAPET_SUPPORTS} from '../../project/parapets.js';
import {projectVerificationInput,type ProjectSettings} from '../../project/ProjectDocument.js';
import {messageTable,prepareTable,type PreparedTable} from '../data-table/ui/prepareTable.js';
import {directionColumn,measurement,numericColumn,statusColumn,textColumn} from './columns.js';
import type {ResultTable} from './types.js';

/** The rows of a check of the project as it is now, or why there are none. */
function live<T>(settings:ProjectSettings|undefined,rows:(settings:ProjectSettings)=>T[],table:(rows:T[])=>PreparedTable):PreparedTable{
  if(!settings)return messageTable('Sin datos');
  try{return table(rows(settings));}catch(cause){return messageTable(cause instanceof Error?cause.message:String(cause));}
}
const supportLabel=(id:string)=>PARAPET_SUPPORTS.find(item=>item.id===id)?.label??id;

/** A wall and its columnetas: it holds only when the masonry and each of them hold. */
const statusOf=(row:ParapetCheck)=>[row.result,...(row.columneta?[row.columneta.flexure,row.columneta.shearResult]:[])].some(item=>item.status==='fail')?'fail':row.result.status;

/** The columns of a non-bearing wall out of its plane (E.070 9.3.3), and of its columnetas where it has them (E.060). */
function nonBearingColumns(format:Formatter,first:ViewColumn<ParapetCheck>[]):ViewColumn<ParapetCheck>[]{
  return [...first,textColumn('support','Arriostre',row=>supportLabel(row.support),true),
    numericColumn('h',`h (${format.unit('length')})`,row=>row.height,format,'length'),
    numericColumn('t',`t (${format.unit('length')})`,row=>row.thickness,format,'length'),
    numericColumn('c1','C1',row=>row.factors.c1,format),
    numericColumn('w',`w (${format.unit('areaLoad')})`,row=>row.load,format,'areaLoad'),
    numericColumn('m','m',row=>row.coefficient,format),
    numericColumn('a',`a (${format.unit('length')})`,row=>row.span,format,'length'),
    numericColumn('ms',`Ms (${format.unit('plateMoment')})`,row=>row.moment,format,'plateMoment'),
    numericColumn('fm',`fm (${format.unit('stress')})`,row=>measurement(row.result.demand,'stress'),format,'stress'),
    numericColumn('ft',`ft (${format.unit('stress')})`,row=>measurement(row.result.limit,'stress'),format,'stress'),
    numericColumn('mu',`Mu (${format.unit('moment')})`,row=>row.columneta?.moment,format,'moment',{group:'Columneta'}),
    numericColumn('mn',`φMn (${format.unit('moment')})`,row=>row.columneta?.flexuralCapacity,format,'moment',{group:'Columneta'}),
    numericColumn('vu',`Vu (${format.unit('force')})`,row=>row.columneta?.shear,format,'force',{group:'Columneta'}),
    numericColumn('vc',`φVc (${format.unit('force')})`,row=>row.columneta?.shearCapacity,format,'force',{group:'Columneta'}),
    statusColumn(statusOf)];
}

/**
 * Step 9: the non-bearing walls out of their plane (the roof's parapets, the sills built apart) and their columnetas,
 * and the stair box under the roof's seismic force, read live from the project.
 */
export const complementaryTables:readonly ResultTable[]=[
  {id:'parapets',label:'Parapetos (fuera del plano)',available:()=>true,
    prepare:({settings,format,pick})=>live(settings,s=>parapetChecks(s,projectVerificationInput(s)),rows=>prepareTable<ParapetCheck>({rows,rowKey:row=>row.handle,empty:'Sin parapetos',
      ...pick<ParapetCheck>(row=>({kind:'object',handle:row.handle})),columns:nonBearingColumns(format,[textColumn('name','Parapeto',row=>row.name)])}))},
  {id:'sills',label:'Alféizares aislados (fuera del plano)',available:()=>true,
    prepare:({settings,format,pick})=>live(settings,s=>sillChecks(s,projectVerificationInput(s)),rows=>prepareTable<ParapetCheck>({rows,rowKey:row=>row.handle,empty:'Sin alféizares aislados con altura',
      ...pick<ParapetCheck>(row=>({kind:'object',handle:row.handle})),columns:nonBearingColumns(format,[textColumn('name','Alféizar',row=>row.name),textColumn('levels','Niveles',row=>(row.levels??[]).join(', '))])}))},
  {id:'stair-box',label:'Caja de escalera',available:jobs=>!!jobs.analysis,
    prepare:({settings,jobs,format})=>live(settings,s=>stairBoxChecks(s,projectVerificationInput(s),jobs.analysis!.data),rows=>prepareTable<StairBoxCheck>({rows,rowKey:row=>row.direction,empty:'Sin caja de escalera',columns:[
        directionColumn(row=>row.direction),textColumn('dir','Dirección',row=>row.direction.toUpperCase()),
        numericColumn('pe',`Pe (${format.unit('force')})`,row=>row.weight,format,'force'),
        numericColumn('f',`F (${format.unit('force')})`,row=>row.force,format,'force'),
        textColumn('n','Muros',row=>row.walls),
        numericColumn('vm',`ΣVm (${format.unit('force')})`,row=>row.capacity,format,'force'),
        statusColumn(row=>row.result.status),
      ]}))},
];
