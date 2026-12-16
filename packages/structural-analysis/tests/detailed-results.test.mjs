import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SpatialWideColumnModelAssembler, StructuralModelUnits, StructuralResultUnits, exportEtabsResultsCsv } from '../dist/index.js';
import { readEtabsDetailedResults } from '../dist/strategies/etabs/EtabsDetailedResultsReader.js';
import { clearEtabsReports } from '../dist/results/EtabsResultsCsvExporter.js';
import { spatialSampleInput } from './fixture.mjs';

async function detailedFixture(model = new SpatialWideColumnModelAssembler().assemble(spatialSampleInput())) {
  const nodes = new Map(model.nodes.map(n => [n.id, n]));
  const points = new Map(model.nodes.map(n => [n.id, n.id]));
  const frames = new Map([...model.wallPiers, ...model.lintels, ...model.rigidArms, ...model.sillFrames ?? []].map(f => [f.id, f.id]));
  const jointCalls = []; const frameCalls = [];
  const joint = name => {
    const n = nodes.get(name);
    // Rigid-floor translation and rotation; different master XY does not alter the wall drift reference.
    return { loadCase: ['SX'], u1: [n.z * (0.001 - n.y * 0.0001)], u2: [n.z * (0.002 + n.x * 0.0001)], u3: [0],
      r1: [0], r2: [0], r3: [n.z * 0.0001] };
  };
  const frame = name => ({ loadCase: ['SX', 'SX', 'SX'], objSta: [3, 0, 1.5], elmSta: [3, 0, 1.5],
    elm: [name, name, name], stepType: ['', '', ''], stepNum: [0, 0, 0],
    p: [-2, -2, -2], v2: [-8, -8, -8], v3: [4, 4, 4], t: [1, 1, 1], m2: [5, -6, -1], m3: [-10, 14, 2] });
  const client = { analysisResults: {
    jointDispl: async name => { jointCalls.push(name); return joint(name); },
    jointReact: async () => ({ loadCase: ['SX'], f1: [-8], f2: [4], f3: [-2], m1: [-6], m2: [14], m3: [1] }),
    frameForce: async name => { frameCalls.push(name); return frame(name); },
  } };
  const jointCache = new Map(model.floorConstraints.map(f => [f.masterNodeId, joint(f.masterNodeId)]));
  const frameCache = new Map(model.wallPiers.map(f => [f.id, frame(f.id)]));
  const base = { fX: [-48], fY: [24], fZ: [-12], mX: [-36], paramMy: [84], mZ: [6], gX: 0, gY: 0, gZ: 0 };
  const details = await readEtabsDetailedResults(client, model, 'SX', points, frames, jointCache, frameCache, base, 0);
  return { model, details, jointCalls, frameCalls, client, points, frames, jointCache, frameCache, base };
}

test('detailed reader reuses wall/master RPCs, retains signed stations, and computes drifts at the same wall axis', async () => {
  const { model, details: d, jointCalls, frameCalls } = await detailedFixture();
  assert.equal(d.frameStations.length, (model.wallPiers.length + model.lintels.length + model.rigidArms.length) * 3);
  assert.ok(!jointCalls.some(id => id.startsWith('MASTER:')));
  assert.ok(!frameCalls.some(id => id.startsWith('PIER:')));
  assert.deepEqual(d.frameStations.filter(r => r.frameId === model.wallPiers[0].id).map(r => r.station), [0, 1.5, 3]);
  assert.equal(d.frameStations[0].v2, -8);
  assert.equal(d.frameStations[0].m3, 14);
  const node = model.nodes.find(n => n.id === model.wallPiers[0].startNodeId);
  const drift = d.drifts[0];
  assert.ok(Math.abs(drift.driftX - (0.001 - node.y * 0.0001)) < 1e-12);
  assert.ok(Math.abs(drift.driftY - (0.002 + node.x * 0.0001)) < 1e-12);
  assert.equal(d.supportReactions.length, model.fixedNodeIds.length);
  assert.equal(d.storySections[0].fx, -48); // signed, not sum of magnitudes.
  assert.equal(d.storySections[0].fy, 24);
});

test('lower sill keeps full-story drift height and contributes to the base story resultant', async () => {
  const input = spatialSampleInput();
  input.sills = [{ id: 'A1:N1', tag: 'A1', levelId: 'N1', direction: 'x', wallAId: 'MX-S-1', wallBId: 'MX-S-2',
    startFace: { x: 2, y: 0.1 }, endFace: { x: 4, y: 0.1 }, width: 0.2, depth: 1, height: 1, material: input.walls[0].material }];
  const model = new SpatialWideColumnModelAssembler().assemble(input);
  const { details } = await detailedFixture(model);
  assert.equal(details.drifts.find(row => row.wallId === 'MX-S-1' && row.levelId === 'N1').height, 3);
  assert.equal(details.storySections.find(row => row.levelId === 'N1').fx, -56);
  assert.equal(details.storySections.find(row => row.levelId === 'N2').fx, -48);
  assert.equal(details.supportReactions.length, 7);
  assert.ok(details.frameStations.some(row => row.kind === 'sill'));
});

test('detailed result conversions preserve signs, radians and dimensionless drifts, and write readable grouped CSVs', async () => {
  const { details } = await detailedFixture();
  const raw = { engine: 'etabs', modelId: 'M', diagnostics: [], cases: [{ caseId: 'SX', converged: true,
    equilibriumError: 0, levels: [], wallActions: [], appliedResultant: { fx: 48, fy: -24, mz: -6 },
    baseReaction: { fx: 48, fy: -24, mz: -6 }, details }] };
  const units = new StructuralModelUnits({ force: 'tf', length: 'cm' });
  const converted = new StructuralResultUnits(units).analysis(raw);
  const d = converted.cases[0].details;
  assert.equal(d.frameStations[1].station, 150);
  assert.equal(d.frameStations[0].v2, units.fromForce(-8));
  assert.equal(d.frameStations[0].m3, units.fromMoment(14));
  assert.equal(d.drifts[0].driftX, details.drifts[0].driftX);
  assert.equal(d.drifts[0].height, 300);
  assert.equal(d.nodes[1].rz, details.nodes[1].rz);
  assert.equal(details.frameStations[1].station, 1.5); // no mutation.
  const directory = await mkdtemp(join(tmpdir(), 'alba-details-'));
  try {
    const files = await exportEtabsResultsCsv({...converted,engine:'sap2000'}, { outputDirectory: directory, id: 'M', labels: units.labels });
    assert.equal(Object.keys(files).length, 5);
    assert.equal(files['06-reacciones-globales.csv'],join(directory,'06-reacciones-globales.csv'));
    assert.match(await readFile(files['06-reacciones-globales.csv'],'utf8'),/,-/);
    assert.match(await readFile(files['04-derivas-maximas-pisos.csv'], 'utf8'), /muro_deriva_max_x/);
    assert.match(await readFile(files['LEEME.txt'], 'utf8'), /REPORTES SAP2000/);
    await clearEtabsReports(directory);
    await assert.rejects(readFile(files['06-reacciones-globales.csv']), { code: 'ENOENT' });
    const essential=await exportEtabsResultsCsv(converted,{outputDirectory:directory,id:'M',labels:units.labels});
    assert.deepEqual(Object.keys(essential),['01-desplazamientos-pisos.csv','04-derivas-maximas-pisos.csv','06-reacciones-globales.csv','07-resultantes-entrepiso.csv','LEEME.txt']);
    assert.deepEqual(Object.keys(files),Object.keys(essential));
    await assert.rejects(readFile(join(directory,'08-muros-extremos.csv')),{code:'ENOENT'});
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('missing or non-finite detailed ETABS output is rejected instead of silently written', async () => {
  const fixture = await detailedFixture();
  fixture.client.analysisResults.jointReact = async () => ({ loadCase: [] });
  await assert.rejects(readEtabsDetailedResults(fixture.client, fixture.model, 'SX', fixture.points, fixture.frames,
    fixture.jointCache, fixture.frameCache, fixture.base, 0), /No support reaction/);
  await assert.rejects(exportEtabsResultsCsv({ engine: 'etabs', cases: [{ converged: false }] },
    { outputDirectory: 'unused', id: 'M', labels: { force: 'kN', length: 'm', moment: 'kN-m' } }), /converged/);
});
