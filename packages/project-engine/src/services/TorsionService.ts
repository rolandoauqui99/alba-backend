import type {TorsionSolver} from '@app-alba/structural-analysis/project';
import {WorkerPool,poolSize} from './WorkerPool.js';

/**
 * The Saint-Venant constants of many sections at once, off the process that serves the window and shared among as
 * many workers as the computer allows. An outline that fails is left to be solved, and reported, where it is needed.
 */
export function torsionSolver(script:string,size:(items:number)=>number=poolSize):TorsionSolver{
 const pool=new WorkerPool(script,size);
 return async(contours)=>{
  const response=await pool.runBatch<readonly {x:number;y:number}[],number|null>(contours,120000,'Se agotó el tiempo de la constante torsional.',null);
  return response.ok?response.data.map(value=>value??undefined):contours.map(()=>undefined);
 };
}
