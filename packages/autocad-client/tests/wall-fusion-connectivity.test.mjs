import test from 'node:test';
import assert from 'node:assert/strict';
import {WallFusionService,PolygonOps,ringArea,wallSectionProperties} from '../dist/analysis.js';
import {geometry} from './fixtures/a99-section.mjs';

test('A99 keeps its complete physical wall and both transformed column ends connected',()=>{
 const {main,transverse,cols,factor,tolerance}=geometry;
 const [result]=WallFusionService.fuseAllWithEndSections([main],transverse,cols,
  new Set(cols.map(c=>c.handle)),(t,l)=>Math.min(l/2,Math.max(6*t,l/4)),factor,tolerance,.02,true);
 assert.equal(result.polygons.length,1);
 const properties=wallSectionProperties(result);
 // Includes the previously detached ~0.103 m² end instead of discarding it.
 // Net masonry plus transformed concrete: column expansion must not consume the flanges.
 const physical=main.points.map(({x,y})=>({x,y}));
 const replaced=cols.reduce((sum,col)=>sum+PolygonOps.intersection(physical,col.points).reduce((area,ring)=>area+ringArea(ring),0),0);
 const expected=ringArea(physical)-replaced+cols.reduce((sum,col)=>sum+ringArea(col.points)*factor,0)
  +result.trace.effectiveContributions.reduce((sum,part)=>sum+part.thickness*part.usedLength,0);
 assert.ok(Math.abs(properties.A-expected)<1e-7);
 const covered=PolygonOps.intersection(physical,result.polygons[0]).reduce((s,r)=>s+ringArea(r),0);
 assert.ok(Math.abs(covered-ringArea(physical))<1e-6);
 assert.ok(Object.values(properties).every(Number.isFinite));
});
