import test from 'node:test';
import assert from 'node:assert/strict';
import { EtabsClient } from 'csi-ts';
import { SpatialWideColumnModelAssembler, Etabs3DStaticStrategy } from '../dist/index.js';
import { spatialSampleInput, material } from './fixture.mjs';

/** The model of the sill tests: a lower sill between MX-S-1 and MX-S-2, one link toward +X and the other toward -X. */
function sillModel() {
  const base = spatialSampleInput();
  const concrete = { ...material, elasticModulus: material.elasticModulus * 10, shearModulus: material.shearModulus * 10, compressiveStrength: 21000 };
  return new SpatialWideColumnModelAssembler().assemble({ ...base, lintels: base.lintels.map((frame) => ({ ...frame, material: concrete })),
    slabThickness: 0.2, solera: { width: 0.2, depth: 0.2, material: concrete, stiffnessFactor: 1e4 },
    sills: [{ id: 'A1:N1', tag: 'A1', levelId: 'N1', direction: 'x', wallAId: 'MX-S-1', wallBId: 'MX-S-2', startFace: { x: 2, y: 0.1 }, endFace: { x: 4, y: 0.1 }, width: 0.2, depth: 1, height: 1, material }] });
}

/** As ETABS keeps frames: along +X, +Y or upward, whatever way they were drawn (seen in ETABS 21.2). */
function etabs() {
  const points = new Map(), frames = new Map(), releases = new Map();
  const value = (parameters, pattern) => parameters[Object.keys(parameters).find((key) => pattern.test(key))];
  const transport = { async request(message) {
    const p = message.parameters ?? {};
    if (message.method === 'AddCartesian') { points.set(p.UserName, { x: p.X ?? p.x, y: p.Y ?? p.y, z: p.Z ?? p.z }); return { name: p.UserName }; }
    if (message.api === 'cFrameObj' && message.method === 'AddByPoint') {
      const a = value(p, /^point1$/i), b = value(p, /^point2$/i), pa = points.get(a), pb = points.get(b);
      const forward = pb.z - pa.z > 1e-9 || (Math.abs(pb.z - pa.z) <= 1e-9 && (pb.x - pa.x > 1e-9 || (Math.abs(pb.x - pa.x) <= 1e-9 && pb.y - pa.y > 0)));
      frames.set(p.UserName, forward ? [a, b] : [b, a]);
      return { name: p.UserName };
    }
    if (message.api === 'cFrameObj' && message.method === 'GetPoints') { const [point1, point2] = frames.get(value(p, /^name$/i)); return { point1, point2 }; }
    if (message.api === 'cFrameObj' && message.method === 'SetReleases') { releases.set(value(p, /^name$/i), { i: value(p, /^ii$/i), j: value(p, /^jj$/i) }); return undefined; }
    if (message.api === 'cPropMaterial' && message.method === 'GetNameList') return { numberNames: 1, myName: ['REBAR_DEFAULT'] };
    if (message.api === 'cPropRebar' && message.method === 'GetNameList') return { numberNames: 2, myName: ['#3', '#4'] };
    if (message.method === 'GetTypeRebar') return { myType: String(value(p, /^name$/i)).startsWith('SOLERA') ? 2 : 1 };
    return undefined;
  } };
  return { client: new EtabsClient(transport), points, frames, releases };
}

test('a sill is hinged at each wall face in ETABS, though ETABS keeps the link toward -X the other way round', async () => {
  const model = sillModel(), { client, points, frames, releases } = etabs();
  await new Etabs3DStaticStrategy(client, { savePath: 'C:\models\ALBA.edb' }).createModel(model);
  for (const side of ['A', 'B']) {
    const name = `SILL_A1_N1_LINK_${side}`, [i, j] = frames.get(name), released = releases.get(name);
    // The face is where the link meets the jamb; the hinge must be at that end, whichever ETABS keeps first.
    const face = `SILL_A1_N1_FACE_${side}`;
    assert.ok(points.has(face));
    assert.deepEqual([released.i[5], released.j[5]], [i === face, j === face], side);
  }
  const [i] = frames.get('SILL_A1_N1_LINK_B');
  assert.notEqual(i, 'SILL_A1_N1_FACE_B', 'the -X link is kept reversed, as ETABS does');
});

test('the stations of a frame ETABS keeps reversed are read back as the model draws it', async () => {
  const { stationsAsDrawn } = await import('../../csi-engine/dist/strategies/etabs/EtabsDetailedResultsReader.js');
  // As ETABS reported the -X link of the sill: from its own start, the sill's centre, to the wall face where the hinge is.
  const row = (station, m3) => ({ frameId: 'L', etabsName: 'L', kind: 'sill', levelId: 'N1', wallId: '', element: 'L', station, elementStation: station,
    stepType: "", step: 0, p: -9.07, v2: -9.41, v3: 0.5, t: 0.2, m2: 0.3, m3 });
  const rows = [row(0, -9.41), row(0.5, -4.705), row(1, 0)];
  stationsAsDrawn(rows);
  rows.sort((a, b) => a.station - b.station);
  assert.deepEqual(rows.map((r) => [r.station, r.m3]), [[0, 0], [0.5, -4.705], [1, -9.41]], 'measured from the model start, the face');
  assert.ok(rows.every((r) => r.v2 === 9.41 && r.m2 === -0.3 && r.p === -9.07 && r.v3 === 0.5 && r.t === 0.2));
  assert.ok(Math.abs((rows[2].m3 - rows[0].m3) / (rows[2].station - rows[0].station) + rows[0].v2) < 1e-12, 'dM3/ds = -V2 still holds');
});
