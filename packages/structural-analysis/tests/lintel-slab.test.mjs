import { everyLintel } from './lintel-depths.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { EtabsClient } from 'csi-ts';
import { inspectNativeBackend } from 'opensees-ts';
import { lintelSlabSection } from '@app-alba/structural-core/geometry/LintelSlabSection';
import { SpatialWideColumnModelAssembler, Etabs3DStaticStrategy, OpenSees3DStaticStrategy } from '../dist/index.js';
import { spatialSampleInput } from './fixture.mjs';

const backend = inspectNativeBackend();

test('a lintel with its collaborating slab: a T inside, an L on the edge, its rectangle where there is no slab', () => {
  // 0.13 × 0.40 lintel, 0.12 slab, 4 thicknesses (0.48 m) per side, as San Bartolomé and Hernández Pinedo take it.
  const rectangle = 0.13 * 0.4 ** 3 / 12;
  const t = lintelSlabSection(0.13, 0.4, { perSide: 4, sides: [0.12, 0.12] }, 'D1');
  const l = lintelSlabSection(0.13, 0.4, { perSide: 4, sides: [0, 0.12] }, 'D2');
  assert.equal(lintelSlabSection(0.13, 0.4, { perSide: 4, sides: [0, 0] }, 'D3'), undefined);
  assert.ok(Math.abs(t.area - (0.13 * 0.4 + 2 * 0.48 * 0.12)) < 1e-9);
  assert.ok(Math.abs(l.area - (0.13 * 0.4 + 0.48 * 0.12)) < 1e-9);
  assert.ok(t.i33 / rectangle > 2.0 && t.i33 / rectangle < 2.4, `T: ${t.i33 / rectangle}`);
  assert.ok(l.i33 / rectangle > 1.7 && l.i33 / rectangle < 2.1, `L: ${l.i33 / rectangle}`);
  // A flat lintel, no deeper than the slab, has no flange below its own depth.
  const flat = lintelSlabSection(0.13, 0.12, { perSide: 4, sides: [0.2, 0] }, 'D4');
  assert.ok(Math.abs(flat.area - (0.13 + 0.48) * 0.12) < 1e-9);
});

const coupled = (perSide) => {
  const input = spatialSampleInput();
  const lintels = input.lintels.map((lintel) => ({ ...lintel, ...(perSide ? { equivalentSection: lintelSlabSection(lintel.width, lintel.depth, { perSide, sides: [0.12, 0.12] }, lintel.id) } : {}) }));
  return new SpatialWideColumnModelAssembler().assemble({ ...input, lintels });
};

test('the model keeps the section of a lintel with its slab', () => {
  const model = coupled(4);
  assert.ok(model.lintels.every((lintel) => lintel.equivalentSection && !lintel.role), 'a lintel, not a sill');
  // Given the slab beside it, the model makes the section itself, and keeps what it made it from.
  const input = spatialSampleInput(), slab = { perSide: 4, sides: [0, 0.12] };
  const made = new SpatialWideColumnModelAssembler().assemble({ ...input, lintels: input.lintels.map((lintel) => ({ ...lintel, slab })) });
  assert.ok(made.lintels.every((lintel) => lintel.slab === slab && lintel.equivalentSection.area > lintel.width * lintel.depth));
});

test('one outline gives both the section the engines take and the one drawn', async () => {
  const { lintelShape, horizontalFrameSection } = await import('@app-alba/structural-core/geometry/LintelSlabSection');
  assert.equal(lintelShape(0.13, 0.4, undefined, 'D').kind, 'rectangle');
  assert.equal(lintelShape(0.13, 0.4, { perSide: 4, sides: [0.12, 0] }, 'D').kind, 'L');
  const t = lintelShape(0.13, 0.4, { perSide: 4, sides: [0.12, 0.12] }, 'D');
  assert.equal(t.kind, 'T');
  assert.deepEqual(horizontalFrameSection(t.ring, 'Dintel D'), lintelSlabSection(0.13, 0.4, { perSide: 4, sides: [0.12, 0.12] }, 'D'));
});

test('OpenSees: a lintel with its slab couples its walls more, and the building is stiffer', { skip: backend.available ? false : backend.reason }, async () => {
  const alone = await new OpenSees3DStaticStrategy().analyze(coupled(0));
  const slab = await new OpenSees3DStaticStrategy().analyze(coupled(4));
  const roof = (result) => result.cases.find((item) => item.caseId === 'SX').levels.at(-1).ux;
  assert.ok(slab.cases.every((item) => item.converged));
  assert.ok(roof(slab) < roof(alone), `${roof(slab)} < ${roof(alone)}`);
});

test('ETABS defines the lintel with its slab as a general section of the lintel concrete', async () => {
  const requests = [];
  const transport = { async request(message) {
    requests.push(message);
    const p = message.parameters ?? {};
    if (message.method === 'AddCartesian' || (message.api === 'cFrameObj' && message.method === 'AddByPoint')) return { name: p.UserName };
    if (message.api === 'cPropMaterial' && message.method === 'GetNameList') return { numberNames: 1, myName: ['REBAR_DEFAULT'] };
    if (message.api === 'cPropRebar' && message.method === 'GetNameList') return { numberNames: 2, myName: ['#3', '#4'] };
    if (message.method === 'GetTypeRebar') return { myType: String(p.Name).startsWith('SOLERA') ? 2 : 1 };
    return undefined;
  } };
  await new Etabs3DStaticStrategy(new EtabsClient(transport), { savePath: 'C:\models\ALBA.edb' }).createModel(coupled(4));
  const general = requests.filter((item) => item.api === 'cPropFrame' && item.method === 'SetGeneral' && /Dintel con losa colaborante/.test(JSON.stringify(item.parameters)));
  assert.ok(general.length > 0, 'a general section for the lintel with its slab');
  const concrete = requests.find((item) => item.api === 'cPropMaterial' && item.method === 'SetMaterial' && item.parameters.MatType === 'Concrete')?.parameters.Name;
  assert.ok(general.every((item) => Object.values(item.parameters).includes(concrete)), 'made of the lintel concrete');
});

test('the plan tells a T from an L: slab on both sides of a lintel inside, on one side of a lintel on the edge', async () => {
  const { AutoCadSpatialModelSource } = await import('../dist/index.js');
  const material = { elasticModulus: 2e6, shearModulus: 8e5, poissonRatio: 0.25, compressiveStrength: 21000 };
  const geometry = (handle, x0, x1, y0, y1) => ({ handle, type: 'Polyline', closed: true, length: 0, area: (x1 - x0) * (y1 - y0), points: [
    { x: x0, y: y0, z: 0 }, { x: x1, y: y0, z: 0 }, { x: x1, y: y1, z: 0 }, { x: x0, y: y1, z: 0 }] });
  const selector = (items) => ({ resolve: async () => items });
  const ring = (x0, x1, y0, y1) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
  const load = (slabs) => AutoCadSpatialModelSource.load({ getTagsByHandles: async () => ({}) }, {
    id: 'lintel-slab', sources: { wallsX: selector([geometry('X1', 0, 2, 0, 0.13), geometry('X2', 3, 5, 0, 0.13)]), wallsY: selector([geometry('Y1', 0, 0.13, 1, 4)]),
      lintels: selector([geometry('D1', 2, 3, 0, 0.13)]) },
    levels: [{ id: 'N1', elevation: 3, centerOfMass: { x: 2.5, y: 2 } }], loadCases: [{ id: 'SX', levelLoads: [{ levelId: 'N1', fx: 10, fy: 0 }] }],
    wallMaterial: material, lintelMaterial: material, lintelDepths: everyLintel(0.4), lintelSlab: { perSide: 4, slabs } });
  // The slab found beside the lintel, and the section the model makes of it.
  const section = async (slabs) => { const { input } = await load(slabs), lintel = input.lintels[0];
    return lintel.slab ? lintelSlabSection(lintel.width, lintel.depth, lintel.slab, lintel.id) : undefined; };
  const inside = await section([{ ring: ring(0, 5, -3, 0.065), thickness: 0.12 }, { ring: ring(0, 5, 0.065, 3), thickness: 0.12 }]);
  const edge = await section([{ ring: ring(0, 5, 0.065, 3), thickness: 0.12 }]);
  assert.ok(Math.abs(inside.area - (0.13 * 0.4 + 2 * 0.48 * 0.12)) < 1e-9, 'T');
  assert.ok(Math.abs(edge.area - (0.13 * 0.4 + 0.48 * 0.12)) < 1e-9, 'L');
  assert.equal(await section([]), undefined, 'its rectangle where there is no slab');
});
