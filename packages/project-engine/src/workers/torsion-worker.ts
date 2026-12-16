import {parentPort,workerData} from 'node:worker_threads';
import {PolygonTorsionSolver} from '@app-alba/analysis-core';

/** J of a batch of outlines, one after the other; an outline that does not converge is left without a value. */
const {batch}=workerData as {batch:readonly (readonly {x:number;y:number}[])[]};
const solver=new PolygonTorsionSolver();
const data=batch.map(contour=>{try{return solver.calculate(contour).value;}catch{return null;}});
parentPort?.postMessage({ok:true,data});
parentPort?.close();
