import assert from 'node:assert/strict';
import test from 'node:test';

import { E030_EDITION_IDS, e030Edition, e030_2018, e030_2026, units } from '../dist/index.js';

const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);

test('the 2018 edition is one a project can choose, with its legal source', () => {
  assert.deepEqual([...E030_EDITION_IDS].sort(), ['2018', '2026']);
  assert.equal(e030Edition('2018'), e030_2018);
  assert.equal(e030_2018.source.legalInstrument, 'RM 355-2018-VIVIENDA');
  assert.deepEqual(e030_2018.source.amendedBy, ['RM 043-2019-VIVIENDA']);
  assert.equal(e030_2018.source.status, 'superseded');
});

test('Tables 3 and 4: S by zone and profile, TP and TL by profile, no Vs30 interpolation, S4 a site study, no S5', () => {
  const { hazard } = e030_2018;
  assert.deepEqual(hazard.soilProfiles, ['S0', 'S1', 'S2', 'S3'], 'S4 has no parameters in Tables 3 and 4');
  assert.deepEqual(hazard.siteParameters(4, 'S2'), { soilFactor: 1.05, tpSeconds: 0.6, tlSeconds: 2, requiresSiteResponseAnalysis: false });
  assert.deepEqual(hazard.siteParameters(1, 'S3'), { soilFactor: 2, tpSeconds: 1, tlSeconds: 1.6, requiresSiteResponseAnalysis: false });
  assert.equal(hazard.siteParameters(3, 'S2', 540).soilFactor, 1.15, 'Vs30 does not move S');
  assert.equal(hazard.siteParameters(2, 'S4').requiresSiteResponseAnalysis, true);
  assert.throws(() => hazard.siteParameters(4, 'S5'), /S5/);
  assert.equal(hazard.zoneFactor(4), 0.45);
});

test('Article 14: C is 2.5 up to TP, with no short-period ramp', () => {
  const { hazard } = e030_2018;
  assert.equal(hazard.amplificationFactor(0.05, 0.4, 2.5), 2.5);
  near(e030_2026.hazard.amplificationFactor(0.05, 0.4, 2.5), 1 + 7.5 * 0.05 / 0.4);
  near(hazard.amplificationFactor(1, 0.4, 2.5), 2.5 * 0.4);
  near(hazard.amplificationFactor(3, 0.4, 2.5), 2.5 * 0.4 * 2.5 / 9);
  assert.equal(hazard.staticAmplificationFactor(0.05, 0.4, 2.5), 2.5);
});

test('Table 2: the ranges of Vs, N60 and Su of 2018', () => {
  const { hazard } = e030_2018;
  assert.equal(hazard.classifySoil({ vs30Mps: 520 }), 'S1');
  assert.equal(hazard.classifySoil({ vs30Mps: 500 }), 'S2', 'a shared bound takes the softer profile');
  assert.equal(hazard.classifySoil({ vs30Mps: 190 }), 'S2');
  assert.equal(hazard.classifySoil({ vs30Mps: 180 }), 'S3');
  assert.equal(hazard.classifySoil({ correctedN60: 15 }), 'S2');
  assert.equal(hazard.classifySoil({ undrainedShearStrength: units.quantity(0.04, 'MPa') }), 'S3');
  assert.equal(hazard.classifySoil({ exceptional: true }), 'S4');
});

test('Table 7: R0 of 4 for limited-ductility walls, none for inverted pendulums', () => {
  const { buildings } = e030_2018;
  assert.equal(buildings.basicReductionFactor('concrete-emdl'), 4);
  assert.equal(e030_2026.buildings.basicReductionFactor('concrete-emdl'), 3.5);
  assert.equal(buildings.basicReductionFactor('masonry'), 3);
  assert.throws(() => buildings.basicReductionFactor('inverted-pendulum'), /Table 7/);
  assert.equal(buildings.checkSystem('A2', 4, 'concrete-frame', 'S1')[0].status, 'fail');
  assert.equal(buildings.checkSystem('A2', 4, 'concrete-frame', 'S1')[0].clause, '17 y Tabla N° 6');
  assert.equal(buildings.checkSystem('A2', 4, 'concrete-frame', 'S1')[0].edition, '2018');
  assert.equal(e030_2018.systems.directionSystemParameters('concrete-emdl').r0, 4);
});

test('Table 11: 0.005 for limited-ductility walls; 33.2: s = 0.006 h, at least 3 cm', () => {
  const { driftAndSeparation } = e030_2018;
  assert.equal(driftAndSeparation.driftLimit('emdl'), 0.005);
  assert.equal(driftAndSeparation.checkDrift(0.004, 'masonry').clause, '32 y Tabla N° 11');
  near(driftAndSeparation.minimumBuildingSeparation(0.45, 1, 20), 0.12);
  near(driftAndSeparation.minimumBuildingSeparation(0.45, 1, 3), 0.03);
});

test('Table 9: a diaphragm is discontinuous below 25% of its net section', () => {
  const diaphragm = [{ grossArea: 100, openingArea: 10, netSectionRatio: { x: 0.3, y: 1 } }];
  assert.equal(e030_2018.irregularities.diaphragmIrregularity(diaphragm).status, 'regular');
  assert.equal(e030_2026.irregularities.diaphragmIrregularity(diaphragm).status, 'irregular');
  assert.equal(e030_2018.irregularities.diaphragmIrregularity([{ ...diaphragm[0], netSectionRatio: { x: 0.2, y: 1 } }]).clause, 'Tabla N° 9');
});

test('Article 30: three sets at least; with fewer than seven the design values are the largest', () => {
  const { timeHistory } = e030_2018;
  assert.equal(timeHistory.checkRecordSets(3).status, 'pass');
  assert.equal(e030_2026.timeHistory.checkRecordSets(3).status, 'fail');
  assert.equal(timeHistory.designValues(5), 'maximum');
  assert.equal(timeHistory.designValues(7), 'mean');
});

test('the two directions are never combined at 100/30 in 2018', () => {
  assert.throws(() => e030_2018.modalSpectral.directionalCombination(1, 1), /24\.1/);
  assert.throws(() => e030_2018.staticAnalysis.directionalCombination(1, 1), /24\.1/);
  // Said, not found by the error: 2018 keeps the directions apart, 2026 combines them (28.1).
  assert.equal(e030_2018.staticAnalysis.combinesDirections, false);
  assert.equal(e030_2018.modalSpectral.combinesDirections, false);
  assert.equal(e030_2026.staticAnalysis.combinesDirections, true);
  assert.equal(e030_2026.modalSpectral.combinesDirections, true);
});

test('Chapters VII and IX: footings tied below 0.15 MPa; no station for a small A1 building', () => {
  assert.equal(e030_2018.foundations.requiresFoundationConnection(2, 'S1', units.quantity(0.12, 'MPa')), true);
  assert.equal(e030_2026.foundations.requiresFoundationConnection(2, 'S1', units.quantity(0.12, 'MPa')), false);
  const input = { coveredArea: 500, category: 'A1', stories: 3, hasBaseIsolation: false, hasEnergyDissipation: false };
  assert.equal(e030_2018.instrumentation.requiredStations(input).total, 0);
});

test('Annex II as published: Aija splits into zones 3 and 4, Chiclayo is 4, Islay has its six districts', () => {
  const { zoning } = e030_2018;
  assert.equal(zoning.size, 1850);
  assert.equal(zoning.zone('Ancash', 'Aija', 'Aija'), 3);
  assert.equal(zoning.zone('Ancash', 'Aija', 'Succha'), 4);
  assert.equal(zoning.zone('Lambayeque', 'Chiclayo', 'Chiclayo'), 4);
  assert.equal(zoning.zone('Arequipa', 'Islay', 'Mollendo'), 4);
  assert.equal(zoning.zone('Amazonas', 'Chachapoyas', 'Levanto'), 2);
});
