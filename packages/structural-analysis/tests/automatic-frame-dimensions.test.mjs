import { everyLintel } from './lintel-depths.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {AutoCadSpatialModelSource,SpatialWideColumnModelAssembler} from '../dist/index.js';
import {material} from './fixture.mjs';
import {WallSupportedFrameDimensions} from '../dist/geometry/WallSupportedFrameDimensions.js';
import {planEtabsPropertyNames} from '../dist/strategies/etabs/EtabsPropertyNaming.js';

const rectangle=(x0,y0,x1,y1)=>[{x:x0,y:y0},{x:x1,y:y0},{x:x1,y:y1},{x:x0,y:y1}];
const geometry=(handle,x0,y0,x1,y1)=>({handle,type:'Polyline',closed:true,points:rectangle(x0,y0,x1,y1),area:(x1-x0)*(y1-y0),length:0});
const select=items=>({resolve:async()=>items,describe:()=> 'test'});

test('lintels take the thicker support; soleras follow each physical wall and slab depth',async()=>{
 const loaded=await AutoCadSpatialModelSource.loadForModeling({getTagsByHandles:async()=>({})},{
  id:'automatic-beams',sources:{
   wallsX:select([geometry('A',0,0,2,.13),geometry('B',4,0,6,.25),geometry('C',8,0,10,.13)]),
   wallsY:select([geometry('Y',0,1,.13,4)]),
   lintels:select([geometry('D1',2,.04,4,.11),geometry('D2',6,.04,8,.11)]),
  },stories:[{id:'N1',height:3},{id:'N2',height:3}],wallMaterial:material,lintelMaterial:material,
  lintelDepths: everyLintel(.4),slabThickness:.2,solera:{material,stiffnessFactor:10000},
 });
 assert.equal(loaded.input.slabThickness,.2);
 assert.equal(loaded.input.lintels.length,4);
 assert.ok(loaded.input.lintels.every(d=>d.width===.25&&d.depth===.4));
 const model=new SpatialWideColumnModelAssembler().assemble(loaded.input);
 assert.ok(model.rigidArms.length>0);
 for(const arm of model.rigidArms){assert.equal(arm.width,arm.wallId==='B'?.25:.13);assert.equal(arm.depth,.2);}
 assert.deepEqual([...new Set(model.rigidArms.map(a=>`${a.width}x${a.depth}`))].sort(),['0.13x0.2','0.25x0.2']);
 const names=planEtabsPropertyNames(model,{sections:{lintels:'DINTEL',soleras:'SOLERA'}});
 assert.equal(names.lintels.size,1);
 assert.deepEqual([...names.soleras.values()],['SOLERA','SOLERA_2']);
});

test('dimensions come from physical wall contours, never transformed flanges',()=>{
 const dimensions=new WallSupportedFrameDimensions();
 assert.equal(dimensions.lintelWidth(rectangle(0,0,3,.13),rectangle(4,0,7,.25)),.25);
 assert.equal(dimensions.wallThickness(rectangle(0,0,.25,3)),.25);
 assert.throws(()=>dimensions.wallThickness(rectangle(0,0,0,3)));
});
