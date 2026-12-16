import assert from 'node:assert/strict';
import test from 'node:test';
import { resultantError } from '@app-alba/structural-core/validation/ResultantError';

const plan = [{ x: 0, y: 0 }, { x: 16, y: 12 }];

test('rounding on a component with no load is measured against the load on the building', () => {
  const applied = { fx: 0, fy: 1113.0102703372813, mz: 10959.429593863835 };
  const reaction = { fx: -0.000052633531352105594, fy: 1113.0083476120685, mz: 10959.41021937893 };
  assert.ok(resultantError(plan, applied, reaction) < 1e-5);
});

test('a real imbalance is still seen, in any component', () => {
  const applied = { fx: 1000, fy: 0, mz: 0 };
  assert.ok(resultantError(plan, applied, { fx: 990, fy: 0, mz: 0 }) >= 0.01);
  assert.ok(resultantError(plan, applied, { fx: 1000, fy: 10, mz: 0 }) >= 0.01);
  assert.ok(resultantError(plan, applied, { fx: 1000, fy: 0, mz: 200 }) >= 0.01);
});

test('a small load is not held to a tolerance below one unit', () => {
  assert.equal(resultantError(plan, { fx: 0, fy: 0, mz: 0 }, { fx: 0.5, fy: 0, mz: 0 }), 0.5);
  assert.equal(resultantError([], { fx: 10, fy: 0, mz: 0 }, { fx: 10, fy: 0, mz: 0 }), 0);
});
