import test from 'node:test';
import assert from 'node:assert/strict';
import {wallOwnedFloorGeometry} from '../dist/analysis/mass/WallOwnedFloorGeometry.js';
const rectangle=(handle,x,y,w,h)=>({handle,closed:true,type:'Polyline',points:[{x,y},{x:x+w,y},{x:x+w,y:y+h},{x,y:y+h}],area:w*h,length:2*(w+h)});
test('direct tributary receivers use loaded wall tags rather than geometric handles',()=>{
 const wall={geometry:rectangle('413',0,0,3,.13),tag:'M4X',category:'wall-x'};
 const slab={geometry:rectangle('slab',0,.13,3,2),tag:'L1'};
 const polygon=slab.geometry.points;
 const loaded={geometry:{walls:[wall],lintels:[],slabs:[slab]},sourceGeometry:{},warnings:[]};
 const tributary={slabs:[{slabHandle:'slab',slabPolygon:polygon,cells:[{supportHandle:'413',supportTag:null,supportKind:'wall-x',polygon,area:6}]}],warnings:[]};
 const before=JSON.stringify({loaded,tributary});
 const result=wallOwnedFloorGeometry(loaded,tributary,.001);
 assert.equal(result.tributary.slabs[0].cells[0].supportTag,'M4X');
 assert.equal(result.tributary.slabs[0].cells[0].supportHandle,'413');
 assert.equal(result.tributary.slabs[0].cells[0].area,6);
 assert.equal(JSON.stringify({loaded,tributary}),before);
});
