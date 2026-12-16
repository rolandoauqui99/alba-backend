import test from 'node:test';
import assert from 'node:assert/strict';
import { EtabsClient } from 'csi-ts';
import { SpatialWideColumnModelAssembler, Etabs3DStaticStrategy } from '../dist/index.js';
import { planEtabsPropertyNames } from '../dist/strategies/etabs/EtabsPropertyNaming.js';
import { etabsStrategyOptions } from '../dist/workflows/EtabsProjectConfiguration.js';
import { spatialSampleInput } from './fixture.mjs';

test('wall sections default to exact tags; custom names preserve exact spelling and distinct section variants', () => {
  const model = new SpatialWideColumnModelAssembler().assemble(spatialSampleInput());
  const defaults = planEtabsPropertyNames(model);
  assert.deepEqual([...defaults.materials.values()], ['ALBANILERIA', 'CONCRETO']);
  assert.equal(defaults.walls.get('MX-S-1'), 'MX-S-1');
  const tagged = { ...model, wallPiers: model.wallPiers.map(pier => ({ ...pier, wallId: `Muro ${pier.wallId} ñ` })) };
  assert.equal(planEtabsPropertyNames(tagged).walls.get('Muro MX-S-1 ñ'), 'Muro MX-S-1 ñ');
  assert.deepEqual([...defaults.lintels.values()], ['DINTEL_1']);
  assert.deepEqual([...defaults.soleras.values()], ['SOLERA_1']);
  const options = { materials: { masonry: 'Albanileria fm 65', concrete: 'Concreto fc 175' },
    sections: { walls: { 'MX-S-1': 'Seccion Sur 1' }, wallPrefix: 'MURO', lintels: 'DINTEL 20x40', soleras: 'SOLERA 13x20' } };
  const variants = { ...model, lintels: model.lintels.map((item, i) => i === 0 ? { ...item, width: 0.3 } : item) };
  const names = planEtabsPropertyNames(variants, options);
  assert.deepEqual([...names.materials.values()], ['Albanileria fm 65', 'Concreto fc 175']);
  assert.equal(names.walls.get('MX-S-1'), 'Seccion Sur 1');
  assert.equal(names.walls.get('MY-W'), 'MURO_MY-W');
  assert.deepEqual([...names.lintels.values()], ['DINTEL 20x40', 'DINTEL 20x40_2']);
  assert.deepEqual([...names.soleras.values()], ['SOLERA 13x20']);
});

test('duplicate/empty names and unknown wall tags abort before NewBlank or other RPCs', async () => {
  const model = new SpatialWideColumnModelAssembler().assemble(spatialSampleInput());
  for (const names of [
    { materials: { masonry: 'MATERIAL', concrete: 'material' } },
    { sections: { lintels: 'SECCION', soleras: 'SECCION' } },
    { sections: { walls: { 'MX-S-1': 'MURO', 'MY-W': 'MURO' } } },
    { sections: { walls: { NO_EXISTE: 'Nombre' } } },
    { materials: { concrete: '' } },
  ]) {
    const calls = [];
    const client = new EtabsClient({ request: async request => { calls.push(request); } });
    await assert.rejects(new Etabs3DStaticStrategy(client, { names }).createModel(model), /nombre|tag/);
    assert.deepEqual(calls, []);
  }
});

test('custom material/section names reach ETABS definitions and frame assignments consistently', async () => {
  const model = new SpatialWideColumnModelAssembler().assemble(spatialSampleInput());
  const calls = []; const beams = new Set();
  const client = new EtabsClient({ request: async message => {
    calls.push(message);
    if (message.api === 'cPropMaterial' && message.method === 'GetNameList') return { myName: ['REBAR_DEFAULT'] };
    if (message.api === 'cPropRebar' && message.method === 'GetNameList') return { myName: ['#3', '#4'] };
    if (message.method === 'SetRebarBeam') beams.add(message.parameters.Name);
    if (message.method === 'GetTypeRebar') return { myType: beams.has(message.parameters.Name) ? 2 : 1 };
    if (message.method === 'AddCartesian' || (message.api === 'cFrameObj' && message.method === 'AddByPoint')) return { name: message.parameters.UserName };
  } });
  await new Etabs3DStaticStrategy(client, { names: { materials: { masonry: 'Mi albanileria', concrete: 'Mi concreto' },
    sections: { walls: { 'MX-S-1': 'Mi muro' }, lintels: 'Mi dintel', soleras: 'Mi solera' } } }).createModel(model);
  assert.deepEqual(calls.filter(c => c.method === 'SetMaterial').map(c => c.parameters.Name), ['Mi albanileria', 'Mi concreto']);
  const rectangles = calls.filter(c => c.method === 'SetRectangle');
  assert.deepEqual(rectangles.map(c => c.parameters.Name), ['Mi dintel', 'Mi solera']);
  assert.ok(rectangles.every(c => c.parameters.MatProp === 'Mi concreto'));
  assert.ok(calls.some(c => c.method === 'SetGeneral' && c.parameters.Name === 'Mi muro' && c.parameters.MatProp === 'Mi albanileria'));
  assert.ok(calls.some(c => c.method === 'AddByPoint' && c.parameters.PropName === 'Mi muro'));
});

test('grouped project configuration adapts results, modeling, appearance and naming independently', () => {
  const options = etabsStrategyOptions({ results: { detailed: true }, modeling: { rigidArmMode: 'end-offsets' },
    grid: false, appearance: { displayUnits: { force: 'tf', length: 'm' }, colors: { walls: 'yellow', lintels: 'blue', soleras: 'green' } },
    names: { materials: { concrete: 'Concreto' } } });
  assert.equal(options.detailedResults, true);
  assert.equal(options.rigidArmMode, 'end-offsets');
  assert.equal(options.grid, false);
  assert.equal(options.wallColor, 'yellow');
  assert.equal(options.names.materials.concrete, 'Concreto');
});
