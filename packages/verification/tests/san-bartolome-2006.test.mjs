import test from 'node:test';
import assert from 'node:assert/strict';
import { sanBartolome2006 } from '../dist/index.js';
import { check, printed } from '../dist/compare.js';

const report = sanBartolome2006();

test('the example of San Bartolomé (PUCP, 2006): every published value reproduced, or its difference explained', () => {
  const failed = report.checks.filter((item) => item.status === 'fail');
  assert.deepEqual(failed.map((item) => `${item.id}: ${item.published} vs ${item.computed}`), []);
  // Every group of the document is checked.
  assert.deepEqual([...new Set(report.checks.map((item) => item.group))],
    ['Requisitos mínimos', 'Escalera', 'Fuerzas sísmicas', 'Diseño de muros', 'Resistencia global', 'Columnas de confinamiento', 'Soleras']);
  assert.equal(new Set(report.checks.map((item) => item.id)).size, report.checks.length);
});

test('a difference is explained only by its reason and the value that reason gives, never left open', () => {
  for (const item of report.checks.filter((entry) => entry.status === 'explained')) {
    assert.ok(item.difference && item.difference.reason.length > 20, item.id);
    assert.ok(Math.abs(item.computed - item.difference.expected) <= item.tolerance, item.id);
  }
  // The ones the document and the norm part on, kept in sight.
  const explained = new Set(report.checks.filter((entry) => entry.status === 'explained').map((entry) => entry.id));
  for (const id of ['X1-C1-compression', 'global-x-1', 'Y5-3-cracked', 'rayleigh-x', 'X1-solera-steel']) assert.ok(explained.has(id), id);
});

test('the comparison catches a wrong value: a printed one off by more than its last digit and 0.5 % fails', () => {
  const location = { page: 1 };
  assert.equal(check({ id: 'a', group: 'g', quantity: 'q', unit: 't', location, published: printed(12.82), computed: 12.82 }).status, 'pass');
  assert.equal(check({ id: 'b', group: 'g', quantity: 'q', unit: 't', location, published: printed(12.82), computed: 12.95 }).status, 'fail');
  assert.equal(check({ id: 'c', group: 'g', quantity: 'q', unit: 't', location, published: printed(0.0286, 4), computed: 0.0288 }).status, 'fail');
  // An explained difference that the program does not give is a failure too.
  assert.equal(check({ id: 'd', group: 'g', quantity: 'q', unit: 't', location, published: printed(24.24), computed: 24.24, difference: { reason: 'r', expected: 27.47 } }).status, 'fail');
});
