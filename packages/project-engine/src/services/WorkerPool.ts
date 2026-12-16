import {Worker} from 'node:worker_threads';
import {availableParallelism,freemem} from 'node:os';

/** Memory a worker takes with its library loaded and one item's data: an allowance, not a measure. */
const WORKER_MEMORY = 128 * 1024 * 1024;
/**
 * How many workers share a batch: one core is left to the interface, none is started without memory for it or
 * without an item to work on, and there is always one.
 */
export function poolSize(items:number,cores:number=availableParallelism(),memory:number=freemem()):number{
 return Math.max(1,Math.min(items,cores-1,Math.floor(memory/WORKER_MEMORY)));
}
/** The items each worker takes: dealt in turn, so that every one gets a share of the large and the small. */
export function dealt<T>(items:readonly T[],hands:number):{item:T;index:number}[][]{
 const out=Array.from({length:hands},()=>[] as {item:T;index:number}[]);
 items.forEach((item,index)=>out[index%hands]!.push({item,index}));
 return out;
}

export type Failure={ok:false;message:string};
export type BatchResponse<R>={ok:true;data:R[]}|Failure;

/**
 * Isolated workers that each take a share of a batch, as `{batch}`, and answer `{ok, data}` with one result per item
 * in its order; 'cancel' asks them to stop. It knows nothing of what they compute: the items are independent, so the
 * results are the same however many workers there are, and come back in their order.
 */
export class WorkerPool {
 private readonly workers=new Set<Worker>();
 constructor(private readonly script:string,private readonly size:(items:number)=>number=poolSize){}
 get busy():boolean{return this.workers.size>0;}
 /** One item at most `perItem` ms; what a stopped worker did not answer takes `missing`. */
 async runBatch<Q,R>(items:readonly Q[],perItem:number,timedOut:string,missing:R):Promise<BatchResponse<R>>{
  if(!items.length)return {ok:true,data:[]};
  const hands=dealt(items,this.size(items.length)).filter(hand=>hand.length);
  const runs=hands.map(hand=>this.execute<BatchResponse<R>>({batch:hand.map(({item})=>item)},perItem*hand.length,timedOut));
  // One worker failing fails the batch: the others are not waited for.
  const failed=new Promise<Failure>(resolve=>runs.forEach(({promise})=>void promise.then(response=>{if(!response.ok)resolve(response);})));
  const outcome=await Promise.race([Promise.all(runs.map(({promise})=>promise)),failed]);
  if(!Array.isArray(outcome)){runs.forEach(({stop})=>stop());return outcome;}
  const data=items.map(()=>missing);
  outcome.forEach((response,n)=>{if(response.ok)hands[n]!.forEach(({index},k)=>{const result=response.data[k];if(result!==undefined)data[index]=result;});});
  return {ok:true,data};
 }
 /** One worker on its work, and the way to end it before it is done. */
 execute<T extends {ok:boolean}>(workerData:unknown,timeout:number,timedOut:string):{promise:Promise<T|Failure>;stop():void}{
  const worker=new Worker(this.script,{workerData});this.workers.add(worker);
  let settle:(response:T|Failure)=>void=()=>{};
  const promise=new Promise<T|Failure>(resolve=>{
   let settled=false;
   settle=(response)=>{if(settled)return;settled=true;clearTimeout(timer);this.workers.delete(worker);void worker.terminate();resolve(response);};
   const timer=setTimeout(()=>settle({ok:false,message:timedOut}),timeout);
   worker.on('message',(message:T|{progress:unknown})=>{if('ok' in message)settle(message);});
   worker.once('error',error=>settle({ok:false,message:error.message}));worker.once('exit',code=>settle({ok:false,message:'El proceso terminó sin resultado ('+code+').'}));
  });
  return {promise,stop:()=>settle({ok:false,message:'Detenido.'})};
 }
 cancel():void{for(const worker of this.workers)worker.postMessage('cancel');}
 close():void{for(const worker of this.workers)void worker.terminate();this.workers.clear();}
}
