import test from 'node:test';
import assert from 'node:assert/strict';
import { SpatialWideColumnModelAssembler, CenterOfRigidityService, SeismicTorsionService } from '../dist/index.js';
import { Sap2000UserSeismicLoadWriter } from '../dist/strategies/sap2000/Sap2000UserSeismicLoadWriter.js';
import { spatialSampleInput } from './fixture.mjs';

test('native SAP User Loads keep the earthquake and its torsion apart; each combination is a combo', async () => {
  const original = new SpatialWideColumnModelAssembler().assemble(spatialSampleInput());
  const torsion = SeismicTorsionService.apply('2026', original, CenterOfRigidityService.calculate(original, { endCondition: 'cantilever' }),
    { rigidity: { endCondition: 'cantilever' }, accidental: { enabled: true, ratio: .05 }, combinations: [
      { id: 'ENVOLVENTE_X', type: 'absolute', design: 'x', terms: [{ caseId: 'SX', factor: 1 }, { caseId: 'TX', factor: 1 }, { caseId: 'SY', factor: 0.3 }] },
      { id: 'ENVOLVENTE_Y', type: 'absolute', design: 'y', terms: [{ caseId: 'SY', factor: 1 }, { caseId: 'TY', factor: 1 }, { caseId: 'SX', factor: 0.3 }] },
      { id: 'RAIZ', type: 'srss', terms: [{ caseId: 'SX', factor: 1 }, { caseId: 'SY', factor: 0.3 }] },
      { id: 'MAXIMA', type: 'envelope', terms: [{ caseId: 'ENVOLVENTE_X', factor: 1 }, { caseId: 'SX', factor: 1 }] }] },
    { x: 'SX', y: 'SY' }, { x: 6, y: 4 });
  const definitions = new Map(), calls = [], cases = [];
  let corrupt = false;
  const client = {
    loadPatterns: { add: async (name, type, weight) => { calls.push(['add', name, type, weight]); }, getAutoSeismicCode: async () => ({ codeName: 'User Loads' }) },
    loadCases: { staticLinear: { setCase: async name => { cases.push(name); }, setLoads: async (...args) => { calls.push(['case', ...args]); } } },
    combo: { add: async (name, type) => { calls.push(['combo', name, type]); }, setCaseList: async (...args) => { calls.push(['comboCase', ...args]); } },
    requestApi: async (api, method, p) => {
      calls.push([method, p]);
      if (method === 'SetUserLoad') definitions.set(p.Name, { myType: p.MyType, eccen: p.Eccen, num: 0, diaph: [], fX: [], fY: [], mZ: [], x: [], y: [] });
      if (method === 'SetUserLoadValue') {
        const row = definitions.get(p.Name); row.num++; row.diaph.push(p.Diaph);
        for (const [field, key] of [['fX', 'FX'], ['fY', 'FY'], ['mZ', 'MZ'], ['x', 'X'], ['y', 'Y']]) row[field].push(p[key]);
      }
      if (method === 'GetUserLoad') { const r = structuredClone(definitions.get(p.Name)); if (corrupt) r.mZ[0] += 1; return r; }
    },
  };
  const diaphragms = new Map(original.floorConstraints.map(f => [f.levelId, `D_${f.levelId}`]));
  const writer = new Sap2000UserSeismicLoadWriter(client, torsion.application);
  await writer.define(torsion.model, diaphragms);
  assert.equal(definitions.size, 4); assert.equal(cases.length, 4);
  // The torsion case: only the moments of the accidental eccentricity.
  const accidental = definitions.get('TX');
  assert.ok(accidental.mZ.every(v => v > 0) && accidental.fX.every(v => v === 0) && accidental.fY.every(v => v === 0));
  assert.ok([...definitions.values()].every(v => v.eccen === 0 && v.myType === 1));
  // The demand of each direction, absolute values added (type 2): its earthquake, its torsion and 30% of the other.
  assert.deepEqual(calls.filter(c => c[0] === 'combo').map(c => c.slice(1)), [['ENVOLVENTE_X', 2], ['ENVOLVENTE_Y', 2], ['RAIZ', 3], ['MAXIMA', 1]], 'SRSS is the combo type 3');
  // A combo of a combo written before: its term is a load combination.
  assert.deepEqual(calls.filter(c => c[0] === 'comboCase' && c[1] === 'MAXIMA').map(c => c.slice(2)), [['LoadCombo', 'ENVOLVENTE_X', 1], ['LoadCase', 'SX', 1]]);
  assert.deepEqual(calls.filter(c => c[0] === 'comboCase' && c[1] === 'ENVOLVENTE_X').map(c => c.slice(2)), [['LoadCase', 'SX', 1], ['LoadCase', 'TX', 1], ['LoadCase', 'SY', 0.3]]);
  corrupt = true;
  await assert.rejects(writer.define(torsion.model, diaphragms), /did not retain/);
});
