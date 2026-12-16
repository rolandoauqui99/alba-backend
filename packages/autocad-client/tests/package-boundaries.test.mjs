import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,readdirSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import ts from 'typescript';

const root=fileURLToPath(new URL('../../../',import.meta.url));

test('general API imports successfully while engineering and reporting resolution is forbidden',()=>{
  const code=`import {registerHooks} from 'node:module';
  registerHooks({resolve(specifier,context,next){
    if(specifier.startsWith('@app-alba/analysis-core')||specifier.startsWith('@app-alba/reporting'))throw new Error('Forbidden dependency: '+specifier);
    return next(specifier,context);
  }});
  const api=await import('@app-alba/autocad-client');
  if(typeof api.AutoCad!=='function'||typeof api.CadLayers!=='function')throw Error('Missing CAD API');
  for(const name of ['FloorMassCalculator','TributaryAreaWorkflow','WallFusionWorkflow','CsiColorAdapter','captureCsvReports'])if(name in api)throw Error('Leaked '+name);`;
  execFileSync(process.execPath,['--input-type=module','-e',code],{cwd:root,stdio:'pipe'});
});

test('engineering entry works without loading the reporting package',()=>{
  execFileSync(process.execPath,['--input-type=module','-e',`
    import {registerHooks} from 'node:module';
    registerHooks({resolve(s,c,next){if(s.startsWith('@app-alba/reporting'))throw Error('Unexpected reporting load');return next(s,c);}});
    const api=await import('@app-alba/autocad-client/analysis');
    if(typeof api.WallFusionCalculator!=='function'||typeof api.AutoCadAnalysisGeometry!=='function')throw Error('Missing analysis API');
  `],{cwd:root,stdio:'pipe'});
});

test('building-analysis and shared selectors load without an AutoCAD package',()=>{
  execFileSync(process.execPath,['--input-type=module','-e',`
    import {registerHooks} from 'node:module';
    registerHooks({resolve(s,c,next){
      if(s.startsWith('@app-alba/autocad-client')||s==='cad-ts'||s.startsWith('cad-ts/'))throw Error('Unexpected CAD dependency: '+s);
      return next(s,c);
    }});
    const domain=await import('@app-alba/analysis-core');
    const building=await import('@app-alba/building-analysis');
    if(typeof domain.ByLayer!=='function'||typeof building.createGeometrySelector!=='function')throw Error('Missing public API');
    const selector=building.createGeometrySelector({type:'layer',values:['WALLS']});
    const result=await selector.resolve({getGeometryByLayer:async name=>[{handle:name}]});
    if(result[0].handle!=='WALLS')throw Error('Selector did not use the geometry contract');
  `],{cwd:root,stdio:'pipe'});
});

test('compatibility selector exports share the domain implementation',async()=>{
  const domain=await import('@app-alba/analysis-core');
  const cad=await import('@app-alba/autocad-client/analysis');
  for(const name of ['ByLayer','ByTag','CombinedSelector','byLayers','byTags'])assert.equal(cad[name],domain[name],name);
});

test('internal wildcard exports are closed and implementation imports use stable public contracts',async()=>{
  await assert.rejects(import('cad-ts/internal/cad/CadDrawing'),{code:'ERR_PACKAGE_PATH_NOT_EXPORTED'});
  const walk=d=>readdirSync(d,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(path.join(d,e.name)):[path.join(d,e.name)]);
  for(const file of walk(path.join(root,'packages/autocad-client/src'))){
    assert.ok(!readFileSync(file,'utf8').includes('cad-ts/internal/'),file);
  }
});

test('runtime module graph of autocad-client have no circular relative imports',()=>{
  for(const folder of ['autocad-client']){
    const start=path.join(root,'packages',folder,'dist');
    const visited=new Set(),active=new Set();
    const visit=file=>{
      if(active.has(file))assert.fail('Runtime cycle: '+file);
      if(visited.has(file))return;
      active.add(file);
      const sf=ts.createSourceFile(file,readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true);
      for(const st of sf.statements){
        if(!ts.isImportDeclaration(st)&&!ts.isExportDeclaration(st))continue;
        const spec=st.moduleSpecifier;
        if(spec&&ts.isStringLiteral(spec)&&spec.text.startsWith('.'))visit(path.resolve(path.dirname(file),spec.text));
      }
      active.delete(file);visited.add(file);
    };
    for(const entry of ['index.js',...(folder==='autocad-client'?['analysis.js','reports.js','legacy.js']:[])])visit(path.join(start,entry));
  }
});
