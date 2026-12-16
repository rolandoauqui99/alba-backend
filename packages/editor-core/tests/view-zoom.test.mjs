import test from 'node:test';
import assert from 'node:assert/strict';
import { limitedZoomFactor, zoomSpanRange } from '../dist/viewZoom.js';

test('a view of a 20 m model shows between 2 cm and 400 m', () => {
  assert.deepEqual(zoomSpanRange(20), { min: 0.02, max: 400 });
  assert.deepEqual(zoomSpanRange(0), { min: 0.001, max: 20 }, 'a model without size still has limits');
});

test('zooming stops at the limits instead of going on for ever', () => {
  const range = zoomSpanRange(20);
  assert.equal(limitedZoomFactor(10, 1.15, range), 1.15, 'free inside the range');
  assert.equal(limitedZoomFactor(400, 1.15, range), 1, 'no farther out');
  assert.equal(limitedZoomFactor(0.02, 1 / 1.15, range), 1, 'no closer in');
  assert.ok(Math.abs(limitedZoomFactor(0.021, 0.5, range) * 0.021 - 0.02) < 1e-12, 'a step that would pass the limit ends on it');
});
