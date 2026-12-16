import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateIrregularities, floorPlanMeasures, floorRegion, wallAxis, axisAngleDegrees, wallAlignments, lateralSystemExtents } from '../dist/irregularity/index.js';

const rect = (x0, y0, x1, y1) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
const wall = (tag, direction, points, levelIds) => ({ tag, direction, points, ...(levelIds ? { levelIds } : {}) });
const levels = [{ id: 'N1', elevation: 2.8 }, { id: 'N2', elevation: 5.4 }, { id: 'N3', elevation: 8, kind: 'roof' }];
const walls = [wall('M1X', 'x', rect(0, 0, 10, 0.24)), wall('M2X', 'x', rect(0, 7.76, 10, 8)), wall('M1Y', 'y', rect(0, 0, 0.24, 8)), wall('M2Y', 'y', rect(9.76, 0, 10, 8))];

test('an L-shaped floor: its re-entrant corner and dimensions', () => {
  const l = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 4 }, { x: 6, y: 4 }, { x: 6, y: 8 }, { x: 0, y: 8 }];
  const measures = floorPlanMeasures(floorRegion([], [l]));
  assert.deepEqual(measures.dimensions, { x: 10, y: 8 });
  assert.equal(measures.reentrantCorners.length, 1);
  assert.ok(Math.abs(measures.reentrantCorners[0].x - 4) < 1e-9 && Math.abs(measures.reentrantCorners[0].y - 4) < 1e-9);
  assert.ok(measures.diaphragm.openingArea < 1e-9, 'the notch is no opening');
  // A cut through the narrow arm keeps 4 of 8 m: half the full section.
  assert.ok(Math.abs(measures.diaphragm.netSectionRatio.x - 0.5) < 1e-6);
  // To be drawn: the notch as the piece of the bounding rectangle left out, and where the narrow arm is cut.
  const notch = measures.reentrantCorners[0].outline;
  assert.ok(notch.every((point) => point.x >= 6 - 1e-9 && point.y >= 4 - 1e-9), 'the notch is the top right quarter');
  assert.ok(measures.leastSections.x.at > 6 - 1e-6 && measures.leastSections.x.at <= 10, 'cut through the narrow arm');
  assert.equal(measures.leastSections.x.ratio, measures.diaphragm.netSectionRatio.x);
});

test('a floor with a courtyard: the opening against the gross area, and the net section across it', () => {
  const outer = rect(0, 0, 10, 10), slabs = [rect(0, 0, 10, 2), rect(0, 8, 10, 10), rect(0, 2, 2, 8), rect(8, 2, 10, 8)];
  const measures = floorPlanMeasures(floorRegion([], slabs));
  assert.equal(measures.reentrantCorners.length, 0);
  assert.ok(Math.abs(measures.diaphragm.grossArea - 100) < 1e-6 && Math.abs(measures.diaphragm.openingArea - 36) < 1e-6);
  assert.ok(Math.abs(measures.diaphragm.netSectionRatio.x - 0.4) < 1e-6, '4 m of slab across a 10 m plan');
  assert.deepEqual(measures.floor.map((rings) => rings.length), [2], 'one surface with the courtyard as its hole');
  assert.ok(measures.leastSections.x.at > 2 && measures.leastSections.x.at < 8, 'cut across the courtyard');
  void outer;
});

test('a lintel over a door closes the floor; a slab drawn a centimetre short of a wall leaves no opening', () => {
  // Two rooms 4 m wide and a 0.15 m wall between them, closed along the top, with a 1 m door under a lintel.
  const walls = [wall('M1Y', 'y', rect(4, 0, 4.15, 4)), wall('M1X', 'x', rect(0, 5, 8.15, 5.15))];
  const door = floorPlanMeasures(floorRegion(walls, [rect(0, 0, 4, 5), rect(4.15, 0, 8.15, 5)]));
  assert.ok(Math.abs(door.diaphragm.openingArea - 0.15) < 1e-9, 'without its lintel, the door is a hole through the floor');
  const lintel = floorPlanMeasures(floorRegion(walls, [rect(0, 0, 4, 5), rect(4.15, 0, 8.15, 5), rect(4, 4, 4.15, 5)]));
  assert.equal(lintel.diaphragm.openingArea, 0);
  // The right slab 1 cm short of the wall all along it: a slit, not an opening.
  const slit = floorPlanMeasures(floorRegion(walls, [rect(0, 0, 4, 5), rect(4.16, 0, 8.15, 5), rect(4, 4, 4.15, 5), rect(4.15, 0, 4.16, 0.5)]));
  assert.equal(slit.floor[0].length, 1, 'no hole left');
  assert.equal(slit.diaphragm.openingArea, 0);
});

test('a wall axis, its angle with its direction, and how walls sit on those below', () => {
  const axis = wallAxis(rect(0, 0, 5, 0.25));
  assert.ok(Math.abs(axis.length - 5) < 1e-12 && Math.abs(axis.thickness - 0.25) < 1e-12);
  assert.ok(Math.abs(axisAngleDegrees(axis, 'x')) < 1e-9);
  const skew = wallAxis([{ x: 0, y: 0 }, { x: 4, y: 4 }, { x: 3.8, y: 4.2 }, { x: -0.2, y: 0.2 }]);
  assert.ok(Math.abs(axisAngleDegrees(skew, 'x') - 45) < 1e-9);
  const shifted = [wall('A', 'x', rect(0, 0, 5, 0.25), ['N1']), wall('A2', 'x', rect(0, 0.1, 5, 0.35), ['N2'])];
  const [above] = wallAlignments(shifted, ['N1', 'N2']);
  assert.ok(Math.abs(above.offsetRatio - 0.4) < 1e-9, '0.10 m across a 0.25 m wall');
  const floating = wallAlignments([wall('B', 'x', rect(0, 0, 5, 0.25), ['N2'])], ['N1', 'N2']);
  assert.equal(floating[0].offsetRatio, Infinity, 'nothing under it');
  assert.deepEqual(lateralSystemExtents(walls, ['N1']), [{ levelId: 'N1', x: 10, y: 8 }]);
});

test('before the analysis: the configuration decides what it can, the rest is pending', () => {
  const evaluation = evaluateIrregularities({ edition: '2026', levels, plan: { walls, slabs: [rect(0, 0, 10, 8)] }, weights: { N1: 1000, N2: 1000, N3: 600 } });
  const status = Object.fromEntries(evaluation.checks.map((check) => [check.id, check.status]));
  assert.deepEqual(status, {
    softStory: 'pending', weakStory: 'pending', extremeSoftStory: 'pending', extremeWeakStory: 'pending',
    mass: 'regular', verticalGeometry: 'regular', discontinuity: 'regular', extremeDiscontinuity: 'regular',
    torsion: 'pending', extremeTorsion: 'pending', reentrantCorner: 'regular', diaphragmDiscontinuity: 'regular', nonParallel: 'regular',
  });
  assert.deepEqual([evaluation.factors.ia, evaluation.factors.ip, evaluation.factors.regularity, evaluation.factors.provisional], [1, 1, 'undetermined', true]);
  assert.equal(evaluation.restriction.status, 'pending');
  assert.ok(evaluation.checks.find((check) => check.id === 'torsion').requires.some((item) => /análisis sísmico/.test(item)));
});

test('after the analysis: stiffness, strength and torsion complete it, with Ia and Ip the least factors', () => {
  const story = (levelId, storyShear, drift) => ({ levelId, storyShear, centreOfMassDrift: drift });
  const response = (stiffness, ends) => ({ stiffness, ends, accidentalTorsion: true,
    wallShears: [{ wallId: 'M1X', levelId: 'N1', shear: 50 }, { wallId: 'M2X', levelId: 'N1', shear: 50 }] });
  const evaluation = evaluateIrregularities({
    edition: '2026', levels, plan: { walls, slabs: [rect(0, 0, 10, 8)] }, weights: { N1: 1000, N2: 1000, N3: 600 }, building: { category: 'C', zone: 4 },
    analysis: { reductionFactor: 6, rigidDiaphragm: true, allowableDrift: 0.005, directions: {
      // N1 is as soft as 60/100 of N2: soft, and extreme only below 60%.
      x: response([story('N1', 300, 0.005), story('N2', 200, 0.002), story('N3', 100, 0.001)], [{ levelId: 'N1', ends: [0.0009, 0.0005] }]),
      y: response([story('N1', 300, 0.001), story('N2', 200, 0.001), story('N3', 100, 0.001)], [{ levelId: 'N1', ends: [0.0003, 0.0003] }]),
    } },
    strength: { x: [{ levelId: 'N1', strength: 900 }, { levelId: 'N2', strength: 900 }, { levelId: 'N3', strength: 900 }], y: [{ levelId: 'N1', strength: 900 }, { levelId: 'N2', strength: 900 }, { levelId: 'N3', strength: 900 }] },
  });
  const byId = Object.fromEntries(evaluation.checks.map((check) => [check.id, check]));
  assert.equal(byId.softStory.status, 'irregular');
  assert.equal(byId.extremeSoftStory.status, 'regular');
  assert.equal(byId.weakStory.status, 'regular');
  // Irregular already, so article 50 takes 0.85 R: 0.0009 · 5.1 = 0.00459 > 0.0025, and 0.0009/0.0007 = 1.29 is not over 1.3.
  assert.equal(evaluation.displacementFactor, 0.85 * 6);
  assert.equal(byId.torsion.status, 'regular');
  assert.deepEqual([evaluation.factors.ia, evaluation.factors.ip, evaluation.factors.regularity, evaluation.factors.provisional], [0.75, 1, 'irregular', false]);
  assert.equal(evaluation.restriction.status, 'pass', 'C in zone 4 admits non-extreme irregularities');
  assert.equal(byId.discontinuity.status, 'regular');
});
