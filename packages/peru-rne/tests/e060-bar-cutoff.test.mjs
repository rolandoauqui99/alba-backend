import assert from 'node:assert/strict';
import test from 'node:test';

import { E060OneWaySlab2009, E060TwoWaySlab2009, inflectionFromEnd, inflectionFromMoments, negativeBarLength } from '../dist/index.js';

const near = (actual, expected, tolerance = 1e-9) => assert.ok(Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected)), `${actual} ≠ ${expected}`);

test('points of inflection: a span fixed at both ends under wL²/12, at 0,2113 L', () => {
  near(inflectionFromEnd(10 * 16 / 12, 10 * 16 / 12, 10, 4), 4 * (0.5 - 1 / Math.sqrt(12)));
  // The same span by its moments at the ends and the middle: wL²/24 there.
  near(inflectionFromMoments(10 * 16 / 12, 10 * 16 / 12, 10 * 16 / 24, 4), 4 * (0.5 - 1 / Math.sqrt(12)));
  // No hogging, no inflection; hogging all along, the whole span.
  assert.equal(inflectionFromEnd(0, 0, 10, 4), 0);
  assert.equal(inflectionFromEnd(100, 100, 1, 4), 4);
});

test('12.12: past the point of inflection by d, 12 db or ln/16, and no less than ld', () => {
  near(negativeBarLength(800, 400, 175, 9.5, 4000), 800 + 250);
  near(negativeBarLength(100, 400, 175, 9.5, 4000), 400);
  near(negativeBarLength(3900, 400, 175, 9.5, 4000), 4000);
});

test('a one-way slab gives each support’s bars above their length into the spans beside it', () => {
  const slab = new E060OneWaySlab2009({ force: 'N', length: 'mm' });
  const { design } = slab.design({ section: { kind: 'ribbed', height: 200, cover: 20, topping: 50, ribWidth: 100, ribSpacing: 400 }, spans: [0, 1, 2].map(() => ({ clear: 4000, span: 4150, dead: 0.004, live: 0.002 })),
    ends: { start: 'beam', end: 'beam' }, concreteStrength: 21, yieldStrength: 420, bars: [{ diameter: 9.5, area: 71 }, { diameter: 12.7, area: 129 }], temperatureBar: { diameter: 6.4, area: 32 }, fragile: false, roof: false, sustainedLive: 0 });
  const first = design.supports[1];
  // Under the dead load alone, w = 1,4·4·0,4 = 2,24 N/mm, with wL²/24 at the outer end and wuL²/10 at this one.
  const w = 2.24, inflection = inflectionFromEnd(first.moment, design.supports[0].moment, w, 4000);
  near(first.extension.before, Math.max(inflection + Math.max(first.depth, 12 * 9.5, 250), 300));
  assert.ok(first.extension.after > 0 && design.supports[0].extension.after > 0 && design.supports[0].extension.before === undefined);
});

test('a two-way slab gives the bars above each edge their length into the panel', () => {
  const slab = new E060TwoWaySlab2009({ force: 'N', length: 'mm' });
  const { design } = slab.design({ clear: { a: 4000, b: 5000 }, span: { a: 4150, b: 5150 }, continuous: { long: [true, false], short: [false, true] }, height: 120, cover: 20,
    dead: 0.0049, live: 0.002, adjacent: [], concreteStrength: 21, yieldStrength: 420, bars: [{ diameter: 9.5, area: 71 }, { diameter: 12.7, area: 129 }] });
  assert.ok(design.a.extension.every((length) => length >= 300 && length <= 4000));
  assert.ok(design.a.extension[0] > design.a.extension[1], 'the continuous edge farther than the discontinuous one');
});
