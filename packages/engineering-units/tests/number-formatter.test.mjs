import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_NUMBER_FORMAT, NumberFormatter, normalizeNumberFormat } from '../dist/index.js';

const fmt = (settings) => new NumberFormatter({ categoryDecimals: {}, ...settings });

test('decimals, from the general precision or the category', () => {
  const f = fmt({ decimals: 2, categoryDecimals: { force: 0, drift: 5 } });
  assert.equal(f.format(3.14159), '3.14');
  assert.equal(f.format(3.14159, { category: 'moment' }), '3.14');
  assert.equal(f.format(3.64159, { category: 'force' }), '4');
  assert.equal(f.format(0.00321, { category: 'drift' }), '0.00321');
  assert.equal(fmt({ decimals: 12 }).format(1 / 3), '0.333333333333');
});

test('separators', () => {
  const f = fmt({ decimals: 3, decimalSeparator: ',', thousandsSeparator: '.' });
  assert.equal(f.format(1234567.5), '1.234.567,500');
  assert.equal(f.format(-999.5), '-999,500');
  assert.equal(fmt({ decimals: 1, thousandsSeparator: ' ' }).format(12345), '12 345.0');
});

test('trailing zeros', () => {
  const f = fmt({ decimals: 3, trailingZeros: false });
  assert.equal(f.format(2.5), '2.5');
  assert.equal(f.format(2), '2');
  assert.equal(f.format(1200), '1200');
  assert.equal(fmt({ decimals: 2 }).format(2), '2.00');
});

test('what rounds to zero carries no sign; what has no value shows a dash', () => {
  assert.equal(fmt({ decimals: 2 }).format(-0.001), '0.00');
  for (const value of [null, undefined, Number.NaN, Number.POSITIVE_INFINITY]) assert.equal(fmt({}).format(value), '—');
});

test('a value too small keeps its magnitude only when asked', () => {
  const f = fmt({ decimals: 4, decimalSeparator: ',' });
  assert.equal(f.format(9.21e-9), '0,0000');
  assert.equal(f.format(9.21e-9, { keepMagnitude: true }), '9,2100e-9');
  assert.equal(f.format(0, { keepMagnitude: true }), '0,0000');
  assert.equal(f.format(1.5, { keepMagnitude: true }), '1,5000');
  assert.equal(fmt({ decimals: 2 }).format(0.641, { keepMagnitude: true }), '0.64', 'a value its decimals can show stays as it is');
  assert.equal(fmt({ decimals: 0 }).format(9.21e-9, { keepMagnitude: true }), '0');
});

test('scientific notation follows the same decimals, separator and trailing zeros', () => {
  const small = 9.2103e-9;
  assert.equal(fmt({ decimals: 2 }).format(small, { keepMagnitude: true }), '9.21e-9');
  assert.equal(fmt({ decimals: 1, decimalSeparator: ',' }).format(small, { keepMagnitude: true }), '9,2e-9');
  assert.equal(fmt({ decimals: 6 }).format(small, { keepMagnitude: true }), '9.210300e-9');
  assert.equal(fmt({ decimals: 6, trailingZeros: false }).format(small, { keepMagnitude: true }), '9.2103e-9');
  assert.equal(fmt({ decimals: 2, trailingZeros: false }).format(9e-9, { keepMagnitude: true }), '9e-9');
  assert.equal(fmt({ decimals: 2 }).format(-9.2103e-9, { keepMagnitude: true }), '-9.21e-9');
  assert.equal(fmt({ decimals: 3, categoryDecimals: { section: 1 } }).format(small, { category: 'section', keepMagnitude: true }), '9.2e-9');
});

test('percentages', () => {
  assert.equal(fmt({ decimals: 2, decimalSeparator: ',' }).percent(0.05213), '5,21 %');
  assert.equal(fmt({}).percent(undefined), '—');
});

test('what is formatted can be read back, to order it', () => {
  const f = fmt({ decimals: 2, decimalSeparator: ',', thousandsSeparator: '.' });
  for (const value of [1234567.25, -3.5, 0]) assert.equal(f.parse(f.format(value)), value);
  assert.equal(f.parse(f.format(9.21e-9, { keepMagnitude: true })), 9.21e-9);
  assert.equal(f.parse(f.percent(0.25)), 25);
  assert.ok(Number.isNaN(f.parse('—')));
});

test('a numeric field receives the rounding in plain notation', () => {
  const f = fmt({ decimals: 3, decimalSeparator: ',', thousandsSeparator: '.' });
  assert.equal(f.editable(1234.56789), '1234.568');
  assert.equal(f.editable(0.13), '0.13');
});

test('a spreadsheet keeps numbers and receives only the shape of the format', () => {
  assert.equal(fmt({ decimals: 3 }).spreadsheet(), '0.000');
  assert.equal(fmt({ decimals: 2, thousandsSeparator: '.', decimalSeparator: ',' }).spreadsheet(), '#,##0.00');
  assert.equal(fmt({ decimals: 2, trailingZeros: false }).spreadsheet(), '0.##');
  assert.equal(fmt({ decimals: 0 }).spreadsheet(), '0');
  assert.equal(fmt({ decimals: 1, categoryDecimals: { drift: 5 } }).spreadsheet('drift'), '0.00000');
  assert.equal(fmt({ decimals: 2, thousandsSeparator: ' ' }).spreadsheet(undefined, true), '0.00E+00');
  assert.equal(fmt({ decimals: 2, trailingZeros: false }).spreadsheet(undefined, true), '0.##E+00');
  assert.equal(fmt({ decimals: 0 }).spreadsheet(undefined, true), '0E+00');
});

test('a saved format is taken as far as it is valid', () => {
  assert.deepEqual(normalizeNumberFormat(undefined), DEFAULT_NUMBER_FORMAT);
  const saved = normalizeNumberFormat({ decimals: 40, categoryDecimals: { force: 2, drift: -1, nothing: 3 }, decimalSeparator: ';', thousandsSeparator: '.', trailingZeros: false });
  assert.deepEqual(saved, { decimals: 3, categoryDecimals: { force: 2 }, decimalSeparator: '.', thousandsSeparator: '', trailingZeros: false });
});

test('the numbers it receives are left as they were', () => {
  const values = [1.23456789];
  fmt({ decimals: 1 }).format(values[0]);
  assert.equal(values[0], 1.23456789);
});
