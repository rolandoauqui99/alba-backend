import test from 'node:test';
import assert from 'node:assert/strict';
import { AutoCadAutomationClient } from '../dist/index.js';
import * as core from '../dist/core.js';
test('optional native capabilities do not prevent ActiveX use', async()=>{
 const calls=[];
 const c=new AutoCadAutomationClient({async send(m){calls.push(m);return {ok:true,data:m.type==='info'?{protocol:2,engine:'test',roots:[],nativeServices:['drawing']}:42};}});
 assert.equal(await c.supports('drawing'),true);
 assert.equal(await c.supports('curves'),false);
 assert.equal(await c.get('document','Count'),42);
 await assert.rejects(c.native('curves',{type:'read'}),/unavailable/);
 assert.equal(calls.filter(m=>m.type==='native').length,0);
});
test('core entry excludes structural workflows',()=>{
 assert.equal(typeof core.AutoCad,'function');
 for(const name of ['FloorMassCalculator','TributaryAreaWorkflow','TransformedSectionBuilder'])assert.equal(name in core,false);
});
