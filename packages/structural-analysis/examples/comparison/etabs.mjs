import {readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {connectToEtabs} from 'csi-ts';
import {Etabs3DStaticStrategy} from '@app-alba/csi-engine';
import {CsiModelNames} from '@app-alba/csi-engine';
const output=resolve('artifacts/etabs-robot-comparison');
const prepared=JSON.parse(await readFile(join(output,'prepared.json'),'utf8'));
const connection=JSON.parse(await readFile(join(output,'connection.json'),'utf8'));
const client=await connectToEtabs({...connection,newInstance:true,attachOnly:false});
try{
 console.log('ETABS connected; building isolated comparison model.');
 const result=await new Etabs3DStaticStrategy(client,prepared.etabsOptions).analyze(prepared.model);
 await writeFile(join(output,'etabs-result.json'),JSON.stringify(result,null,2));
 let matchedModel=prepared.model;
 await writeFile(join(output,'matched-model.json'),JSON.stringify(matchedModel,null,2));
 console.log(JSON.stringify(result.cases.map(c=>({case:c.caseId,converged:c.converged,equilibrium:c.equilibriumError,reaction:c.baseReaction,levels:c.levels,walls:c.wallActions.length})),null,2));
}finally{await client.closeAsync();}
