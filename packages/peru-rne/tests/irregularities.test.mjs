import assert from 'node:assert/strict';
import test from 'node:test';

import {
  E030_2026, HEIGHT_IRREGULARITY_FACTORS, PLAN_IRREGULARITY_FACTORS, stiffnessIrregularities, strengthIrregularities, storyLateralStiffness,
  massIrregularity, verticalGeometryIrregularity, discontinuityIrregularities, torsionIrregularities, reentrantCornerIrregularity,
  diaphragmIrregularity, nonParallelIrregularity, irregularityFactors, pendingIrregularity,
} from '../dist/index.js';

const stories = (...values) => values.map((value, index) => ({ levelId: `N${index + 1}`, value }));

test('Tables 11 and 12 factors, as published in RM 183-2026-VIVIENDA', () => {
  assert.deepEqual(HEIGHT_IRREGULARITY_FACTORS, { softStory: 0.75, weakStory: 0.75, extremeSoftStory: 0.5, extremeWeakStory: 0.5, mass: 0.9, verticalGeometry: 0.9, discontinuity: 0.8, extremeDiscontinuity: 0.6 });
  assert.deepEqual(PLAN_IRREGULARITY_FACTORS, { torsion: 0.75, extremeTorsion: 0.6, reentrantCorner: 0.9, diaphragmDiscontinuity: 0.85, nonParallel: 0.9 });
});

test('stiffness: V/Δcm; soft below 70% of the storey above or 80% of the mean of three; extreme below 60% or 70%', () => {
  assert.equal(storyLateralStiffness(100, 0.002), 50000);
  assert.throws(() => storyLateralStiffness(100, 0), /positivo/);
  const [soft, extreme] = stiffnessIrregularities({ x: stories(69, 100), y: stories(100, 100, 100, 100) });
  assert.equal(soft.status, 'irregular');
  assert.equal(soft.governing.levelId, 'N1');
  assert.equal(soft.appliedFactor, 0.75);
  assert.equal(extreme.status, 'regular');
  const [, extremeToo] = stiffnessIrregularities({ x: stories(59, 100) });
  assert.equal(extremeToo.status, 'irregular');
  assert.equal(extremeToo.appliedFactor, 0.5);
  // Against the mean of the three above: 75 is 75% of the mean of 90, 100, 110 (100), above 70% of the storey above.
  const [meanSoft] = stiffnessIrregularities({ x: stories(75, 90, 100, 110) });
  assert.equal(meanSoft.status, 'irregular');
  assert.ok(meanSoft.findings.some((finding) => finding.label.includes('media') && finding.irregular));
  const [exactly] = stiffnessIrregularities({ x: stories(70, 100) });
  assert.equal(exactly.status, 'regular', '"menor que 70%": 70% is not irregular');
  assert.equal(stiffnessIrregularities({ x: stories(100) })[0].status, 'notApplicable');
});

test('strength: weak below 80% of the storey above, extreme below 65%', () => {
  const [weak, extreme] = strengthIrregularities({ x: stories(79, 100), y: stories(100, 100) });
  assert.deepEqual([weak.status, extreme.status], ['irregular', 'regular']);
  assert.equal(strengthIrregularities({ x: stories(64, 100) })[1].status, 'irregular');
  assert.equal(strengthIrregularities({ x: stories(80, 100) })[0].status, 'regular');
});

test('mass: over 1.5 times an adjacent floor, roofs and basements left out', () => {
  assert.equal(massIrregularity(stories(151, 100, 100)).status, 'irregular');
  assert.equal(massIrregularity(stories(150, 100, 100)).status, 'regular');
  assert.equal(massIrregularity([{ levelId: 'N1', value: 100 }, { levelId: 'N2', value: 100 }, { levelId: 'N3', value: 40, kind: 'roof' }]).status, 'regular', 'the lighter roof is not compared');
  assert.equal(massIrregularity([{ levelId: 'N1', value: 100 }, { levelId: 'N2', value: 40, kind: 'roof' }]).status, 'notApplicable');
});

test('vertical geometry: a plan dimension over 1.3 times an adjacent floor, in either direction', () => {
  const check = verticalGeometryIrregularity({ x: stories(20, 14), y: stories(10, 10) });
  assert.equal(check.status, 'irregular');
  assert.equal(check.governing.direction, 'x');
  assert.equal(verticalGeometryIrregularity({ x: stories(13, 10) }).status, 'regular');
});

test('discontinuity: misaligned over 25% and over 10% of the shear; extreme over 25% of the total; pending without shears', () => {
  const aligned = discontinuityIrregularities([{ id: 'M1', levelId: 'N2', direction: 'x', orientationChange: false, offsetRatio: 0.25 }]);
  assert.deepEqual(aligned.map((item) => item.status), ['regular', 'regular'], 'no misalignment: decided before the analysis');
  const pending = discontinuityIrregularities([{ id: 'M1', levelId: 'N2', direction: 'x', orientationChange: false, offsetRatio: 0.3 }]);
  assert.deepEqual(pending.map((item) => item.status), ['pending', 'pending']);
  assert.ok(pending[0].requires.length);
  const [ordinary, extreme] = discontinuityIrregularities([
    { id: 'M1', levelId: 'N2', direction: 'x', orientationChange: false, offsetRatio: 0.3, shearShare: 0.15 },
    { id: 'M2', levelId: 'N2', direction: 'x', orientationChange: true, offsetRatio: 0, shearShare: 0.12 },
  ]);
  assert.deepEqual([ordinary.status, extreme.status], ['irregular', 'irregular']);
  const small = discontinuityIrregularities([{ id: 'M1', levelId: 'N2', direction: 'x', orientationChange: true, offsetRatio: 0, shearShare: 0.08 }]);
  assert.deepEqual(small.map((item) => item.status), ['regular', 'regular']);
});

test('torsion: only rigid diaphragms and drifts over half of Table 14; Δmax/Δprom over 1.3, or 1.5 for the extreme', () => {
  const base = { rigidDiaphragm: true, allowableDrift: 0.005, displacementFactor: 0.75 * 6 };
  // Ends 0.0008 and 0.0004: 0.0008·4.5 = 0.0036 > 0.0025; ratio 0.0008/0.0006 = 1.33.
  const [torsion, extreme] = torsionIrregularities({ ...base, stories: [{ levelId: 'N1', direction: 'x', ends: [0.0008, 0.0004] }] });
  assert.deepEqual([torsion.status, extreme.status], ['irregular', 'regular']);
  assert.ok(Math.abs(torsion.governing.value - 4 / 3) < 1e-12);
  const small = torsionIrregularities({ ...base, stories: [{ levelId: 'N1', direction: 'x', ends: [0.0005, 0.0001] }] });
  assert.deepEqual(small.map((item) => item.status), ['notApplicable', 'notApplicable'], '0.0005·4.5 = 0.00225, not over 0.0025');
  assert.equal(torsionIrregularities({ ...base, rigidDiaphragm: false, stories: [] })[0].status, 'notApplicable');
  assert.equal(torsionIrregularities({ ...base, stories: [{ levelId: 'N1', direction: 'y', ends: [0.001, 0.0002] }] })[1].status, 'irregular');
});

test('re-entrant corners: both dimensions over 20% of the plan', () => {
  assert.equal(reentrantCornerIrregularity([], { x: 20, y: 10 }).status, 'regular');
  assert.equal(reentrantCornerIrregularity([{ x: 5, y: 3 }], { x: 20, y: 10 }).status, 'irregular');
  assert.equal(reentrantCornerIrregularity([{ x: 5, y: 2 }], { x: 20, y: 10 }).status, 'regular', '2 m is 20%: not over it');
});

test('diaphragm: openings over 50% of the gross area, or a net section under 50%; the qualitative case is left to the engineer', () => {
  const ok = diaphragmIrregularity([{ grossArea: 100, openingArea: 10, netSectionRatio: { x: 0.8, y: 0.6 } }]);
  assert.equal(ok.status, 'regular');
  assert.match(ok.justification, /criterio del proyectista/);
  assert.equal(diaphragmIrregularity([{ grossArea: 100, openingArea: 51, netSectionRatio: { x: 1, y: 1 } }]).status, 'irregular');
  assert.equal(diaphragmIrregularity([{ grossArea: 100, openingArea: 0, netSectionRatio: { x: 0.49, y: 1 } }]).governing.direction, 'x');
});

test('non-parallel systems: not under 30°, nor under 10% of the storey shear', () => {
  assert.equal(nonParallelIrregularity([{ id: 'M1', levelId: 'N1', direction: 'x', angleDegrees: 29 }]).status, 'regular');
  assert.equal(nonParallelIrregularity([{ id: 'M1', levelId: 'N1', direction: 'x', angleDegrees: 45 }]).status, 'pending');
  assert.equal(nonParallelIrregularity([{ id: 'M1', levelId: 'N1', direction: 'x', angleDegrees: 45, shearShare: 0.09 }]).status, 'regular');
  assert.equal(nonParallelIrregularity([{ id: 'M1', levelId: 'N1', direction: 'x', angleDegrees: 45, shearShare: 0.1 }]).status, 'irregular');
});

test('Ia and Ip: the least factor of each table, never multiplied; provisional while a check is pending', () => {
  const [soft, extremeSoft] = stiffnessIrregularities({ x: stories(55, 100) });
  const mass = massIrregularity(stories(160, 100));
  const [torsion] = torsionIrregularities({ rigidDiaphragm: true, allowableDrift: 0.005, displacementFactor: 4.5, stories: [{ levelId: 'N1', direction: 'x', ends: [0.0008, 0.0004] }] });
  const factors = irregularityFactors([soft, extremeSoft, mass, torsion]);
  assert.equal(factors.ia, 0.5, 'min(0.75, 0.5, 0.9), not their product');
  assert.equal(factors.ip, 0.75);
  assert.equal(factors.regularity, 'irregular');
  assert.equal(factors.provisional, false);
  const waiting = irregularityFactors([massIrregularity(stories(100, 100)), pendingIrregularity('torsion', ['Derivas'])]);
  assert.deepEqual([waiting.ia, waiting.ip, waiting.regularity, waiting.provisional], [1, 1, 'undetermined', true]);
});

test('Table 13: extreme irregularities, whatever the check that found them', () => {
  const e030 = new E030_2026();
  assert.equal(e030.buildings.checkIrregularityRestriction('B', 4, ['extremeDiscontinuity'], [], 3, 8).status, 'fail');
  assert.equal(e030.buildings.checkIrregularityRestriction('B', 4, ['softStory'], [], 3, 8).status, 'pass');
  assert.equal(e030.buildings.checkIrregularityRestriction('C', 2, ['extremeSoftStory'], [], 2, 8).status, 'pass', 'up to 2 storeys or 8 m');
});

test('Table 10 systems, each with its material and Table 14 drift row; R0 from the one place that holds it', async () => {
  const { STRUCTURAL_SYSTEMS, structuralSystem, CLASSIFIED_BY_ANALYSIS } = await import('../dist/index.js');
  const e030 = new E030_2026();
  assert.equal(STRUCTURAL_SYSTEMS.length, 13);
  assert.deepEqual(['masonry', 'concrete-wall', 'concrete-dual', 'steel-smf'].map((id) => e030.buildings.basicReductionFactor(id)), [3, 6, 7, 8]);
  assert.equal(structuralSystem('masonry').driftMaterial, 'masonry');
  assert.equal(structuralSystem('concrete-emdl').driftMaterial, 'emdl');
  assert.equal(structuralSystem('earth').driftMaterial, undefined);
  assert.ok(CLASSIFIED_BY_ANALYSIS.has('concrete-dual') && !CLASSIFIED_BY_ANALYSIS.has('masonry'));
  for (const system of STRUCTURAL_SYSTEMS) if (system.id !== 'earth') assert.ok(e030.buildings.basicReductionFactor(system.id) > 0);
});
