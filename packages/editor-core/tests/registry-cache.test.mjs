import test from 'node:test';
import assert from 'node:assert/strict';
import {EditorRegistry} from '../dist/index.js';
const entity=id=>({ref:{kind:'object',id},label:id,properties:[]});
test('registry reuse is opt-in and follows the caller immutable snapshot',()=>{
 let calls=0;const registry=new EditorRegistry([context=>{calls++;return [entity(context.id)];}],context=>context);
 const first={id:'a'},second={id:'b'};const result=registry.entities(first);
 assert.equal(registry.entities(first),result);assert.equal(calls,1);
 assert.equal(registry.entities(second)[0].ref.id,'b');assert.equal(calls,2);
 assert.equal(registry.entities(first),result);assert.equal(calls,2);
});
test('default registry keeps supporting mutable contexts without memoization',()=>{
 const context={id:'a'},registry=new EditorRegistry([c=>[entity(c.id)]]);assert.equal(registry.entities(context)[0].ref.id,'a');context.id='b';assert.equal(registry.entities(context)[0].ref.id,'b');
});
test('duplicate validation is preserved and failed snapshots are never cached',()=>{
 let duplicate=true;const context={},registry=new EditorRegistry([()=>duplicate?[entity('a'),entity('a')]:[entity('a')]],c=>c);
 assert.throws(()=>registry.entities(context),/duplicado/);duplicate=false;assert.equal(registry.entities(context).length,1);
});
