import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

/** Installs real archives outside the workspace so hoisted dependencies cannot hide defects. */
export class StandaloneVerifier {
  constructor(graph,npm){this.graph=graph;this.npm=npm;}
  verify(){
    const directory=path.join(this.graph.root,'artifacts','modules-local');
    const manifest=JSON.parse(fs.readFileSync(path.join(directory,'modules.json'),'utf8'));
    const byName=new Map(manifest.packages.map(item=>[item.name,item]));
    const minimal=this.graph.ordered(['@app-alba/structural-core']).map(item=>byName.get(item.config.name));
    if(minimal.some(item=>!item))throw new Error('Empaqueta primero structural-core y sus dependencias.');
    const cases=[{name:'core',packages:minimal,source:`
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {SeismicReductionFactor,SpatialWideColumnModelAssembler} from '@app-alba/structural-core';
assert.equal(SeismicReductionFactor.resolve({level:'moderate',reductionFactor:6,irregularityHeightFactor:1,irregularityPlanFactor:0.85}).reductionFactor,5.1);
assert.equal(typeof SpatialWideColumnModelAssembler,'function');
const require=createRequire(import.meta.url);
for(const name of ['csi-ts','opensees-ts','sharp','exceljs','@app-alba/autocad-client'])assert.throws(()=>require.resolve(name));
`}, {name:'full',packages:manifest.packages,source:`
import assert from 'node:assert/strict';
for(const name of ${JSON.stringify(manifest.packages.filter(p=>!p.name.startsWith('opensees-ts-native-')).map(p=>p.name))}){
 const api=await import(name);assert.ok(Object.keys(api).length>0,name);
}
const {AnalysisEngineFactory}=await import('@app-alba/structural-analysis/project');
assert.equal(typeof AnalysisEngineFactory.defaults,'function');
const {inspectNativeBackend}=await import('opensees-ts');
assert.equal(inspectNativeBackend().available,true);
const {SpatialWideColumnModelAssembler,WallActionAggregator}=await import('@app-alba/structural-core');
const {OpenSees3DStaticStrategy}=await import('@app-alba/opensees-engine');
const {spatialSampleInput}=await import('./fixture.mjs');
const model=new SpatialWideColumnModelAssembler().assemble(spatialSampleInput());
const result=await new OpenSees3DStaticStrategy().analyze(model);
assert.equal(result.cases.length,3);
for(const item of result.cases){assert.equal(item.converged,true);assert.ok(item.equilibriumError<1e-8);}
const forces=WallActionAggregator.byLevelAndDirection(result);
assert.deepEqual(forces.filter(item=>item.caseId==='SX'&&item.direction==='x').map(item=>Math.round(item.sumShear)),[60,50,30]);
`}];
    for(const test of cases){
      const cwd=fs.mkdtempSync(path.join(os.tmpdir(),`alba-modules-${test.name}-`));
      fs.writeFileSync(path.join(cwd,'package.json'),JSON.stringify({name:'alba-local-consumer',version:'1.0.0',private:true,type:'module'}));
      console.log(`[verify] ${test.name}: ${cwd}`);
      if(test.name==='core'){
        const installed=spawnSync(process.execPath,[path.join(directory,'install-local.mjs'),'@app-alba/structural-core'],{cwd,stdio:'inherit',windowsHide:true,
          env:{...process.env,...(process.env.ALBA_VERIFY_OFFLINE==='1'?{npm_config_offline:'true'}:{})}});
        if(installed.error)throw installed.error;
        if(installed.status!==0)throw new Error(`Fallo el instalador local. Conservado en ${cwd}`);
      }else{
        this.npm.run(['install',...test.packages.map(item=>path.join(directory,item.file)),...(process.env.ALBA_VERIFY_OFFLINE==='1'?['--offline']:[]),'--ignore-scripts','--no-audit','--no-fund'],{cwd});
      }
      fs.writeFileSync(path.join(cwd,'smoke.mjs'),test.source);
      if(test.name==='full')fs.copyFileSync(path.join(this.graph.root,'packages/structural-analysis/tests/fixture.mjs'),path.join(cwd,'fixture.mjs'));
      const result=spawnSync(process.execPath,['smoke.mjs'],{cwd,stdio:'inherit',windowsHide:true,env:{...process.env,NODE_PATH:''}});
      if(result.error)throw result.error;
      if(result.status!==0)throw new Error(`Fallo el consumidor ${test.name}. Conservado en ${cwd}`);
      const types=test.packages.filter(item=>!item.name.startsWith('opensees-ts-native-')).map((item,index)=>`import * as module${index} from '${item.name}';\nvoid module${index};`).join('\n')+(test.name==='full'?`
import {Layer,type LayerDefinition} from '@app-alba/layers';
import {CadDrawing,CadGeometry,ByLayer} from '@app-alba/autocad-client';
const layer:LayerDefinition=new Layer('REUSABLE','red');
function reuse(drawing:CadDrawing,query:CadGeometry){
 void drawing.createLayer(layer);void drawing.line({x:0,y:0},{x:1,y:1},{layer});
 void drawing.createLayer(new Layer('RGB',[10,20,30]));
 void new ByLayer(layer).resolve(query);
}
void reuse;
`: '');
      fs.writeFileSync(path.join(cwd,'smoke.mts'),types);
      const checked=spawnSync(process.execPath,[path.join(this.graph.root,'node_modules/typescript/bin/tsc'),'--noEmit','--strict','--skipLibCheck','--module','NodeNext','--target','ES2022','smoke.mts'],{cwd,stdio:'inherit',windowsHide:true});
      if(checked.error)throw checked.error;
      if(checked.status!==0)throw new Error(`Tipos no consumibles: ${test.name}. Conservado en ${cwd}`);
      console.log(`[verify] ${test.name}: PASS`);
    }
  }
}
