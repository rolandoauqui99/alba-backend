import assert from 'node:assert/strict';
import test from 'node:test';
import { RectangularBeam } from '../dist/numeric/RectangularBeam.js';

const beam = new RectangularBeam({ betaStart: 28, betaStep: 7, minimumSteelCoefficient: 0.7, crackingCoefficient: 0.62, concreteShearCoefficient: 0.17, minimumShearCoefficient: 0.062, minimumShearStress: 0.35, highShearCoefficient: 0.33, maximumShearCoefficient: 0.66, maximumSpacing: 600, smallBarDiameter: 19, minimumDevelopment: 300, developmentCoefficient: 1, sqrtStrengthCap: 8.3, depthSteelReference: 300 });

test('E.060 21.4.3: the shear of the nominal end moments over the clear span with the gravity shear, or 2.5 times the earthquake, the lesser', () => {
  const at = (seismicShear) => beam.capacityShear({ negativeMoment: 30e6, positiveMoment: 20e6, clearSpan: 1000, gravityShear: 10e3, seismicShear, analysisShear: 10e3 + seismicShear });
  assert.equal(at(40e3), 60e3, 'by the end moments: 50 kN over 1 m, and 10 kN of gravity');
  assert.equal(at(10e3), 35e3, 'by 2.5 times a small earthquake');
  assert.equal(beam.capacityShear({ negativeMoment: 1, positiveMoment: 1, clearSpan: 1000, gravityShear: 0, seismicShear: 0, analysisShear: 70e3 }), 70e3, 'never less than the analysis');
});

test('E.060 21.4.4.4: hoops within 2h of each end at d/4, 10 db, 24 dh or 300 mm; d/2 between', () => {
  assert.deepEqual(beam.seismicHoops({ depth: 400, effectiveDepth: 350, smallestBar: 12.7, hoop: 6.35, floor: 150, cap: 300 }), { endLength: 800, endSpacing: 127, middleSpacing: 175 });
  assert.equal(beam.seismicHoops({ depth: 300, effectiveDepth: 260, smallestBar: 16, hoop: 9.525, floor: 150, cap: 300 }).endSpacing, 150, 'd/4 need not be less than 150 mm');
});
