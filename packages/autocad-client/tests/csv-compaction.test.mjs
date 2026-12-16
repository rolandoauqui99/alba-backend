import test from 'node:test';
import assert from 'node:assert/strict';
import { compactCsvRows } from '../dist/reports.js';

test('compact reports omit empty columns and exact duplicate rows, retaining zeros and distinct identities', () => {
  const rows = [['Caso', 'Nivel', 'Muro', 'vacio', 'V'],
    ['SX', 'N1', 'M1X', '', 0], ['SX', 'N1', 'M1X', '', 0],
    ['SY', 'N1', 'M1X', '', 0], ['SX', 'N2', 'M1X', '', 0],
    ['SX', 'N1', 'M2X', '', 0], ['SX', 'N1', 'M1X', '', 5]];
  assert.deepEqual(compactCsvRows(rows), [ ['Caso', 'Nivel', 'Muro', 'V'],
    ['SX', 'N1', 'M1X', 0], ['SY', 'N1', 'M1X', 0], ['SX', 'N2', 'M1X', 0],
    ['SX', 'N1', 'M2X', 0], ['SX', 'N1', 'M1X', 5] ]);
  assert.equal(rows.length, 7);
  assert.throws(() => compactCsvRows([['a', 'b'], ['a']]), /rectangular/);
});
