import assert from 'node:assert/strict';
import test from 'node:test';

import { E060OneWaySlab2009, continuousBeam, liveLoadEnvelope } from '../dist/index.js';

const near = (actual, expected, tolerance = 1e-9) => assert.ok(Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected)), `${actual} ≠ ${expected}`);

test('three-moment equation: two equal spans hog wL²/8 at the middle support', () => {
  const { supportMoments, spans } = continuousBeam([4, 4], [3, 3]);
  near(supportMoments[1], -3 * 16 / 8);
  near(spans[0].shearStart, 3 * 4 * 3 / 8);
  near(spans[0].positive, 9 * 3 * 16 / 128);
});

test('8.9.2: live load on both spans for the support, on one for the span', () => {
  const envelope = liveLoadEnvelope([{ length: 4, dead: 2, live: 1 }, { length: 4, dead: 2, live: 1 }]);
  near(envelope.negative[1], 3 * 16 / 8);
  // One span loaded: support moment −(2·64 + 3·64)/(4·16) = −5; its span 3·4/2 − 5/4 = 4.75 at x = 1.583.
  near(envelope.positive[0], 4.75 ** 2 / (2 * 3));
});

// An aligerado 20 cm high, 5 cm topping, ribs 10 cm at 40 cm; three clear spans of 4 m on 15 cm walls with soleras.
const slab = new E060OneWaySlab2009({ force: 'N', length: 'mm' });
const bars = [{ diameter: 9.5, area: 71 }, { diameter: 12.7, area: 129 }];
const input = {
  section: { kind: 'ribbed', height: 200, cover: 20, topping: 50, ribWidth: 100, ribSpacing: 400 },
  spans: [0, 1, 2].map(() => ({ clear: 4000, span: 4150, dead: 0.004, live: 0.002 })),
  ends: { start: 'beam', end: 'beam' }, concreteStrength: 21, yieldStrength: 420, bars, temperatureBar: { diameter: 6.4, area: 32 },
  fragile: false, roof: false, sustainedLive: 0,
};

test('8.3.3: the coefficients of three equal spans, wu = (1,4·4 + 1,7·2) kPa · 0,40 m = 3,6 kN/m per rib', () => {
  const { design } = slab.design(input);
  assert.equal(design.method, 'coefficients');
  near(design.load[0], 3.6);
  const wl2 = 3.6 * 4000 ** 2;
  near(design.spans[0].positive.moment, wl2 / 14);
  near(design.spans[1].positive.moment, wl2 / 16);
  near(design.supports[0].moment, wl2 / 24);
  near(design.supports[1].moment, wl2 / 10);
  near(design.spans[0].shear.end.shear, 1.15 * 3.6 * 4000 / 2 - 3.6 * design.spans[0].positive.depth);
});

test('10.2, 10.5: the T takes the end span with one 3/8"; the support needs two, since 1,2 Mcr of the T asks more than the moment', () => {
  const { design } = slab.design(input);
  const positive = design.spans[0].positive, support = design.supports[1];
  assert.deepEqual([positive.bars.bar.diameter, positive.bars.count], [9.5, 1]);
  // φMn of one 3/8": a = 71·420/(0,85·21·400) mm, d = 175,25 mm.
  const a = 71 * 420 / (0.85 * 21 * 400);
  near(positive.capacity, 0.9 * 71 * 420 * (175.25 - a / 2), 1e-6);
  assert.deepEqual([support.bars.bar.diameter, support.bars.count], [9.5, 2]);
  // 10.5.3: no more than a third over what the moment asks: 4/3 · 92,7 mm².
  near(support.minimum > support.required ? 4 / 3 * support.required : support.required, 4 / 3 * support.required, 1e-9);
});

test('9.7: 1/4" at 25 cm in the 5 cm topping (0,0018 · 1000 · 50 = 90 mm²/m; at most 5 hf)', () => {
  const { design } = slab.design(input);
  near(design.temperature.required, 90);
  assert.equal(design.temperature.spacing, 250);
});

test('Tabla 9.1: an end span of 4,15 m asks 4150/18,5 = 224 mm, so the deflection is computed', () => {
  const { design, checks } = slab.design(input);
  near(design.spans[0].minimumHeight, 4150 / 18.5);
  assert.ok(design.spans[0].deflection, 'computed');
  assert.ok(checks.some((check) => check.clause === '9.6.2.6 (Tabla 9.2)'));
  assert.ok(!design.spans[1].deflection || design.spans[1].minimumHeight > 200);
});

test('a single span is analysed: wL²/8 and wL/2, no coefficients', () => {
  const { design } = slab.design({ ...input, spans: [{ clear: 3000, span: 3150, dead: 0.004, live: 0.002 }] });
  assert.equal(design.method, 'analysis');
  near(design.spans[0].positive.moment, 3.6 * 3000 ** 2 / 8);
  // On a solera, the hogging 8.3.3 gives an end cast with an edge beam: wu ln²/24.
  near(design.supports[0].moment, 3.6 * 3000 ** 2 / 24);
});

test('a rib that cannot take the shear is widened, alternately first', () => {
  const heavy = { ...input, spans: input.spans.map((span) => ({ ...span, live: 0.01 })) };
  const shear = slab.design(heavy).design.spans[0].shear.end;
  assert.ok(shear.widening, 'widened');
  assert.equal(shear.widening.kind, 'alternate');
  assert.ok(shear.widening.length > 0);
});
