import test from 'node:test';
import assert from 'node:assert/strict';
import {Polygon} from '../dist/analysis.js';
import {PlanarPolygonBoolean} from '../dist/analysis/PlanarPolygonBoolean.js';
import {areaWeightContributions} from '../dist/analysis/mass/AreaWeightCalculator.js';
import {regions} from './fixtures/area-weight-shared-edge.mjs';

const rectangle=(x0,y0,x1,y1)=>[[[x0,y0],[x1,y0],[x1,y1],[x0,y1]]];
const area=polygons=>polygons.reduce((sum,polygon)=>sum+polygon.reduce((sum,ring,i)=>{
 const [ox,oy]=ring[0];
 return sum+new Polygon(ring.map(([x,y])=>({x:x-ox,y:y-oy}))).A()*(i===0?1:-1);
},0),0);

test('actual CAD shared-edge subtraction preserves the complete surface instead of failing',()=>{
 const engine=new PlanarPolygonBoolean();
 const net=engine.difference(regions.subject,regions.claimed);
 assert.ok(Math.abs(area(net)-area(regions.subject))<1e-7);
 const shift=polygons=>polygons.map(p=>p.map(r=>r.map(([x,y])=>[x+1e6,y+2e6])));
 assert.ok(Math.abs(area(engine.difference(shift(regions.subject),shift(regions.claimed)))-area(net))<1e-7);
});

test('mass surface items retain each wall allocation and do not double-count overlaps',()=>{
 const geometry={walls:['A','B'].map(tag=>({tag,category:'wall-x',geometry:{handle:tag,closed:true,points:[{x:0,y:0},{x:1,y:0},{x:1,y:1},{x:0,y:1}]}})),lintels:[],slabs:[],
  tributaryAreas:[...regions.claimed.map(p=>({wallHandle:'A',polygon:p[0].map(([x,y])=>({x,y}))})),
   ...regions.subject.map(p=>({wallHandle:'B',polygon:p[0].map(([x,y])=>({x,y}))}))]};
 const values=areaWeightContributions(geometry,[{name:'Acabados',weightPerArea:1,surfaces:['internal-tributary']}]);
 assert.equal(values.length,2);
 assert.ok(Math.abs(values.reduce((s,v)=>s+v.planArea,0)-area(new PlanarPolygonBoolean().union(regions.subject,regions.claimed)))<1e-7);
 assert.ok(values.every(v=>[v.weight,v.centroid.x,v.centroid.y].every(Number.isFinite)));
});

test('holes, islands, shared overlaps and empty differences keep their topology',()=>{
 const engine=new PlanarPolygonBoolean();
 const outer=[rectangle(0,0,6,6)],hole=[rectangle(1,1,5,5)],island=[rectangle(2,2,4,4)];
 const donut=engine.difference(outer,hole);
 assert.equal(donut[0].length,2);
 assert.equal(area(donut),20);
 const nested=engine.union(donut,island);
 assert.equal(nested.length,2);
 assert.equal(area(nested),24);
 assert.deepEqual(engine.difference(outer,outer),[]);
 assert.deepEqual(engine.union(),[]);
 assert.equal(area(engine.union([rectangle(0,0,2,2)],[rectangle(1,0,3,2)])),6);
 assert.throws(()=>engine.union([[[[0,0],[NaN,1],[1,0]]]]),/coordenadas/);
});
