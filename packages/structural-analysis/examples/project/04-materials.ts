import { units } from '@app-alba/engineering-units';
import type { ProjectAnalysisOptions } from '../../dist/index.js';

const fc = 210; // kgf/cm2: single concrete for lintels, soleras and transformed columns.
const concreteE = units.convert(150e3 * Math.sqrt(fc), 'tf/m2', 'kPa');
const poisson = 0.25;
const specificWeights = {
  masonry: units.convert(1.8, 'tf/m3', 'kN/m3'), //albañileria
  concrete: units.convert(2.4, 'tf/m3', 'kN/m3'), //concreto
  plaster: units.convert(2.0, 'tf/m3', 'kN/m3'), //tarrajeo
};

export const fm = 650;
const Em =  500*fm;
const vm = 0.20;
const Gm = Em / (2 * (1 + vm));

/** E/G/f'c in kPa (= kN/m2); weights in kN/m3. */
export const materials: ProjectAnalysisOptions['materials'] = {
  masonry: {
    elasticModulus: units.convert(Em, 'tf/m2', 'kPa'),
    shearModulus: units.convert(Gm, 'tf/m2', 'kPa'),
    poissonRatio: vm, weightPerVolume: specificWeights.masonry,
  },
  concrete: {
    compressiveStrength: units.convert(fc, 'kgf/cm2', 'kPa'),
    elasticModulus: concreteE, shearModulus: concreteE / (2 * (1 + poisson)),
    poissonRatio: poisson, weightPerVolume: specificWeights.concrete,
  },
  specificWeights,
};
