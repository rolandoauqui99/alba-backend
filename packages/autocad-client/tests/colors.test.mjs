import {nativeSession} from './helpers/nativeSession.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { AutoCadColorAdapter, CadDrawing } from '../dist/index.js';
import { TributaryAreaDrawer, WallFusionDrawer } from '../dist/analysis.js';

test('AutoCAD strategy uses exact TrueColor and keeps legacy ACI distinct from CSI',async()=>{
 const adapter=new AutoCadColorAdapter();
 assert.deepEqual(adapter.resolve('blue'),{trueColor:{r:0,g:0,b:255}});
 assert.deepEqual(adapter.resolve(5),{colorIndex:5});
 assert.throws(()=>adapter.resolve(256));
 const calls=[];const cad=new CadDrawing(nativeSession({send:async command=>{calls.push(command);return {ok:true,handle:'h'};}}));
 await cad.createLayer('RGB','rgb(12, 200, 45)');
 await cad.hatch([{x:0,y:0},{x:1,y:0},{x:0,y:1}],'SOLID',1,{color:'blue'});
 assert.deepEqual(calls[0],{type:'createLayer',name:'RGB',trueColor:{r:12,g:200,b:45}});
 assert.deepEqual(calls[1].trueColor,{r:0,g:0,b:255});
 assert.ok(!('color' in calls[1]));
});

test('all drawing roles accept common colors and per-wall palette assignment survives panels',async()=>{
 const calls=[];const cad=new CadDrawing(nativeSession({send:async command=>{calls.push(command);return {ok:true,handle:'h'};}}));
 const polygon=[{x:0,y:0},{x:1,y:0},{x:0,y:1}];
 const cell=handle=>({supportHandle:handle,supportTag:null,supportKind:'wall-x',polygon,area:.5});
 await WallFusionDrawer.draw(cad,[{polygons:[polygon]}],{layer:'SECTIONS',color:[10,20,30]});
 await TributaryAreaDrawer.draw(cad,{slabs:[{cells:[cell('B'),cell('A')]},{cells:[cell('B')]}]}, {
  boundary:{layer:'BOUNDARY',color:'red'},labels:{enabled:true,color:{r:4,g:5,b:6}},
  hatch:{enabled:true,colors:['orange','rgb(0,200,220)']},
 });
 // One hatch per wall: B's two areas are two boundaries of the same hatch.
 const hatches=calls.filter(c=>c.type==='hatch');
 assert.deepEqual(hatches.map(c=>c.trueColor),[{r:0,g:200,b:220},{r:255,g:165,b:0}]);
 assert.equal(hatches[0].boundaries.length,2);
 assert.equal(hatches[1].boundary.length,3);
 for(const rgb of [{r:10,g:20,b:30},{r:255,g:0,b:0},{r:4,g:5,b:6}])assert.ok(calls.some(c=>c.type==='createLayer'&&JSON.stringify(c.trueColor)===JSON.stringify(rgb)));
 const before=calls.length;
 await assert.rejects(TributaryAreaDrawer.draw(cad,{slabs:[]},{hatch:{enabled:true,colors:['grren']}}));
 assert.equal(calls.length,before);
});
