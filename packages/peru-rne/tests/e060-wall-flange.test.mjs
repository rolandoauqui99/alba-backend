import assert from 'node:assert/strict';
import test from 'node:test';

import { effectiveWallFlangeLength } from '../dist/index.js';

test('E.060 21.9.6.3: the lesser of half the distance to the adjacent web and 10 % of the total height', () => {
  assert.equal(effectiveWallFlangeLength({ availableLength: 2, reachesAdjacentWeb: true, wallHeight: 30 }), 1);
  assert.equal(effectiveWallFlangeLength({ availableLength: 4, reachesAdjacentWeb: true, wallHeight: 10 }), 1);
});

test('a flange that reaches no adjacent web ends where it ends, within the 10 %', () => {
  assert.equal(effectiveWallFlangeLength({ availableLength: .8, reachesAdjacentWeb: false, wallHeight: 30 }), .8);
  assert.equal(effectiveWallFlangeLength({ availableLength: 4, reachesAdjacentWeb: false, wallHeight: 10 }), 1);
});
