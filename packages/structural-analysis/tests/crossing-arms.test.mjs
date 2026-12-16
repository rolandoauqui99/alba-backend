import test from 'node:test';
import assert from 'node:assert/strict';
import { joinCrossingArms } from '@app-alba/structural-core/assembly/SpatialWideColumnModelAssembler';

const material = { elasticModulus: 2e6, shearModulus: 8e5, poissonRatio: 0.25 };
const arm = (id, wallId, direction, center, face, lintelIds = ['L']) => ({ kind: 'spatial-rigid-solera-arm', id, wallId, lintelIds, levelId: 'N1', direction,
  centerNodeId: `NODE:${wallId}:N1`, faceNodeId: `NODE:${id}:FACE`, center, face, length: Math.hypot(face.x - center.x, face.y - center.y),
  width: 0.24, depth: 0.12, material, stiffnessFactor: 1e4 });

test('arms of walls across each other are never joined where they cross (San Bartolomé): M12X and M6Y', () => {
  // The T of PROYECTO-TEST: M6Y's arm toward lintel 535 crosses M12X's arm toward lintel 537.
  const x = arm('ARM:M12X:N1:NEG', 'M12X', 'x', { x: 4.42, y: 4.87 }, { x: 2.34, y: 4.87 });
  const y = arm('ARM:M6Y:N1:POS', 'M6Y', 'y', { x: 4.13, y: 2.637 }, { x: 4.13, y: 4.99 });
  assert.deepEqual(joinCrossingArms([x, y], 1e-8), [x, y]);
});

test('nor where one ends on the other; arms of one direction in line are joined there', () => {
  const x = arm('ARM:A', 'A', 'x', { x: 0, y: 0 }, { x: 4, y: 0 });
  const t = arm('ARM:B', 'B', 'y', { x: 2, y: 3 }, { x: 2, y: 0 });
  assert.deepEqual(joinCrossingArms([x, t], 1e-8), [x, t]);
  const inline = arm('ARM:C', 'C', 'x', { x: 6, y: 0 }, { x: 2, y: 0 });
  const joined = joinCrossingArms([x, inline], 1e-8);
  assert.deepEqual(joined.filter((a) => a.wallId === 'A').map((a) => a.faceNodeId), [inline.faceNodeId, x.faceNodeId], 'A is split where C ends on it');
});
