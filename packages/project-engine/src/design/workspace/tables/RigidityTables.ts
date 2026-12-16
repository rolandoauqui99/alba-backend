import type {CenterOfRigidityResult} from '@app-alba/structural-core/seismic/CenterOfRigidityService';
import type {ResultTable} from './types.js';
import {prepareTable} from '../data-table/ui/prepareTable.js';
import {textColumn,numericColumn} from './columns.js';
type Level=CenterOfRigidityResult['levels'][number];
/** Presentation of the prepared model only: no analysis calls or stiffness calculations. */
export const rigidityTables:readonly ResultTable[]=[
 {id:'rigidity-centers',label:'Centros de masa y rigidez',available:jobs=>!!jobs.model?.data.rigidity,
 prepare:({jobs,format})=>prepareTable<Level>({rows:jobs.model!.data.rigidity!.levels,rowKey:row=>row.levelId,columns:[
 textColumn('level','Nivel',row=>row.levelId,true),
 numericColumn('xcm',`xCM (${format.unit('length')})`,row=>jobs.model!.data.levels.find(l=>l.id===row.levelId)?.centerOfMass?.x,format,'length'),
 numericColumn('ycm',`yCM (${format.unit('length')})`,row=>jobs.model!.data.levels.find(l=>l.id===row.levelId)?.centerOfMass?.y,format,'length'),
 numericColumn('xcr',`xCR (${format.unit('length')})`,row=>row.centerOfRigidity.x,format,'length',{heading:`xCR (${format.unit('length')})`}),
 numericColumn('ycr',`yCR (${format.unit('length')})`,row=>row.centerOfRigidity.y,format,'length',{heading:`yCR (${format.unit('length')})`}),
 numericColumn('ex',`ex (${format.unit('length')})`,row=>jobs.model!.data.levels.find(l=>l.id===row.levelId)?.centerOfMass?row.deltaX:undefined,format,'length'),
 numericColumn('ey',`ey (${format.unit('length')})`,row=>jobs.model!.data.levels.find(l=>l.id===row.levelId)?.centerOfMass?row.deltaY:undefined,format,'length'),
 ]})},

];
