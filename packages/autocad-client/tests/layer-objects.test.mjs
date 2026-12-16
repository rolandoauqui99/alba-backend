import {nativeSession} from './helpers/nativeSession.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Layer, CadDrawing, CadGeometry, CadPlot } from '../dist/index.js';
import { ByLayer } from '../dist/analysis.js';

test('one layer object works for creation, entities, blocks, batches and queries without leaking objects into the protocol',async()=>{
 const messages=[],layer=new Layer('MUROS_X','#123456');
 const transport={send:async message=>{messages.push(message);return {ok:true,handle:'H',data:[]};}};
 const drawing=new CadDrawing(nativeSession(transport)),query=new CadGeometry(nativeSession(transport));
 await drawing.createLayer(layer);
 assert.deepEqual(messages.at(-1),{type:'createLayer',name:'MUROS_X',trueColor:{r:18,g:52,b:86}});
 await drawing.line({x:0,y:0},{x:1,y:1},{layer});
 await drawing.polyline([{x:0,y:0},{x:1,y:0},{x:1,y:1}],true,{layer});
 await drawing.text({x:0,y:0},.1,'M1',{layer});
 await drawing.hatch([{x:0,y:0},{x:1,y:0},{x:1,y:1}],'ANSI31',1,{layer,angle:Math.PI/4});
 for(const message of messages.slice(1))assert.equal(message.layer,'MUROS_X');
 await drawing.defineBlock('B',[{type:'line',p1:{x:0,y:0},p2:{x:1,y:1},layer}]);
 assert.equal(messages.at(-1).geometry[0].layer,'MUROS_X');
 await drawing.batch(batch=>batch.line({x:0,y:0},{x:1,y:1},{layer}));
 assert.equal(messages.at(-1).commands[0].layer,'MUROS_X');
 await query.getEntitiesByLayer(layer);assert.equal(messages.at(-1).layer,'MUROS_X');
 await new ByLayer(layer).resolve(query);assert.equal(messages.at(-1).layer,'MUROS_X');
 await drawing.line({x:0,y:0},{x:1,y:1},{layer:'MUROS_X'});
 assert.equal(messages.at(-1).layer,'MUROS_X');
 assert.deepEqual(layer.toJSON(),{name:'MUROS_X',color:'#123456'});
});

test('plot layer filters serialize layer objects to names and do not mutate the chosen views',async()=>{
 let message;
 const plot=new CadPlot(nativeSession({send:async value=>{message=value;return {ok:true,data:{}};}}),{validateSheet:()=>{}});
 const view={name:'P',layers:[new Layer('MUROS_X'),{name:'DINTELES'}]};
 await plot.createSheet({name:'S',views:[view]});
 assert.deepEqual(message.options.views[0].layers,['MUROS_X','DINTELES']);
 assert.equal(view.layers[0].name,'MUROS_X');
});
