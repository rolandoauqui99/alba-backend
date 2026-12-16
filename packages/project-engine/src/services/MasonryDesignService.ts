import {join} from 'node:path';
import {AnalysisResultsAdapter} from '@app-alba/masonry-design-integration';
import type {MasonryBatchResponse,MasonryDesignRequest,MasonryDesignResponse,MasonryImportRequest,MasonryImportResponse} from '../shared/masonry-contracts.js';
import {WorkerPool,poolSize} from './WorkerPool.js';

const CANCELLED:MasonryDesignResponse={ok:false,message:'Cancelado.'};

/** Owns asynchronous execution only. Engineering belongs to the domain and its normative adapters. */
export class MasonryDesignService {
 private readonly pool:WorkerPool;
 /** The worker script, beside the code that runs it unless its host places it elsewhere. */
 constructor(workerPath:string=join(__dirname,'masonry-design-worker.cjs'),processes:(elements:number)=>number=poolSize){this.pool=new WorkerPool(workerPath,processes);}
 run(request:MasonryDesignRequest):Promise<MasonryDesignResponse>{
  if(JSON.stringify(request).length>4_000_000)return Promise.resolve({ok:false,message:'La configuración excede el límite de 4 MB.'});
  if(this.pool.busy)return Promise.resolve({ok:false,message:'Ya hay un diseño en ejecución.'});
  return this.pool.execute<MasonryDesignResponse>(request,120000,'Se agotó el tiempo de diseño (120 s). Reduce el espacio de búsqueda.').promise;
 }
 /** The whole building, shared among as many isolated processes as the computer allows: 120 s each element at most. */
 runBatch(requests:readonly MasonryDesignRequest[]):Promise<MasonryBatchResponse>{
  if(this.pool.busy)return Promise.resolve({ok:false,message:'Ya hay un diseño en ejecución.'});
  return this.pool.runBatch(requests,120000,'Se agotó el tiempo del diseño de todos los elementos.',CANCELLED);
 }
 cancel():void{this.pool.cancel();}
 close():void{this.pool.close();}
 import(request:MasonryImportRequest):MasonryImportResponse{try{const adapter=new AnalysisResultsAdapter(request.targetUnits),element=request.configuration.demands.element;return {ok:true,data:element.kind==='lintel'?adapter.lintel(request.analysis,element,request.context,request.frameId,request.axis,request.momentSign):adapter.wall(request.analysis,element,request.context,request.wallContext,request.firstLevelId)};}catch(error){return {ok:false,message:error instanceof Error?error.message:String(error)};}}
}
