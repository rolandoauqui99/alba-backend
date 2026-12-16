import test from 'node:test';
import assert from 'node:assert/strict';
import { EtabsClient } from 'csi-ts';
import { SpatialWideColumnModelAssembler, CenterOfRigidityService, SeismicTorsionService } from '../dist/index.js';
import { placeSpatialModel } from '../dist/geometry/SpatialModelPlacement.js';
import { EtabsUserSeismicLoadWriter } from '../dist/strategies/etabs/EtabsUserSeismicLoadWriter.js';
import { wallActionsEnvelopeCsv } from '../dist/results/WallActionsCsv.js';
import { spatialSampleInput } from './fixture.mjs';

const base = () => new SpatialWideColumnModelAssembler().assemble(spatialSampleInput());
// The combinations the engineer defined: carried with the cases, those of a case not solved left out.
const combinations = [
  { id: 'ENVOLVENTE_X', type: 'absolute', design: 'x', terms: [{ caseId: 'SX', factor: 1 }, { caseId: 'TX', factor: 1 }, { caseId: 'SY', factor: 0.3 }] },
  { id: 'ENVOLVENTE_Y', type: 'absolute', design: 'y', terms: [{ caseId: 'SY', factor: 1 }, { caseId: 'TY', factor: 1 }, { caseId: 'SX', factor: 0.3 }] },
  { id: 'SX_SOLO', type: 'linear', terms: [{ caseId: 'SX', factor: 1 }] },
];
const options = { rigidity: { endCondition: 'cantilever' }, accidental: { enabled: true, ratio: 0.05 }, combinations };
function prepare() {
  const model = base();
  // Make natural torsion nonzero, independent of accidental moment.
  model.nodes = model.nodes.map(node => node.role === 'diaphragm-master' ? { ...node, x: node.x + 0.4, y: node.y + 0.7 } : node);
  const rigidity = CenterOfRigidityService.calculate(model, options.rigidity);
  return SeismicTorsionService.apply('2026', model, rigidity, options, { x: 'SX', y: 'SY' }, { x: 6, y: 4 });
}
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-10, `${actual} != ${expected}`);

for (const direction of ['x', 'y']) test(`F=10, static eccentricity=0.5 and accidental=0.1: the earthquake 5, its torsion apart 1, together 6 or 4 in ${direction.toUpperCase()}`, () => {
  const model = base();
  const cm = model.nodes.find(n => n.role === 'diaphragm-master' && n.levelId === 'N1');
  // Mz = dx*Fy - dy*Fx: choose the displacement giving positive natural torsion.
  if (direction === 'x') cm.y = 1.5;
  else cm.x = 3.5;
  const id = direction === 'x' ? 'SX' : 'SY';
  const load = model.loads.find(l => l.caseId === id && l.levelId === 'N1');
  load.fx = direction === 'x' ? 10 : 0; load.fy = direction === 'y' ? 10 : 0;
  const rigidity = CenterOfRigidityService.calculate(model, options.rigidity);
  const result = SeismicTorsionService.apply('2026', model, rigidity, { ...options, combinations: [] }, { x: 'SX', y: 'SY' }, { x: 2, y: 2 });
  const cr = rigidity.levels.find(l => l.levelId === 'N1').centerOfRigidity;
  // The earthquake at the centre of mass, its own torsion about CR only; the accidental moments in a case of their own.
  const torsionId = direction === 'x' ? 'TX' : 'TY';
  for (const [caseId, natural, accidental] of [[id, 5, 0], [torsionId, 0, 1]]) {
    const row = result.rows.find(r => r.caseId === caseId && r.levelId === 'N1');
    const assigned = result.model.loads.find(l => l.caseId === caseId && l.levelId === 'N1');
    near(row.naturalMoment, natural); near(row.accidentalMoment, accidental); near(row.totalMomentAtCR, natural + accidental);
    near((cm.x - cr.x) * assigned.fy - (cm.y - cr.y) * assigned.fx + assigned.mz, natural + accidental);
  }
  // Both together, one way and the other: 5 + 1 and 5 - 1, as the eccentricity at +e or -e.
  const at = caseId => result.rows.find(r => r.caseId === caseId && r.levelId === 'N1').totalMomentAtCR;
  near(at(id) + at(torsionId), 6); near(at(id) - at(torsionId), 4);
});

test('independent-wall rigidity includes bending and shear, uses selected As and explicit wall height', () => {
  const model = base();
  model.wallPiers = model.wallPiers.map(pier => ({ ...pier, section: { ...pier.section, bendingInertia: 2, effectiveShearArea: 99, analysisShearArea: 3,
    material: { ...pier.section.material, elasticModulus: 12, shearModulus: 6 } } }));
  const free = CenterOfRigidityService.calculate(model, { endCondition: 'cantilever' });
  const fixed = CenterOfRigidityService.calculate(model, { endCondition: 'fixed-fixed' });
  for (const wall of free.walls) near(wall.stiffness, 24 / 13);
  for (const wall of fixed.walls) near(wall.stiffness, 96 / 25);
  for (const floor of free.levels) { near(floor.centerOfRigidity.x, 3); near(floor.centerOfRigidity.y, 2); }
  const translated = placeSpatialModel(model, { sourceOrigin: { x: 0, y: 0, z: 0 }, origin: { x: 1000, y: -800, z: 12 } }).model;
  const shifted = CenterOfRigidityService.calculate(translated, { endCondition: 'cantilever' });
  near(shifted.levels[0].centerOfRigidity.x, 1003);
  near(shifted.levels[0].centerOfRigidity.y, -798);
  near(shifted.levels[0].deltaX, free.levels[0].deltaX);
  assert.throws(() => CenterOfRigidityService.calculate({ ...model, wallPiers: model.wallPiers.filter(p => p.direction === 'x') }, options.rigidity), /muros resistentes X e Y/);
});

test('the earthquake and its accidental torsion are cases apart; the demand of a direction adds them and 30% of the other', () => {
  const { model, rows, application } = prepare();
  // Four cases, each alone: the earthquake of each direction, and only the moments of its accidental eccentricity.
  assert.deepEqual(model.loadCaseIds, ['SX', 'TX', 'SY', 'TY']);
  assert.deepEqual(application.cases.map(item => item.kind), ['lateral', 'accidental-torsion', 'lateral', 'accidental-torsion']);
  // Nothing is combined by the program: the engineer's combinations are carried as they were given.
  assert.deepEqual(application.combinations, combinations);
  const load = id => model.loads.find(item => item.caseId === id && item.levelId === 'N1');
  near(load('SX').mz, 0); near(load('SY').mz, 0);
  near(load('TX').mz, 2); near(load('TX').fx, 0); near(load('TX').fy, 0);
  near(load('TY').mz, 3); near(load('TY').fx, 0); near(load('TY').fy, 0);
  const row = rows.find(row => row.caseId === 'TX' && row.levelId === 'N1');
  near(row.naturalMoment, 0); near(row.totalMomentAtCR, 2);
  assert.equal(rows.length, model.loadCaseIds.length * 3);
  const original = base(); const snapshot = JSON.stringify(original);
  const disabled = SeismicTorsionService.apply('2026', original, CenterOfRigidityService.calculate(original, options.rigidity),
    { ...options, accidental: { enabled: false, ratio: 0.05 } }, { x: 'SX', y: 'SY' }, { x: 6, y: 4 });
  assert.deepEqual(disabled.model.loadCaseIds, ['SX', 'SY']); assert.equal(JSON.stringify(original), snapshot);
  assert.deepEqual(disabled.application.combinations.map(item => item.id), ['SX_SOLO'], 'a combination of a torsion not solved is left out');
});

test('asymmetric stiffness shifts CR toward the stiffer Y wall and preserves X-wall weighting', () => {
  const model = base();
  model.wallPiers = model.wallPiers.map(pier => pier.wallId === 'MY-E' ? { ...pier, section: { ...pier.section,
    material: { ...pier.section.material, elasticModulus: 2 * pier.section.material.elasticModulus, shearModulus: 2 * pier.section.material.shearModulus } } } : pier);
  const rigidity = CenterOfRigidityService.calculate(model, options.rigidity);
  for (const floor of rigidity.levels) { near(floor.centerOfRigidity.x, (0.1 + 2 * 5.9) / 3); near(floor.centerOfRigidity.y, 2); }
});

test(`User Loads at the calculated centre of mass: explicit moments, no Mass Source, and the combinations as combos`, async () => {
  const prepared = prepare(); const calls = []; let written;
  const client = new EtabsClient({ request: async request => {
    calls.push(request);
    if (request.method === 'SetTableForEditingArray') written = request.parameters;
    if (request.method === 'GetTableForDisplayArray') return { fieldsKeysIncluded: written.FieldsKeysIncluded,
      numberRecords: written.NumberRecords, tableData: written.TableData };
    if (request.method === 'ApplyEditedTables') return { numFatalErrors: 0, numErrorMsgs: 0 };
    if (request.method === 'GetAutoSeismicCode') return { codeName: 'User Loads' };
  } });
  const diaphragms = new Map(prepared.model.floorConstraints.map(f => [f.levelId, `D_${f.levelId}`]));
  await new EtabsUserSeismicLoadWriter(client, { kind: 'table', tableVersion: 1 }, prepared.application).define(prepared.model, diaphragms);
  const table = calls.find(c => c.method === 'SetTableForEditingArray').parameters;
  assert.equal(table.NumberRecords, 12); // Four patterns, three floors.
  const fields = table.FieldsKeysIncluded;
  const rows = Array.from({ length: table.NumberRecords }, (_, i) => Object.fromEntries(fields.map((key, j) => [key, table.TableData[i * fields.length + j]])));
  for (const row of rows) {
    const expected = prepared.model.loads.find(load => load.caseId === row.Name && load.levelId === row.Story);
    assert.equal(row.LoadAtCM, 'No');
    near(Number(row.Mz), expected.mz);
    assert.equal(row.EccRatio, '0');
    const master = prepared.model.nodes.find(node => node.id === expected.nodeId);
    near(Number(row.X), master.x);
    near(Number(row.Y), master.y);
  }
  assert.equal(calls.filter(c => c.api === 'cLoadPatterns' && c.method === 'Add').length, 4);
  // No case is a sum of others: each combination is a combo of its type.
  assert.equal(calls.filter(c => c.api === 'cCaseStaticLinear' && c.method === 'SetLoads').length, 0);
  assert.deepEqual(calls.filter(c => c.api === 'cCombo' && c.method === 'Add').map(c => [c.parameters.Name, c.parameters.ComboType]),
    [['ENVOLVENTE_X', 2], ['ENVOLVENTE_Y', 2], ['SX_SOLO', 0]]);
  assert.ok(!calls.some(c => /MassSource|SetMass|Coefficient/i.test(c.method)));
});

test('wall envelope retains baseline increases and identifies independent governing cases', () => {
  const action = { wallId: 'M1X', levelId: 'N1', direction: 'x', station: 'bottom', axial: 0 };
  const csv = wallActionsEnvelopeCsv([{ engine: 'etabs', cases: [
    { caseId: 'SX', converged: true, wallActions: [{ ...action, shear: 10, moment: 40 }] },
    { caseId: 'SX_ACC_POS', converged: true, wallActions: [{ ...action, shear: 12, moment: 30 }] },
    { caseId: 'SX_ACC_NEG', converged: true, wallActions: [{ ...action, shear: 8, moment: 35 }] },
  ] }]);
  assert.match(csv, /12,SX_ACC_POS,40,SX,0,SX/);
});


test('rigidity uses each physical wall height, excludes slab thickness and rejects missing height', () => {
  const input = spatialSampleInput();
  const heights = [2.8, 3.4, 2.6];
  let elevation = 0;
  input.levels = input.levels.map((level, i) => ({ ...level, wallHeight: heights[i], elevation: elevation += heights[i] + 0.2 }));
  const model = new SpatialWideColumnModelAssembler().assemble(input);
  const result = CenterOfRigidityService.calculate(model, { endCondition: 'cantilever' });
  for (const wall of result.walls) {
    const h = heights[input.levels.findIndex(level => level.id === wall.levelId)];
    near(wall.height, h);
    near(wall.bendingFlexibility, h ** 3 / (3 * wall.e * wall.inertia));
    near(wall.shearFlexibility, h / (wall.g * wall.shearArea));
    const pier = model.wallPiers.find(p => p.wallId === wall.wallId && p.levelId === wall.levelId);
    const start = model.nodes.find(n => n.id === pier.startNodeId);
    const end = model.nodes.find(n => n.id === pier.endNodeId);
    near(end.z - start.z, h + 0.2);
  }
  delete model.wallPiers[0].wallHeight;
  assert.throws(() => CenterOfRigidityService.calculate(model, { endCondition: 'cantilever' }), /Configura wallHeight/);
});

test('only the cases the engineer runs, and each combination of what is run or made before it', () => {
  const model = base(), rigidity = CenterOfRigidityService.calculate(model, options.rigidity);
  const chained = [...combinations, { id: 'MAXIMA', type: 'envelope', terms: [{ caseId: 'ENVOLVENTE_X', factor: 1 }, { caseId: 'SX_SOLO', factor: 1 }] }];
  const staticCases = ['SX', 'TX', 'SY'].map(id => ({ id, patterns: [{ pattern: id, factor: 1 }] }))
    .concat([{ id: 'SX+TX', patterns: [{ pattern: 'SX', factor: 1 }, { pattern: 'TX', factor: -1 }] }, { id: 'NADA', patterns: [{ pattern: 'OTRO', factor: 1 }] }]);
  const result = SeismicTorsionService.apply('2026', model, rigidity, { ...options, combinations: chained, staticCases }, { x: 'SX', y: 'SY' }, { x: 6, y: 4 });
  assert.deepEqual(result.model.loadCaseIds, ['SX', 'TX', 'SY', 'SX+TX'], 'a case of a pattern that does not exist is left out');
  assert.deepEqual(result.application.cases.map(item => item.kind), ['lateral', 'accidental-torsion', 'lateral', 'combined']);
  // A case of several patterns: their loads at each point, added with their factors.
  const at = (id, levelId) => result.model.loads.find(load => load.caseId === id && load.levelId === levelId);
  near(at('SX+TX', 'N1').fx, at('SX', 'N1').fx); near(at('SX+TX', 'N1').mz, at('SX', 'N1').mz - at('TX', 'N1').mz);
  assert.equal(result.model.loads.filter(load => load.caseId === 'SX+TX').length, result.model.loads.filter(load => load.caseId === 'SX').length);
  assert.deepEqual(result.application.combinations.map(item => item.id), ['ENVOLVENTE_X', 'SX_SOLO', 'MAXIMA'], 'one of a case not run is left out');
});

test('the load patterns as given: each torsion one with its own eccentricity', () => {
  const model = base(), rigidity = CenterOfRigidityService.calculate(model, options.rigidity);
  const patterns = [{ id: 'SISMO_X', type: 'seismic', direction: 'x' }, { id: 'T5', type: 'torsion', direction: 'x', eccentricityRatio: 0.05 }, { id: 'T10', type: 'torsion', direction: 'x', eccentricityRatio: 0.1 }];
  const result = SeismicTorsionService.apply('2026', model, rigidity, { ...options, combinations: [], patterns }, { x: 'SX', y: 'SY' }, { x: 6, y: 4 });
  assert.deepEqual(result.model.loadCaseIds, ['SISMO_X', 'T5', 'T10']);
  const at = (id) => result.model.loads.find(load => load.caseId === id && load.levelId === 'N1');
  near(at('SISMO_X').fx, model.loads.find(load => load.caseId === 'SX' && load.levelId === 'N1').fx);
  // The plan across X is 4 m: e = 0.2 m at 5% and 0.4 m at 10%, the moment twice as much.
  near(at('T10').mz, 2 * at('T5').mz); near(at('T5').mz, at('SISMO_X').fx * 0.2);
  assert.deepEqual(result.levelDimensions.N1, { x: 6, y: 4 });
  assert.throws(() => SeismicTorsionService.apply('2026', model, rigidity, { ...options, patterns: [patterns[0], patterns[0]] }, { x: 'SX', y: 'SY' }, { x: 6, y: 4 }), /se repiten/);
});
