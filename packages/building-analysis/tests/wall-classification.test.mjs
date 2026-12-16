import test from 'node:test';
import assert from 'node:assert/strict';
import { WallClassifier, wallClassificationInputs } from '../dist/index.js';

const rules = { minimumDensityLength: 1.2, minimumBearingThickness: 0.12 };
const wall = (id, overrides = {}) => ({ id, tag: id, length: 4, thickness: 0.13, tributaryArea: 5, touchesSlab: true, ...overrides });
const byId = (rows) => Object.fromEntries(rows.map((row) => [row.id, row]));

test('infers roles from diaphragm contact, thickness and slab load', () => {
  const rows = byId(WallClassifier.classify([
    wall('M1'),
    wall('M2', { tributaryArea: 0 }),
    wall('C1', { touchesSlab: false, tributaryArea: 0 }),
    wall('T1', { thickness: 0.09 }),
    wall('M3', { length: 1.0 }),
  ], rules));
  assert.equal(rows.M1.role, 'load-bearing');
  assert.equal(rows.M1.countsForDensity, true);
  assert.equal(rows.M1.receivesSlabLoad, true);
  assert.equal(rows.M2.role, 'load-bearing');
  assert.equal(rows.M2.receivesSlabLoad, false);
  assert.equal(rows.C1.role, 'non-bearing');
  assert.equal(rows.C1.countsForDensity, false);
  assert.equal(rows.T1.role, 'partition');
  assert.equal(rows.M3.role, 'load-bearing');
  assert.equal(rows.M3.countsForDensity, false);
  assert.equal(rows.M1.source, 'inferred');
});

test('a declared role always wins over the inference', () => {
  const [row] = WallClassifier.classify([wall('M1', { declaredRole: 'partition' })], rules);
  assert.equal(row.role, 'partition');
  assert.equal(row.source, 'declared');
  assert.equal(row.countsForDensity, false);
});

test('geometry adapter measures walls and detects slab contact', () => {
  const ring = (x0, y0, x1, y1) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
  const tributary = {
    warnings: [],
    slabs: [{
      slabHandle: 'S', slabPolygon: ring(0, 0, 5, 4), slabArea: 20, assignedArea: 20, unassignedArea: 0, warnings: [],
      cells: [{ supportHandle: 'A', supportTag: 'M1', supportKind: 'wall', polygon: ring(0, 0, 5, 2), area: 10 }],
    }],
  };
  const inputs = byId(wallClassificationInputs([
    { handle: 'A', tag: 'M1', ring: ring(0, -0.15, 5, 0) },
    { handle: 'B', tag: 'M2', ring: ring(-0.15, 0, 0, 4) },
    { handle: 'C', tag: 'C1', ring: ring(8, 0, 12, 0.15) },
  ], tributary, { contactTolerance: 1e-3, declaredRoles: new Map([['M2', 'non-bearing']]) }));
  assert.equal(inputs.A.tributaryArea, 10);
  assert.equal(inputs.A.touchesSlab, true);
  assert.ok(Math.abs(inputs.A.length - 5) < 1e-12 && Math.abs(inputs.A.thickness - 0.15) < 1e-12);
  assert.equal(inputs.B.touchesSlab, true);
  assert.equal(inputs.B.tributaryArea, 0);
  assert.equal(inputs.B.declaredRole, 'non-bearing');
  assert.equal(inputs.C.touchesSlab, false);
});

test('rejects invalid rules and measurements', () => {
  assert.throws(() => WallClassifier.classify([], { minimumDensityLength: -1 }), RangeError);
  assert.throws(() => WallClassifier.classify([wall('M1', { length: Number.NaN })], rules), RangeError);
});


test('bearing thickness uses the same numerical boundary as verification without accepting a real shortfall',()=>{
 for(const scale of [1e-3,1,1000]){
  const rows=byId(WallClassifier.classify([
   wall('EDGE',{length:4*scale,thickness:0.12999938105667752*scale,tributaryArea:5*scale*scale}),
   wall('SHORT',{length:4*scale,thickness:.12999*scale,tributaryArea:5*scale*scale}),
  ],{minimumDensityLength:1.2*scale,minimumBearingThickness:.13*scale}));
  assert.equal(rows.EDGE.role,'load-bearing');assert.equal(rows.EDGE.countsForDensity,true);
  assert.equal(rows.SHORT.role,'partition');assert.equal(rows.SHORT.countsForDensity,false);
 }
});
