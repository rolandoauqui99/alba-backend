import test from 'node:test';
import assert from 'node:assert/strict';
import { ConcreteModelPlacement, frameProperties } from '@app-alba/structural-core';
import { OpenSeesConcreteStrategy } from '@app-alba/opensees-engine';
import { concreteFixture } from './concrete-fixture.mjs';
const near = (a, b, tolerance = 1e-8) => assert.ok(Math.abs(a-b) <= tolerance, `${a} != ${b}`);

test('concrete placement moves physical endpoints, source contours and diaphragm masters consistently', () => {
  const original = concreteFixture();
  original.frames[0].physical.sectionContour = [{x:0,y:0},{x:0.3,y:0},{x:0.3,y:0.5},{x:0,y:0.5}];
  const before = JSON.stringify(original);
  const service = new ConcreteModelPlacement();
  const moved = service.place(original, {sourceOrigin:{x:0,y:0,z:0},origin:{x:1362,y:2563,z:10}});
  assert.equal(JSON.stringify(original), before);
  for (let i=0; i<original.nodes.length; i++) {
    const a = original.nodes[i], b = moved.nodes[i];
    assert.equal(a.id, b.id);
    near(b.position.x-a.position.x,1362);
    near(b.position.y-a.position.y,2563);
    near(b.position.z-a.position.z,10);
  }
  for (let i=0; i<original.frames.length; i++) {
    const a=original.frames[i], b=moved.frames[i];
    assert.equal(a.id,b.id);
    assert.equal(a.nodeI,b.nodeI);
    assert.equal(a.nodeJ,b.nodeJ);
    near(b.physical.start.x-a.physical.start.x,1362);
    near(b.physical.end.y-a.physical.end.y,2563);
    assert.deepEqual(frameProperties(b.physical),frameProperties(a.physical));
    assert.deepEqual(b.physical.section,a.physical.section);
  }
  near(moved.frames[0].physical.sectionContour[0].x,1362);
  assert.deepEqual(moved.supports, original.supports);
  assert.deepEqual(moved.diaphragms, original.diaphragms);
  assert.deepEqual(moved.cases, original.cases);
  const restored=service.place(moved,{origin:{x:0,y:0,z:0}});
  assert.deepEqual(restored.nodes,original.nodes);
  for(let i=0;i<restored.frames.length;i++) {
    const a=original.frames[i], b=restored.frames[i];
    assert.deepEqual(b.physical.start,a.physical.start);
    assert.deepEqual(b.physical.end,a.physical.end);
    a.physical.sectionContour?.forEach((point,j)=>{
      near(point.x,b.physical.sectionContour[j].x);
      near(point.y,b.physical.sectionContour[j].y);
    });
  }
  assert.deepEqual(restored.placement.sourceOrigin,{x:1362,y:2563,z:10});
});

test('translation preserves native OpenSees displacements, frame actions and support reactions', async () => {
  const original=concreteFixture();
  const moved=new ConcreteModelPlacement().place(original,{origin:{x:12,y:25,z:-3}});
  const strategy=new OpenSeesConcreteStrategy();
  const a=await strategy.analyze(original), b=await strategy.analyze(moved);
  for(let i=0;i<a.cases.length;i++) {
    const first=a.cases[i], second=b.cases[i];
    assert.equal(first.id,second.id);
    assert.ok(second.equilibrium.error<1e-7);
    for(let j=0;j<first.nodes.length;j++) {
      assert.equal(first.nodes[j].id,second.nodes[j].id);
      first.nodes[j].displacements.forEach((value,k)=>near(value,second.nodes[j].displacements[k]));
    }
    for(let j=0;j<first.reactions.length;j++)
      first.reactions[j].values.forEach((value,k)=>near(value,second.reactions[j].values[k]));
    for(let j=0;j<first.frames.length;j++) {
      assert.equal(first.frames[j].id,second.frames[j].id);
      first.frames[j].localForces.forEach((value,k)=>near(value,second.frames[j].localForces[k]));
    }
  }
});

test('concrete placement rejects non-finite source/destination references', () => {
  const model=concreteFixture();
  assert.throws(()=>new ConcreteModelPlacement().place(model,{origin:{x:NaN,y:0,z:0}}),/finite/);
  assert.throws(()=>new ConcreteModelPlacement().place(model,{sourceOrigin:{x:0,y:Infinity,z:0},origin:{x:0,y:0,z:0}}),/finite/);
});
