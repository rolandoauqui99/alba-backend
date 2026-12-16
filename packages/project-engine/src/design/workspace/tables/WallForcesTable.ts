import type {StructuralAnalysisResult} from '../../../shared/contracts.js';
import { seismicCombinationsOf } from '../../project/seismicCombinations.js';
import type {TableContext} from './types.js';
import {wallKey} from './types.js';
import {prepareTable,messageTable,type PreparedTable} from '../data-table/ui/prepareTable.js';
import {wallColumn,numericColumn,directionColumn} from './columns.js';
import {activeEngine,activeCase,ENGINE_LABELS,wallShear,wallMoment} from '../selectors.js';

export function prepareWallForces({result,format,pick,engine,caseId,settings}:TableContext & {result:StructuralAnalysisResult}):PreparedTable {
  const summary=activeEngine(result,engine,settings && seismicCombinationsOf(settings)),loadCase=activeCase(summary,caseId);
  if(!summary||!loadCase)return messageTable('Sin resultados');
  const label=`${ENGINE_LABELS[summary.engine]??summary.engine}, ${loadCase.caseId}`;
  if(!loadCase.converged)return messageTable(`${label}: análisis sin convergencia. Error de equilibrio ${String(loadCase.equilibriumError)}; fuerzas ocultas.`);
  const elevations=new Map(result.levels.map(level=>[level.id,level.elevation]));
  const levels=[...new Set(loadCase.wallActions.map(action=>action.levelId))].sort((a,b)=>(elevations.get(a)??Infinity)-(elevations.get(b)??Infinity));
  const walls=[...new Set(loadCase.wallActions.map(action=>action.wallId))];
  const actions=new Map(loadCase.wallActions.map(action=>[wallKey(action.wallId,action.levelId),action]));
  const directions=new Map(loadCase.wallActions.map(action=>[action.wallId,action.direction]));
  return prepareTable({rows:walls,order:['wall'],rowKey:wall=>wall,...pick<string>(wall=>({kind:'wall',id:wall})),columns:[
    wallColumn('wall',(wall:string)=>wall),directionColumn((wall:string)=>directions.get(wall)),
    ...levels.flatMap(level=>[
      numericColumn(`v|${level}`,`Ve (${format.unit('force')})`,(wall:string)=>{const a=actions.get(wallKey(wall,level));return a&&wallShear(a);},format,'force',{group:level,family:'Ve'}),
      numericColumn(`m|${level}`,`Me (${format.unit('moment')})`,(wall:string)=>{const a=actions.get(wallKey(wall,level));return a&&wallMoment(a);},format,'moment',{group:level,family:'Me'}),
    ]),
  ]});
}
