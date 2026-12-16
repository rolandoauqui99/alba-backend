import { everyLintel } from './lintel-depths.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { e030_2026, e070_2006 } from '@app-alba/peru-rne';
import { buildingProjectOptions,buildingProjectModelOptions } from '../dist/project.js';

const layer = (name) => ({ type: 'layer', values: [{ name }] });
const settings = (overrides = {}) => ({
  id: 'ALBA',
  outputDirectory: 'C:/salida',
  reportUnits: { force: 'tf', length: 'm' },
  wallMaterial: { elasticModulus: 2.5e6, shearModulus: 1e6, poissonRatio: 0.25 },
  lintelMaterial: { elasticModulus: 2e7, shearModulus: 8e6, poissonRatio: 0.2 },
  seismic: { level: 'moderate', irregularityHeightFactor: 1, irregularityPlanFactor: 1, accidentalTorsion: true },
  documents: { workbook: true, wallTransformationWord: false, drawSections: false, drawTributary: false },
  building: {
    levels: [{ id: 'N1', wallHeight: 2.6 }, { id: 'N2', wallHeight: 2.6 }],
    typicalFloor: {
      sources: { wallsX: layer('MX'), wallsY: layer('MY'), lintels: layer('DINTEL'), columns: layer('COL') },
      liveLoadPerArea: 2, lintelDepths: everyLintel(0.3), plasterThickness: 0.015, slab: { type: 'bidirectional' },
    },
    slabThickness: 0.2,
    seismicLiveLoadFactor: 0.25,
    specificWeights: { masonry: 18, concrete: 24, plaster: 20 },
    masonryUnit: { unitClass: 'Ladrillo IV', table9Unit: 'clay-king-kong-industrial', material: 'clay', geometry: 'solid', production: 'industrial', grout: 'none' },
    seismicParameters: { edition: '2026', zone: 4, soilProfile: 'S1', category: 'C' },
  },
  ...overrides,
});

test('maps building settings to the project workflow without changing the inputs', () => {
  const project = buildingProjectOptions(settings());
  assert.deepEqual(project.geometry.layers, { wallsX: { name: 'MX' }, wallsY: { name: 'MY' }, lintels: { name: 'DINTEL' }, columns: { name: 'COL' } });
  assert.deepEqual(project.geometry.slab, { type: 'bidirectional', thickness: 0.2 });
  assert.equal(project.materials.masonry.weightPerVolume, project.materials.specificWeights.masonry);
  assert.equal(project.materials.concrete.weightPerVolume, project.materials.specificWeights.concrete);
  // Reports follow the selected units; the model and the code checks stay in kN–m.
  assert.deepEqual(project.reportUnits, { force: 'tf', length: 'm' });
  // f'm of Table 9 in kPa, as the axial service expects.
  assert.equal(project.metering.axial.fm, e070_2006.materials.table9Properties('clay-king-kong-industrial').masonryCompressiveStrengthMpa * 1000);
  assert.equal(project.metering.axial.density, undefined, 'the workflow measures Ap from the plan');
});

test('resolves the E.030 static parameters from the declared site and height', () => {
  const { seismic } = buildingProjectOptions(settings());
  const height = 2 * (2.6 + 0.2);
  const period = e030_2026.staticAnalysis.approximatePeriod(height, 'masonryDualOrWalls');
  const site = e030_2026.hazard.siteParameters(4, 'S1');
  assert.equal(seismic.periodSeconds, period);
  assert.equal(seismic.zoneFactor, 0.45);
  assert.equal(seismic.soilFactor, site.soilFactor);
  assert.equal(seismic.amplificationFactor, e030_2026.hazard.staticAmplificationFactor(period, site.tpSeconds, site.tlSeconds));
  assert.equal(seismic.reductionFactor, 6);
  assert.equal(seismic.torsion.accidental.enabled, true);
  assert.equal(buildingProjectOptions(settings({ seismic: { ...settings().seismic, level: 'severe' } })).seismic.reductionFactor, 3);
});

test('rejects settings the workflow cannot represent', () => {
  const noColumns = settings();
  delete noColumns.building.typicalFloor.sources.columns;
  assert.throws(() => buildingProjectOptions(noColumns), /columnas/);
  const twoLayers = settings();
  twoLayers.building.typicalFloor.sources.wallsX = { type: 'layer', values: [{ name: 'A' }, { name: 'B' }] };
  assert.throws(() => buildingProjectOptions(twoLayers), /Muros X/);
});


test('model settings never read the seismic configuration or metering values',()=>{
 const input=settings();Object.defineProperty(input,'seismic',{get(){throw new Error('No seismic evaluation during modeling');}});
 Object.defineProperty(input.building.typicalFloor,'liveLoadPerArea',{get(){throw new Error('No load evaluation during modeling');}});
 const model=buildingProjectModelOptions(input);
 assert.ok(model.geometry.levels.length>0);assert.ok(!('seismic' in model));assert.ok(!('metering' in model));
});

test('in-memory model options accept no output folder',()=>{
 const input=settings({outputDirectory:''});
 assert.equal(buildingProjectModelOptions(input).outputDirectory,'');
});


test('per-panel regimes reach both the modeling configuration and the metering workflow without changing global defaults',()=>{
 const input=settings();
 input.building.typicalFloor.slabAssignments=[{panelId:'panel:test',regime:{type:'unidirectional',spanDirection:'y',selfWeightPerArea:3}}];
 const mapped=buildingProjectOptions(input);
 assert.deepEqual(mapped.geometry.slabAssignments,input.building.typicalFloor.slabAssignments);
 assert.equal(mapped.geometry.slab.type,'bidirectional');
});


test('maximum panel thickness drives model story references and soleras independently of old level overrides',()=>{
 const input=settings();input.building.slabReferencePolicy='maximum-panel-thickness';
 input.building.typicalFloor.slabAssignments=[{panelId:'a',regime:{type:'bidirectional',thickness:.12}},{panelId:'b',regime:{type:'bidirectional',thickness:.30}}];
 input.building.levels=[{id:'N1',wallHeight:2.6,elevation:10,bondBeamDepth:.8},{id:'N2',wallHeight:2.4,elevation:20,bondBeamDepth:.9}];
 const model=buildingProjectModelOptions(input);
 assert.equal(model.geometry.slab.thickness,.30);
 assert.ok(Math.abs(model.geometry.levels[1].elevation-5.6)<1e-12);
 assert.ok(model.geometry.levels.every(level=>level.bondBeamDepth===.30));
});

test('the number format reaches the options as data, and only when the project has one', () => {
  const numberFormat = { decimals: 4, categoryDecimals: {}, decimalSeparator: ',', thousandsSeparator: '.', trailingZeros: true };
  const withFormat = buildingProjectModelOptions({ ...settings(), numberFormat });
  assert.deepEqual(withFormat.numberFormat, numberFormat);
  assert.equal(JSON.stringify(withFormat.numberFormat), JSON.stringify(numberFormat));
  assert.equal('numberFormat' in buildingProjectModelOptions(settings()), false);
});

test('the wall section choices reach the model as its modelling options', () => {
  const wallSections = { inPlaneShearArea: 'gross', weakAxisInertia: 'section', weakAxisShearArea: 'effective', weakAxisFactor: 1e-6 };
  assert.deepEqual(buildingProjectModelOptions({ ...settings(), wallSections }).modeling, {
    outOfPlaneStiffnessRatio: 1e-6,
    wallSections: { inPlaneShearArea: 'gross', additional: { outOfPlaneInertia: 'section', outOfPlaneShearArea: 'effective' } },
  });
  const factor = buildingProjectModelOptions({ ...settings(), wallSections: { ...wallSections, weakAxisInertia: 'factor', weakAxisShearArea: 'factor' } }).modeling.wallSections.additional;
  assert.deepEqual(factor, { outOfPlaneInertia: 'residual', outOfPlaneShearArea: 'residual' });
  assert.equal('modeling' in buildingProjectModelOptions(settings()), false);
});

test('options can be prepared without a results folder; what writes files asks for it', () => {
  assert.equal(buildingProjectOptions(settings({ outputDirectory: '' })).outputDirectory, '');
});

test('the accidental eccentricity and the CQC damping are the engineer\'s, E.030\'s 0.05 when not given', () => {
  const base = buildingProjectOptions(settings({ seismic: { ...settings().seismic, method: 'modal-spectral' } })).seismic;
  assert.equal(base.torsion.accidental.ratio, 0.05);
  assert.equal(base.modal.dampingRatio, undefined, 'omitted: the workflow takes 0.05');
  const chosen = buildingProjectOptions(settings({ seismic: { ...settings().seismic, method: 'modal-spectral', accidentalEccentricityRatio: 0.04, modal: { dampingRatio: 0.03 } } })).seismic;
  assert.equal(chosen.torsion.accidental.ratio, 0.04);
  assert.equal(chosen.modal.dampingRatio, 0.03);
});

test('the combinations of the engineer reach the analysis as they are; none, none', () => {
  assert.equal(buildingProjectOptions(settings()).seismic.torsion.combinations, undefined);
  const base = settings(), combinations = [{ id: 'ENV_X', type: 'absolute', design: 'x', terms: [{ caseId: 'SX', factor: 1 }, { caseId: 'SY', factor: 0.3 }] }];
  assert.deepEqual(buildingProjectOptions({ ...base, seismic: { ...base.seismic, combinations } }).seismic.torsion.combinations, combinations);
});

test('the analysis cases to run reach the analysis: the static ones by their patterns, the spectral ones as modal cases', () => {
  const base = settings(), cases = [
    { id: 'SX', type: 'static', patterns: [{ pattern: 'SX', factor: 1 }] },
    { id: 'EX', type: 'spectrum', direction: 'x', eccentricity: 0.05 },
  ];
  const seismic = buildingProjectOptions({ ...base, seismic: { ...base.seismic, cases } }).seismic;
  assert.deepEqual(seismic.torsion.staticCases, [{ id: 'SX', patterns: [{ pattern: 'SX', factor: 1 }] }]);
  assert.deepEqual(seismic.modal.cases, [{ id: 'EX', direction: 'x', eccentricity: 0.05 }]);
  const patterns = [{ id: 'SX', type: 'seismic', direction: 'x' }, { id: 'TX10', type: 'torsion', direction: 'x', eccentricityRatio: 0.1 }];
  assert.deepEqual(buildingProjectOptions({ ...base, seismic: { ...base.seismic, patterns } }).seismic.torsion.patterns, patterns, 'the patterns reach the analysis as they are');
  assert.equal(buildingProjectOptions({ ...base, seismic: { ...base.seismic, cases: cases.slice(0, 1) } }).seismic.modal, undefined, 'no spectral case, no modal analysis');
});
