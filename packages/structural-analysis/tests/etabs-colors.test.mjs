import test from 'node:test';
import assert from 'node:assert/strict';
import { EtabsClient } from 'csi-ts';
import { toEtabsColor, Etabs3DStaticStrategy, SpatialWideColumnModelAssembler } from '../dist/index.js';
import { spatialSampleInput } from './fixture.mjs';

test('named, hex and RGB colors translate to CSI channel order', () => {
  assert.equal(toEtabsColor('red'), 255);
  assert.equal(toEtabsColor('blue'), 16711680);
  assert.equal(toEtabsColor('lime'), 65280);
  assert.equal(toEtabsColor('green'), 32768);
  for (const value of ['yellow', ' YELLOW ', 'amarillo', '#ffff00', '#ff0', 'rgb(255, 255, 0)',
    { r: 255, g: 255, b: 0 }, [255, 255, 0]]) assert.equal(toEtabsColor(value), 65535);
  assert.equal(toEtabsColor('#00c8dc'), 0xdcc800);
  assert.equal(toEtabsColor(0x32dc96), 0x32dc96); // Preserve existing CSI numeric inputs.
  assert.equal(toEtabsColor(-1), -1);
});

test('invalid colors have actionable errors and abort before ETABS is modified', async () => {
  for (const invalid of ['grren', '#yellow', 'constructor', '#11223344', 'rgba(1,2,3,0.5)', 'rgb(300,0,0)',
    [1, 2], { r: -1, g: 0, b: 0 }, { r: 0.5, g: 0, b: 0 }, NaN, -2]) {
    assert.throws(() => toEtabsColor(invalid), /Color|color|RGB/);
  }
  const calls = [];
  const client = new EtabsClient({ request: async request => { calls.push(request); } });
  const model = new SpatialWideColumnModelAssembler().assemble(spatialSampleInput());
  await assert.rejects(new Etabs3DStaticStrategy(client, { wallColor: 'grren' }).createModel(model), /green/);
  assert.deepEqual(calls, []);
});
