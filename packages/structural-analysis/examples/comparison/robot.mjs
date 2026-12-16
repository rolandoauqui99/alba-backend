import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {connectToRobot} from '@rolandoauqui99/robot-ts';
import {Robot3DStaticStrategy} from '@app-alba/robot-engine';
const output=resolve('artifacts/etabs-robot-comparison');
const prepared=JSON.parse(await readFile(join(output,'prepared.json'),'utf8'));
const effective=JSON.parse(await readFile(join(output,'matched-model.json'),'utf8'));
const properties=JSON.parse(await readFile(join(output,'frame-properties.json'),'utf8'));
const connectivity=JSON.parse(await readFile(join(output,'connectivity.json'),'utf8'));
const nodes=new Map(prepared.model.nodes.map(n=>[n.id,n]));const effectiveNodes=new Map(effective.nodes.map(n=>[n.id,n]));
// Keep the exact original joint geometry. Transfer the native ETABS CM forces to its original master by a statically equivalent couple.
const model={...prepared.model,loads:effective.loads.map(load=>{const actual=effectiveNodes.get(load.nodeId),original=nodes.get(load.nodeId);return {...load,mz:load.mz+(actual.x-original.x)*load.fy-(actual.y-original.y)*load.fx};})};
await writeFile(join(output,'robot-model.json'),JSON.stringify(model,null,2));
await mkdir(join(output,'robot'),{recursive:true});
const robot=await connectToRobot({newInstance:true,quitOwnedOnClose:true,requestTimeoutMs:180000});
try{
 console.log('Robot:',await robot.application.ProgramVersion);await robot.application.set_Interactive(0);
 const strategy=new Robot3DStaticStrategy(robot,{units:{force:"kN",length:"m"},wallSections:prepared.etabsOptions.wallSections,mechanicalProperties:properties,connectivity:connectivity.frames,savePath:join(output,'robot','comparison.rtd'),onProgress:console.log});
 const result=await strategy.analyze(model);
 await writeFile(join(output,'robot-result.json'),JSON.stringify(result,null,2));
 console.log(JSON.stringify(result.cases.map(c=>({case:c.caseId,converged:c.converged,equilibrium:c.equilibriumError,reaction:c.baseReaction,levels:c.levels,walls:c.wallActions.length})),null,2));
}finally{await robot.close();}
