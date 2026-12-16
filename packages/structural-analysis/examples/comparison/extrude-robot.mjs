import {readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {connectToRobot} from '@rolandoauqui99/robot-ts';
import {Robot3DStaticStrategy} from '@app-alba/robot-engine';

const output=resolve('artifacts/etabs-robot-comparison');
const read=name=>readFile(join(output,name),'utf8').then(JSON.parse);
const prepared=await read('prepared.json'),model=await read('robot-model.json');
const mechanicalProperties=await read('frame-properties.json');
const connectivity=await read('connectivity.json');
const previous=await read('robot-result.json');
const robot=await connectToRobot({quitOwnedOnClose:false});
try{
  const current=await robot.application.Project;
  const file=await current.FileName;
  if(!/comparison(?:-extruded)?\.rtd$/i.test(file))throw new Error('Refusing to replace an unrelated open Robot project: '+file);
  await robot.application.set_Interactive(0);
  const result=await new Robot3DStaticStrategy(robot,{units:{force:"kN",length:"m"},
    wallSections:prepared.etabsOptions.wallSections,mechanicalProperties,connectivity:connectivity.frames,
    savePath:join(output,'robot','comparison-extruded.rtd'),onProgress:console.log,
  }).analyze(model);
  let compared=0,maximumDifference=0;
  for(const c of result.cases){
    const baseline=previous.cases.find(p=>p.caseId===c.caseId);
    if(!baseline||!c.converged)throw new Error('Missing baseline or failed equilibrium: '+c.caseId);
    for(const wall of c.wallActions){
      const old=baseline.wallActions.find(w=>w.wallId===wall.wallId&&w.levelId===wall.levelId);
      if(!old)throw new Error('Missing baseline wall '+wall.wallId);
      for(const key of ['axial','shear','moment']){
        const difference=Math.abs(wall[key]-old[key]);
        maximumDifference=Math.max(maximumDifference,difference);compared++;
        if(difference>Math.max(1e-5,Math.abs(old[key])*1e-6))throw new Error('Section graphics changed analysis: '+wall.wallId+'/'+key);
      }
    }
  }
  await writeFile(join(output,'robot-extruded-result.json'),JSON.stringify(result,null,2));
  await writeFile(join(output,'extrusion-verification.json'),JSON.stringify({compared,maximumDifference,passed:true},null,2));
  await robot.application.set_Interactive(1);await robot.application.set_Visible(1);
  await (await robot.application.Window).Activate();
  console.log({compared,maximumDifference,saved:await (await robot.application.Project).FileName});
}finally{await robot.application.set_Interactive(1).catch(()=>{});await robot.close();}
