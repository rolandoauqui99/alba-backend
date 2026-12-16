import test from 'node:test';
import assert from 'node:assert/strict';
import {Layer} from '../dist/index.js';

test('a reusable layer is immutable, serializable and resolves the same name everywhere',()=>{
 const layer=new Layer(' MUROS_X ',{r:255,g:0,b:0});
 assert.ok(Object.isFrozen(layer));
 assert.equal(Layer.name(layer),'MUROS_X');
 assert.deepEqual(JSON.parse(JSON.stringify(layer)),{name:'MUROS_X',color:{r:255,g:0,b:0}});
 assert.deepEqual(Layer.from('LEGACY',3).toJSON(),{name:'LEGACY',color:3});
 assert.equal(Layer.color({name:'L',color:2},7),2);
 assert.equal(Layer.color('L',7),7);
 for(const input of ['', '  ', null, {name:''}, {name:3}])assert.throws(()=>Layer.from(input));
});
