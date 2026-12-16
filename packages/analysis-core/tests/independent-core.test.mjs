import { everyLintel } from './lintel-depths.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {FloorMassCalculator,AxialFloorWeightStrategy,Polygon} from '../dist/index.js';

test('geometry and metering run from in-memory data without a CAD client or backend',()=>{
 const geometry={handle:'M1',type:'Polyline',closed:true,length:4.4,area:.4,
  points:[{x:10,y:20,z:0},{x:12,y:20,z:0},{x:12,y:20.2,z:0},{x:10,y:20.2,z:0}]};
 const result=FloorMassCalculator.calculate({walls:[{geometry,tag:'M1X'}],lintels:[],slabs:[],tributaryAreas:[]},{
  strategy:new AxialFloorWeightStrategy({totalLevelHeight:3}),liveLoadPerArea:0,lintelDepths: everyLintel(.4),plasterThickness:0,
  slab:{type:'bidirectional',thickness:.2},specificWeights:{masonry:18,concrete:24,plaster:20},includePlaster:false,includeBondBeams:false,
 });
 assert.ok(Math.abs(result.totalWeight-21.6)<1e-9);
 assert.ok(Math.abs(result.centerOfMass.x-11)<1e-9);
 assert.ok(Math.abs(result.centerOfMass.y-20.1)<1e-9);
 assert.equal(result.contributions.length,1);
 assert.equal(typeof Polygon,'function');
});


test('weight metering scales dimensionally without converting to inertial mass or attaching unit labels',()=>{
 for(const [L,F] of [[1,1],[1000,1000],[1,1/9.80665]]){
  const points=[{x:10,y:20,z:0},{x:12,y:20,z:0},{x:12,y:20.2,z:0},{x:10,y:20.2,z:0}].map(p=>({x:p.x*L,y:p.y*L,z:0}));
  const result=FloorMassCalculator.calculate({walls:[{geometry:{handle:'M1',type:'Polyline',closed:true,points,area:.4*L**2,length:4.4*L},tag:'M1X'}],lintels:[],slabs:[],tributaryAreas:[]},{strategy:new AxialFloorWeightStrategy({totalLevelHeight:3*L}),liveLoadPerArea:0,lintelDepths: everyLintel(.4*L),plasterThickness:0,slab:{type:'bidirectional',thickness:.2*L},specificWeights:{masonry:18*F/L**3,concrete:24*F/L**3,plaster:20*F/L**3},includePlaster:false,includeBondBeams:false});
  assert.ok(Math.abs(result.totalWeight/F-21.6)<1e-8);assert.ok(Math.abs(result.centerOfMass.x/L-11)<1e-8);
  assert.ok(result.contributions.some(c=>c.calculation?.factors.length));
  for(const factor of result.contributions.flatMap(c=>c.calculation?.factors??[])){assert.equal(typeof factor.dimension,'string');assert.ok(!('unit' in factor));}
 }
});
