import test from 'node:test';
import assert from 'node:assert/strict';
import { csiWallForces } from '@app-alba/csi-engine/strategies/csi/Csi3DStaticStrategy';

test('ETABS wall forces keep their sign, as OpenSees gives them: positive for a load along +X or +Y', () => {
  const x = csiWallForces('x', { p: -120, v2: -0.156, v3: 9, m2: 9, m3: -0.407 });
  assert.deepEqual(x, { axial: 120, signedAxial: 120, shear: 0.156, signedShear: -0.156, moment: 0.407, signedMoment: -0.407 }, 'M2X N3, as ETABS shows it');
  const y = csiWallForces('y', { p: 50, v2: 9, v3: 3, m2: 8, m3: 9 });
  assert.deepEqual(y, { axial: 50, signedAxial: -50, shear: 3, signedShear: 3, moment: 8, signedMoment: 8 }, 'M2 grows with V3, as M3 with V2');
});
