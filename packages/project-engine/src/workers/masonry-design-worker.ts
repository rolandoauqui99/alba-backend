import {parseDesignConfiguration} from '@rolandoauqui99/masonry-design';
import type {DesignConfiguration} from '@rolandoauqui99/masonry-design';
import {parentPort,workerData} from 'node:worker_threads';
import {createMasonryDesignInUnits} from '@app-alba/masonry-design-integration';
import type {MasonryDesignRequest,MasonryDesignResponse} from '../shared/masonry-contracts.js';
/** One request, or a batch run one after the other in this same isolated process. */
const work=workerData as MasonryDesignRequest|{batch:readonly MasonryDesignRequest[]};
const controller=new AbortController();parentPort?.on('message',()=>controller.abort());
type Service=ReturnType<typeof createMasonryDesignInUnits>;
async function design(request:MasonryDesignRequest):Promise<MasonryDesignResponse>{try {
 parseDesignConfiguration(request.configuration);
 if(!['requirements','verify','automatic','cage'].includes(request.mode))throw new Error('Unknown design mode');
 const service=createMasonryDesignInUnits(request.units);
 if(request.mode==='requirements')return {ok:true,data:{mode:'requirements',requirements:service.calculateRequirements(request.configuration,request.section),units:{...request.units}}};
 if(request.mode==='cage')return {ok:true,data:{mode:'cage',cage:request.cage,section:request.section,...service.cage(request.configuration,request.section,request.cage),units:{...request.units}}};
 if(request.mode==='verify')return {ok:true,data:{mode:'verify',report:service.verify(request.configuration,request.section,request.layout),section:request.section,layout:request.layout,units:{...request.units}}};
 const result=await service.design(request.configuration,{signal:controller.signal,onProgress:progress=>parentPort?.postMessage({progress})});
 return {ok:true,data:{mode:'automatic',result:explained(service,request.configuration,result),units:{...request.units}}};
}catch(error){return {ok:false,message:error instanceof Error?error.message:String(error)};}}
/** What the checks that turned candidates down mean on site, by the start of their id. */
const REASONS:readonly (readonly [string,string])[]=[
 ['geometry.hookTails','no caben las colas de 135° de los ganchos del estribo'],['bars.clear','no queda la separación libre mínima entre barras'],
 ['anchorage.','las barras no alcanzan su longitud de anclaje'],['geometry.core','el núcleo confinado es demasiado pequeño'],
 ['geometry.bends','las barras no libran las esquinas del estribo'],['geometry.cover','no se logra el recubrimiento'],['cover.minimum','el recubrimiento es menor que el que pide la norma'],['geometry.spacing','no se logra la separación de estribos'],
 ['scope.deep','es viga de gran peralte (luz ≤ 4 peraltes, E.060 10.7), fuera del alcance del procedimiento'],['lintel.flexure','no cumple flexión'],
 ['lintel.minimum','no llega al acero mínimo en tracción (E.060 10.5.2)'],['lintel.cracking','no llega a la resistencia del momento de agrietamiento (E.060 10.5.1)'],
 ['ties.diameter','el estribo es menor que el diámetro mínimo (E.060 7.10.5.1)'],
];
/**
 * DEPURACIÓN, provisional: las verificaciones que más armados rechazaron, por su id sin barra, caso ni estación, con cuántos;
 * para ver la causa real mientras se revisan los «sin solución». Se quita cuando las razones estén todas traducidas.
 */
function rejectedIds(rejected:Readonly<Record<string,number>>|undefined):string{
 const counts=new Map<string,number>();
 for(const [id,count] of Object.entries(rejected??{})){const key=id.split('.').filter(part=>!/^\d+$/.test(part)).slice(0,2).join('.');counts.set(key,(counts.get(key)??0)+count);}
 return [...counts].sort((a,b)=>b[1]-a[1]).slice(0,4).map(([id,count])=>`${id} ×${count}`).join(', ');
}
/** The reasons most candidates failed, in words, the most frequent first; one reason each. */
function reasonsOf(rejected:Readonly<Record<string,number>>|undefined):string[]{
 const counts=new Map<string,number>();
 for(const [id,count] of Object.entries(rejected??{})){const reason=REASONS.find(([start])=>id.startsWith(start))?.[1];if(reason)counts.set(reason,(counts.get(reason)??0)+count);}
 return [...counts].sort((a,b)=>b[1]-a[1]).slice(0,2).map(([reason])=>reason);
}
/**
 * Without a solution, say why: the least area of concrete if even the largest section searched lacks it; else what
 * kept every cage from being built in it, which is seldom the amount of steel.
 */
function explained<T extends {alternatives:readonly unknown[];diagnostics:readonly string[];rejectedChecks?:Readonly<Record<string,number>>}>(service:Service,configuration:DesignConfiguration,result:T):T{
 const search=configuration.constraints.sections;
 if(result.alternatives.length||search.mode==='grid')return result;
 const largest=(search.mode==='fixed'?[search.section]:[...search.sections]).sort((a,b)=>b.width*b.depth-a.width*a.depth)[0];
 if(!largest)return result;
 try{
  const need=service.calculateRequirements(configuration,{...largest,id:`${largest.width}x${largest.depth}`}),area=largest.width*largest.depth;
  const reasons=reasonsOf(result.rejectedChecks);
  const short=need.minimumConcreteArea>area?`ni ${largest.width}×${largest.depth} alcanza el área mínima de ${Math.ceil(need.minimumConcreteArea)} mm²`
   :reasons.length?`con ${largest.width}×${largest.depth} ${reasons.join(' y ')}`:need.requiredTotalSteel===null?'sin acero que cumpla':`con ${largest.width}×${largest.depth} requiere As ≥ ${Math.ceil(need.requiredTotalSteel)} mm², más de lo que admiten los criterios`;
  const ids=rejectedIds(result.rejectedChecks);
  return {...result,diagnostics:[`${short.charAt(0).toUpperCase()}${short.slice(1)}.${ids?` [Rechazos: ${ids}]`:''}`,...result.diagnostics]};
 }catch{return result;}
}
async function run(){try{
 if('batch' in work){
  const results:MasonryDesignResponse[]=[];
  for(const request of work.batch){if(controller.signal.aborted)break;results.push(await design(request));parentPort?.postMessage({progress:{done:results.length,total:work.batch.length}});}
  parentPort?.postMessage({ok:true,data:results});
 }else parentPort?.postMessage(await design(work));
}finally{parentPort?.close();}}
void run();
