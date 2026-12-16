import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ProjectEngineAnalysisService } from '../dist/workflows/ProjectEngineAnalysisService.js';

for (const failure of ['equilibrium', 'coverage', 'missing case']) test(`engine rejection explains ${failure} and publishes no wall forces`, async () => {
  const directory = await mkdtemp(join(tmpdir(), 'alba-engine-validation-'));
  try {
    const model = { id: 'test', loadCaseIds: ['SX_ACC_POS'], wallPiers: [{ wallId: 'M1X', levelId: 'N1' }] };
    const loadCase = {
      caseId: 'SX_ACC_POS', converged: true, equilibriumError: 0, levels: [],
      appliedResultant: { fx: 10, fy: 0, mz: -50 }, baseReaction: { fx: 10, fy: 0, mz: -50 },
      wallActions: [{ wallId: 'M1X', levelId: 'N1', direction: 'x', station: 'bottom', axial: 0, shear: 10, moment: 20 }],
    };
    if (failure === 'equilibrium') {
      loadCase.converged = false;
      loadCase.equilibriumError = 0.2;
      loadCase.baseReaction.mz = -40;
    }
    if (failure === 'coverage') loadCase.wallActions = [];
    const strategy = { engine: 'etabs', analyze: async () => ({ engine: 'etabs', modelId: 'test', diagnostics: [],
      cases: failure === 'missing case' ? [] : [loadCase] }) };
    const input = { model, etabsOptions: {}, levels: [{ id: 'N1' }], files: {}, audit: { warnings: [], config: {
      id: 'test', outputDirectory: directory, etabsReportsDirectory: directory,
      reportUnits: { force: 'tf', length: 'm' }, seismic: { caseNames: { x: 'SX', y: 'SY' } },
    } } };
    await assert.rejects(new ProjectEngineAnalysisService().analyze(input, [strategy]), error => {
      assert.match(error.message, /etabs\/SX_ACC_POS:/);
      if (failure === 'equilibrium') {
        assert.match(error.message, /error relativo de equilibrio=0.2/);
        assert.match(error.message, /"mz":-50/);
        assert.match(error.message, /"mz":-40/);
      } else assert.match(error.message, failure === 'coverage' ? /faltantes: M1X\/N1/ : /sin resultados del caso/);
      return true;
    });
    assert.deepEqual(await readdir(directory), []);
  } finally { await rm(directory, { recursive: true, force: true }); }
});
