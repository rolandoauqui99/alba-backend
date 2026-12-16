import test from 'node:test';
import assert from 'node:assert/strict';
import { EtabsClient } from 'csi-ts';
import { SpatialWideColumnModelAssembler, Etabs3DStaticStrategy } from '../dist/index.js';
import { EtabsGroupWriter, prepareEtabsGroups } from '../dist/strategies/etabs/EtabsGroupWriter.js';
import { etabsStrategyOptions } from '../dist/workflows/EtabsProjectConfiguration.js';
import { spatialSampleInput } from './fixture.mjs';

const model = new SpatialWideColumnModelAssembler().assemble(spatialSampleInput());
const groups = {
  categories: { walls: { name: 'MUROS' }, wallsX: { name: 'MUROS_X' }, wallsY: { name: 'MUROS_Y' },
    lintels: { name: 'DINTELES' }, soleras: { name: 'SOLERAS', color: 'blue' } },
  byLevel: { name: 'PISO_{level}' }, byWall: { name: 'MURO_{tag}' },
  custom: [{ name: 'SUR_N2', select: { categories: ['walls'], levels: ['N2'], wallTags: ['MX-S-1', 'MX-S-2'] } }],
};

test('groups overlap by category, level and tag; custom criteria intersect', () => {
  const planned = new Map(prepareEtabsGroups(model, groups).map(group => [group.name, group.frameIds]));
  assert.equal(planned.get('MUROS').length, model.wallPiers.length);
  assert.deepEqual(planned.get('MUROS_X'), model.wallPiers.filter(p => p.direction === 'x').map(p => p.id));
  assert.deepEqual(planned.get('MUROS_Y'), model.wallPiers.filter(p => p.direction === 'y').map(p => p.id));
  assert.equal(planned.get('DINTELES').length, model.lintels.length);
  assert.equal(planned.get('SOLERAS').length, model.rigidArms.length);
  assert.deepEqual(planned.get('PISO_N2'), [...model.wallPiers, ...model.lintels, ...model.rigidArms].filter(p => p.levelId === 'N2').map(p => p.id));
  assert.deepEqual(planned.get('MURO_MX-S-1'), model.wallPiers.filter(p => p.wallId === 'MX-S-1').map(p => p.id));
  assert.deepEqual(planned.get('SUR_N2'), model.wallPiers.filter(p => p.levelId === 'N2' && ['MX-S-1', 'MX-S-2'].includes(p.wallId)).map(p => p.id));
  assert.deepEqual(prepareEtabsGroups(model, false), []);
  assert.deepEqual(prepareEtabsGroups(model, undefined), []);
  assert.equal(etabsStrategyOptions({ groups }).groups, groups);
});

test('end-offsets omit solera groups and soleras from level groups', () => {
  const planned = prepareEtabsGroups(model, groups, false);
  assert.ok(!planned.some(group => group.name === 'SOLERAS'));
  const arms = new Set(model.rigidArms.map(frame => frame.id));
  assert.ok(planned.every(group => group.frameIds.every(id => !arms.has(id))));
});

for (const rigidArmMode of ['stiffness', 'end-offsets']) test(`centroid connections omit microscopic arms and their SOLERAS assignments (${rigidArmMode})`, async () => {
  const section = (x0, x1) => [{ x: x0, y: 0 }, { x: x1, y: 0 }, { x: x1, y: 4 }, { x: x0, y: 4 }];
  const material = spatialSampleInput().walls[0].material;
  const input = { id: 'microscopic-arms', walls: [
    { id: 'LEFT', direction: 'y', sectionPolygon: section(0, 0.2), material },
    { id: 'RIGHT', direction: 'y', sectionPolygon: section(2, 2.2), material },
    { id: 'X', direction: 'x', sectionPolygon: [{ x: 0, y: 5 }, { x: 2, y: 5 }, { x: 2, y: 5.2 }, { x: 0, y: 5.2 }], material },
  ], lintels: [{ id: 'D1', levelId: 'N1', direction: 'x', wallAId: 'LEFT', wallBId: 'RIGHT',
    startFace: { x: 0.2, y: 2 + 1.2e-7 }, endFace: { x: 2, y: 2 + 3.1e-7 }, width: 0.2, depth: 0.4, material }],
    levels: [{ id: 'N1', elevation: 3, centerOfMass: { x: 1, y: 2 } }], loadCases: [] };
  const direct = new SpatialWideColumnModelAssembler().assemble(input);
  assert.equal(direct.rigidArms.length, 0);
  assert.equal(direct.lintels[0].startArmId, undefined);
  assert.equal(direct.lintels[0].endArmId, undefined);
  assert.equal(direct.nodes.find(node => node.id === direct.lintels[0].startNodeId).wallId, 'LEFT');
  assert.equal(direct.nodes.find(node => node.id === direct.lintels[0].endNodeId).wallId, 'RIGHT');
  assert.ok(!prepareEtabsGroups(direct, { categories: groups.categories }).some(group => group.name === 'SOLERAS'));
  const calls = [];
  const client = new EtabsClient({ request: async message => {
    calls.push(message);
    if (message.api === 'cPropMaterial' && message.method === 'GetNameList') return { myName: ['REBAR'] };
    if (message.api === 'cPropRebar' && message.method === 'GetNameList') return { myName: ['#3', '#4'] };
    if (message.method === 'GetTypeRebar') return { myType: 1 };
    if (message.method === 'AddCartesian' || message.method === 'AddByPoint') return { name: message.parameters.UserName };
  } });
  await new Etabs3DStaticStrategy(client, { rigidArmMode, groups: { categories: { soleras: { name: 'SOLERAS' } } } }).createModel(direct);
  assert.equal(calls.filter(call => call.api === 'cFrameObj' && call.method === 'AddByPoint').length, 4);
  assert.ok(!calls.some(call => call.api === 'cGroup'));
});

test('invalid groups fail before any model mutation', async () => {
  for (const invalid of [
    { categories: { walls: { name: 'ALL' } } },
    { categories: { walls: { name: ' MUROS' } } },
    { categories: { walls: { name: 'MUROS' }, wallsX: { name: 'muros' } } },
    { byLevel: { name: 'PISO' } }, { byWall: { name: 'MURO' } },
    { custom: [{ name: 'X', select: { levels: ['DESCONOCIDO'] } }] },
    { custom: [{ name: 'X', select: { wallTags: ['DESCONOCIDO'] } }] },
    { custom: [{ name: 'X', select: { categories: [] } }] },
  ]) {
    const calls = [];
    const client = new EtabsClient({ request: async request => { calls.push(request); } });
    await assert.rejects(new Etabs3DStaticStrategy(client, { groups: invalid }).createModel(model));
    assert.deepEqual(calls, []);
  }
});

for (const rigidArmMode of ['stiffness', 'end-offsets']) {
  test(`strategy assigns actual frame names and verifies selection groups (${rigidArmMode})`, async () => {
    const calls = []; const assignments = new Map(); const beams = new Set();
    const client = new EtabsClient({ request: async request => {
      calls.push(request);
      const { api, method, parameters: p } = request;
      if (api === 'cPropMaterial' && method === 'GetNameList') return { myName: ['REBAR_DEFAULT'] };
      if (api === 'cPropRebar' && method === 'GetNameList') return { myName: ['#3', '#4'] };
      if (method === 'SetRebarBeam') beams.add(p.Name);
      if (method === 'GetTypeRebar') return { myType: beams.has(p.Name) ? 2 : 1 };
      if (method === 'AddCartesian' || (api === 'cFrameObj' && method === 'AddByPoint')) return { name: `ACTUAL_${p.UserName}` };
      if (api === 'cGroup' && method === 'SetGroup') assignments.set(p.Name, []);
      if (api === 'cFrameObj' && method === 'SetGroupAssign') assignments.get(p.GroupName).push(p.Name);
      if (api === 'cGroup' && method === 'GetAssignments') {
        const names = assignments.get(p.Name);
        return { numberItems: names.length, objectType: names.map(() => 2), objectName: names };
      }
    } });
    await new Etabs3DStaticStrategy(client, { groups, rigidArmMode }).createModel(model);
    const planned = prepareEtabsGroups(model, groups, rigidArmMode === 'stiffness');
    assert.equal(assignments.size, planned.length);
    for (const group of planned) assert.equal(assignments.get(group.name).length, group.frameIds.length);
    assert.ok([...assignments.values()].flat().every(name => name.startsWith('ACTUAL_')));
    for (const request of calls.filter(c => c.api === 'cGroup' && c.method === 'SetGroup')) {
      assert.equal(request.parameters.SpecifiedForSelection, true);
      assert.ok(Object.entries(request.parameters).filter(([key]) => key.startsWith('SpecifiedFor') && key !== 'SpecifiedForSelection').every(([, value]) => value === false));
    }
    assert.ok(calls.filter(c => c.method === 'SetGroupAssign').every(c => c.parameters.Remove === false && c.parameters.ItemType === 'Objects'));
  });
}

test('writer rejects incomplete ETABS group assignments', async () => {
  const client = new EtabsClient({ request: async request => request.method === 'GetAssignments'
    ? { numberItems: 0, objectType: [], objectName: [] } : undefined });
  await assert.rejects(new EtabsGroupWriter(client).write([{ name: 'MUROS', color: -1, frameIds: ['one'] }], new Map([['one', 'FRAME']])), /no confirmo/);
});
