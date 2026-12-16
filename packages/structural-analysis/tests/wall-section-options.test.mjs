import test from 'node:test';
import assert from 'node:assert/strict';
import { EtabsClient } from 'csi-ts';
import { WideColumnSectionFactory, Etabs3DStaticStrategy, SpatialWideColumnModelAssembler, withWallShearAreaMode } from '../dist/index.js';
import { etabsWallSectionProperties } from '../dist/strategies/etabs/EtabsWallSectionProperties.js';
import { material, rectangle, spatialSampleInput } from './fixture.mjs';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-10, `${a} != ${b}`);

test('gross shear area is physical L*t without transformed flanges/columns or k, in the correct local direction', () => {
  for (const direction of ['x', 'y']) {
    const section = new WideColumnSectionFactory().create({ id: 'W', material,
      sectionPolygon: direction === 'x' ? rectangle(-1, 5, -0.3, 0.3) : rectangle(-0.3, 0.3, -1, 5),
      physicalPolygon: direction === 'x' ? rectangle(0, 4, 0, 0.2) : rectangle(0, 0.2, 0, 4),
    }, direction);
    const effective = etabsWallSectionProperties(section, direction, 1e-8);
    const gross = etabsWallSectionProperties(section, direction, 1e-8, { inPlaneShearArea: 'gross' });
    near(gross[direction === 'x' ? 'as2' : 'as3'], 0.8);
    near(effective[direction === 'x' ? 'as2' : 'as3'], section.area * section.shearCorrection);
    near(gross.area, 3.6);
    assert.equal(gross.area, effective.area);
    assert.equal(gross.i22, effective.i22);
    assert.equal(gross.i33, effective.i33);
  }
});

test('additional properties are individually selectable; outside shear uses the other @rolandoauqui99/geometry-ts factor', () => {
  const section = new WideColumnSectionFactory().create({ id: 'T', material,
    sectionPolygon: [{x:0,y:0},{x:4,y:0},{x:4,y:0.2},{x:2.2,y:0.2},{x:2.2,y:2},{x:1.8,y:2},{x:1.8,y:0.2},{x:0,y:0.2}],
    physicalPolygon: rectangle(0, 4, 0, 0.2),
  }, 'x');
  const none = etabsWallSectionProperties(section, 'x', 1e-8, { additional: {
    outOfPlaneShearArea: 'none', torsion: false, radiiOfGyration: false, elasticSectionModuli: false, plasticSectionModuli: false,
  } });
  assert.deepEqual([none.as3, none.torsion, none.r22, none.r33, none.s22, none.s33, none.z22, none.z33], [0,0,0,0,0,0,0,0]);
  const full = etabsWallSectionProperties(section, 'x', 1e-8, { additional: {
    outOfPlaneShearArea: 'effective', torsion: 0.01, radiiOfGyration: true,
    elasticSectionModuli: { s22: 0.2, s33: 0.3 }, plasticSectionModuli: { z22: 0.4, z33: 0.5 },
  } });
  assert.equal(full.as2, section.effectiveShearAreas.x);
  assert.equal(full.as3, section.effectiveShearAreas.y);
  assert.deepEqual([full.torsion, full.s22, full.s33, full.z22, full.z33], [0.01, 0.2, 0.3, 0.4, 0.5]);
  near(full.r22, Math.sqrt(full.i22 / section.area));
});

test('selected analysis area is retained in the shared model without mutating @rolandoauqui99/geometry-ts geometric properties', () => {
  const model = new SpatialWideColumnModelAssembler().assemble(spatialSampleInput());
  const original = JSON.stringify(model);
  const selected = withWallShearAreaMode(model, 'gross');
  assert.equal(JSON.stringify(model), original);
  for (const pier of selected.wallPiers) {
    near(pier.section.analysisShearArea, pier.section.displayLength * pier.section.displayThickness);
    assert.equal(etabsWallSectionProperties(pier.section, pier.direction, pier.outOfPlaneStiffnessRatio)[pier.direction === 'x' ? 'as2' : 'as3'], pier.section.analysisShearArea);
  }
});

test('invalid options abort before ETABS requests; gross area and disabled extras reach SetGeneral', async () => {
  const model = new SpatialWideColumnModelAssembler().assemble(spatialSampleInput());
  const calls = [];
  const client = new EtabsClient({ request: async message => {
    calls.push(message);
    if (message.api === 'cPropMaterial' && message.method === 'GetNameList') return { myName: ['REBAR_DEFAULT'] };
    if (message.api === 'cPropRebar' && message.method === 'GetNameList') return { myName: ['#3', '#4'] };
    if (message.method === 'GetTypeRebar') return { myType: message.parameters.Name.startsWith('SOLERA') ? 2 : 1 };
    if (message.method === 'AddCartesian' || (message.api === 'cFrameObj' && message.method === 'AddByPoint')) return { name: message.parameters.UserName };
  } });
  for (const wallSections of [{ inPlaneShearArea: 'other' }, { additional: { torsion: -1 } }, { additional: { elasticSectionModuli: { s22: NaN, s33: 1 } } }]) {
    await assert.rejects(new Etabs3DStaticStrategy(client, { wallSections }).createModel(model), /invalida|invalidas|effective/);
    assert.deepEqual(calls, []);
  }
  await new Etabs3DStaticStrategy(client, { wallSections: { inPlaneShearArea: 'gross', additional: {
    outOfPlaneShearArea: 'none', torsion: false, radiiOfGyration: false,
  } } }).createModel(model);
  const x = calls.find(c => c.method === 'SetGeneral' && c.parameters.Name === 'MX-S-1').parameters;
  const y = calls.find(c => c.method === 'SetGeneral' && c.parameters.Name === 'MY-W').parameters;
  near(x.As2, 0.4); near(y.As3, 0.8);
  assert.deepEqual([x.As3, y.As2, x.Torsion, x.R22, x.R33], [0, 0, 0, 0, 0]);
  assert.ok(x.Area > 0 && x.I22 > 0 && x.I33 > 0);
});
