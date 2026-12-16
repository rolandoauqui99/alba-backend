import test from 'node:test';
import assert from 'node:assert/strict';
import { invertFlexibility, condensedDiaphragmStiffness, diaphragmStiffness } from '@app-alba/structural-core/seismic/DiaphragmStiffness';

const near = (a, b, tolerance = 1e-9) => assert.ok(Math.abs(a - b) <= tolerance * Math.max(1, Math.abs(b)), `${a} != ${b}`);
const multiply = (a, b) => a.map((row) => b[0].map((_, j) => row.reduce((sum, value, k) => sum + value * b[k][j], 0)));

test('the inverse of a flexibility, and its checks: square, positive, reciprocal', () => {
  const f = [[2, 1], [1, 3]], k = invertFlexibility(f), identity = multiply(f, k);
  for (const [i, row] of identity.entries()) for (const [j, value] of row.entries()) near(value, i === j ? 1 : 0);
  assert.throws(() => invertFlexibility([[1, 2]]), /cuadrada/);
  assert.throws(() => invertFlexibility([[1, 0.5], [0.2, 1]]), /reciprocidad/);
  assert.throws(() => invertFlexibility([[0, 0], [0, 1]]), /no positiva/);
});

test('two storeys of a shear building, uncoupled: each condensed matrix is that direction\'s stiffness', () => {
  // ux: k1 = 300, k2 = 200; uy: 500, 400; rz: 9000, 7000. Floors bottom to top.
  const storey = (k1, k2) => [[k1 + k2, -k2], [-k2, k2]];
  const kx = storey(300, 200), ky = storey(500, 400), kr = storey(9000, 7000);
  const fx = invertFlexibility(kx), fy = invertFlexibility(ky), fr = invertFlexibility(kr);
  // Interleave the three directions as the masters order them: ux, uy, rz of N1, then of N2.
  const matrix = Array.from({ length: 6 }, (_, r) => Array.from({ length: 6 }, (__, c) => {
    const [i, a] = [Math.floor(r / 3), r % 3], [j, b] = [Math.floor(c / 3), c % 3];
    return a !== b ? 0 : [fx, fy, fr][a][i][j];
  }));
  const flexibility = { levelIds: ['N1', 'N2'], matrix };
  // The 3n stiffness, ux, uy, rz of each floor in turn: the inverse of the flexibility, here each direction's own terms.
  const full = diaphragmStiffness(flexibility);
  for (const [i, row] of multiply(full, matrix).entries()) for (const [j, value] of row.entries()) near(value, i === j ? 1 : 0);
  near(full[0][3], kx[0][1]); near(full[4][4], ky[1][1]); near(full[2][5], kr[0][1]); near(full[0][1], 0);
  for (const [dof, expected] of [['ux', kx], ['uy', ky], ['rz', kr]]) {
    const condensed = condensedDiaphragmStiffness(flexibility, dof);
    assert.deepEqual(condensed.levelIds, ['N1', 'N2']);
    for (const [i, row] of condensed.matrix.entries()) for (const [j, value] of row.entries()) near(value, expected[i][j]);
  }
});

test('one floor coupled in ux and rz: the condensed lateral stiffness is below the restrained one', () => {
  // K = [[kx, 0, kxr], [0, ky, 0], [kxr, 0, kr]]: the stiffness centre off the master along y.
  const kx = 1000, ky = 800, kr = 50000, kxr = -2000;
  const flexibility = { levelIds: ['N1'], matrix: invertFlexibility([[kx, 0, kxr], [0, ky, 0], [kxr, 0, kr]]) };
  const condensed = condensedDiaphragmStiffness(flexibility, 'ux').matrix[0][0];
  near(condensed, kx - kxr * kxr / kr, 1e-8);
  assert.ok(condensed < kx, 'the free rotation softens it');
  near(condensedDiaphragmStiffness(flexibility, 'uy').matrix[0][0], ky, 1e-8);
  near(condensedDiaphragmStiffness(flexibility, 'rz').matrix[0][0], kr - kxr * kxr / kx, 1e-8);
  assert.throws(() => condensedDiaphragmStiffness({ levelIds: ['N1', 'N2'], matrix: flexibility.matrix }, 'ux'), /tres grados/);
});
