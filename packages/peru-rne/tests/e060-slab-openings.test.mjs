import assert from 'node:assert/strict';
import test from 'node:test';

import { E060OneWaySlab2009, E060SlabBand2009, continuousBeam } from '../dist/index.js';

const near = (actual, expected, tolerance = 1e-9) => assert.ok(Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected)), `${actual} ≠ ${expected}`);

test('three-moment equation with point loads: two spans with P at mid span hog 3PL/16', () => {
  const { supportMoments, spans } = continuousBeam([4, 4], [0, 0], [[{ at: 2, load: 10 }], [{ at: 2, load: 10 }]]);
  near(supportMoments[1], -3 * 10 * 4 / 16);
  // The sagging under the load: R1 = P/2 − M/L, times L/2.
  near(spans[0].positive, (5 - 7.5 / 4) * 2);
  near(spans[0].at, 2);
  near(spans[0].shearStart + spans[0].shearEnd, 10);
});

test('a simple span with a point load off its middle: Pab/L', () => {
  const { spans } = continuousBeam([5], [0], [[{ at: 1.5, load: 8 }]]);
  near(spans[0].positive, 8 * 1.5 * 3.5 / 5);
  near(spans[0].shearStart, 8 * 3.5 / 5);
});

test('8.3.3 (c): a point load leaves the coefficients for analysis', () => {
  const slab = new E060OneWaySlab2009({ force: 'N', length: 'mm' });
  const spans = [0, 1, 2].map(() => ({ clear: 4000, span: 4150, dead: 0.004, live: 0.002 }));
  const input = { section: { kind: 'ribbed', height: 200, cover: 20, topping: 50, ribWidth: 200, ribSpacing: 400 }, ends: { start: 'beam', end: 'beam' }, concreteStrength: 21, yieldStrength: 420,
    bars: [{ diameter: 9.5, area: 71 }, { diameter: 12.7, area: 129 }], temperatureBar: { diameter: 6.4, area: 32 }, fragile: false, roof: false, sustainedLive: 0 };
  assert.equal(slab.design({ ...input, spans }).design.method, 'coefficients');
  const loaded = spans.map((span, i) => i === 1 ? { ...span, points: [{ at: 1500, dead: 2000, live: 1000 }] } : span);
  const { design } = slab.design({ ...input, spans: loaded });
  assert.equal(design.method, 'analysis');
  assert.ok(design.spans[1].positive.moment > slab.design({ ...input, spans }).design.spans[1].positive.moment);
});

test('a band of solid slab, simply supported: wL²/8, its bars side by side within 7.6.1, φVc at d', () => {
  const band = new E060SlabBand2009({ force: 'N', length: 'mm' });
  const { design, checks } = band.design({ width: 200, height: 200, cover: 20, span: 1200, load: 15, concreteStrength: 21, yieldStrength: 420, bars: [{ diameter: 9.5, area: 71 }, { diameter: 12.7, area: 129 }] });
  near(design.moment, 15 * 1200 ** 2 / 8);
  near(design.shear, 15 * (600 - design.depth));
  assert.equal(design.bars.count, 2);
  assert.ok(checks.every((check) => check.status === 'pass'), JSON.stringify(checks.map((c) => [c.clause, c.status])));
});
