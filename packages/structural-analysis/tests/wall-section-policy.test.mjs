import test from 'node:test';
import assert from 'node:assert/strict';
import { WideColumnSectionFactory, wallFrameSectionProperties } from '@app-alba/structural-core';
import { withWallSectionPolicy } from '@app-alba/structural-core/geometry/WallSectionPolicy';
import { wallFrameSection } from '@app-alba/structural-core/assembly/SillModelAssembler';

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) <= 1e-9 * Math.max(1, Math.abs(expected)), `${actual} != ${expected}`);
const material = { elasticModulus: 1, shearModulus: 0.4, poissonRatio: 0.25 };
const rect = (x0, y0, x1, y1) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
// A 4 x 0.2 wall in X with a flange, so area and gross area differ.
const flanged = [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 0.2 }, { x: 0.2, y: 0.2 }, { x: 0.2, y: 1 }, { x: 0, y: 1 }];
const section = new WideColumnSectionFactory().create({ id: 'M1', sectionPolygon: flanged, physicalPolygon: rect(0, 0, 4, 0.2), material }, 'x');

test('by default nothing changes: shape factor in the plane and the ratio about the other axis', () => {
  const p = wallFrameSectionProperties(section, 'x', 1e-8);
  close(p.as2, section.area * section.shearCorrection);
  close(p.as3, p.as2 * 1e-8);
  close(p.i33, section.bendingInertia);
  close(p.i22, p.i33 * 1e-8);
});

test('the in-plane shear area can be the gross one', () => {
  close(wallFrameSectionProperties(section, 'x', 1e-8, { inPlaneShearArea: 'gross' }).as2, 4 * 0.2);
});

test('the other axis can take the factor, the section or the area with its shape factor', () => {
  close(wallFrameSectionProperties(section, 'x', 1e-3).i22, section.bendingInertia * 1e-3);
  const own = wallFrameSectionProperties(section, 'x', 1e-8, { additional: { outOfPlaneInertia: 'section' } });
  close(own.i22, section.weakAxisInertia);
  assert.ok(own.i22 > 1e-3, 'a real inertia, not a residual');
  close(wallFrameSectionProperties(section, 'x', 1e-8, { additional: { outOfPlaneShearArea: 'effective' } }).as3, section.effectiveShearAreas.y);
  close(wallFrameSectionProperties(section, 'x', 1e-8, { additional: { outOfPlaneShearArea: 'gross' } }).as3, 4 * 0.2);
  assert.throws(() => wallFrameSectionProperties(section, 'x', 1e-8, { additional: { outOfPlaneInertia: 'nada' } }), /outOfPlaneInertia/);
});

test('walls in Y mirror the axes', () => {
  const vertical = new WideColumnSectionFactory().create({ id: 'M2', sectionPolygon: rect(0, 0, 0.2, 4), material }, 'y');
  const p = wallFrameSectionProperties(vertical, 'y', 1e-8, { additional: { outOfPlaneInertia: 'section', outOfPlaneShearArea: 'gross' } });
  close(p.i22, vertical.bendingInertia);
  close(p.i33, vertical.weakAxisInertia);
  close(p.as2, 4 * 0.2);
});

test('the choice travels with the model, so an engine reads the same values as the tables', () => {
  const model = { wallPiers: [{ wallId: 'M1', direction: 'x', section, outOfPlaneStiffnessRatio: 1e-8 }] };
  const options = { inPlaneShearArea: 'gross', additional: { outOfPlaneInertia: 'section', outOfPlaneShearArea: 'effective' } };
  const carried = withWallSectionPolicy(model, options).wallPiers[0].section;
  const expected = wallFrameSectionProperties(section, 'x', 1e-8, options);
  close(carried.analysisShearArea, expected.as2);
  close(carried.analysisWeakAxis.inertia, expected.i22);
  close(carried.analysisWeakAxis.shearArea, expected.as3);
  const frame = wallFrameSection(carried, 'x', 1e-8);
  close(frame.i22, expected.i22);
  close(frame.as3, expected.as3);
  close(frame.as2, expected.as2);
  close(frame.i33, expected.i33);
});

test('without choices the model carries the same values as before', () => {
  const carried = withWallSectionPolicy({ wallPiers: [{ wallId: 'M1', direction: 'x', section, outOfPlaneStiffnessRatio: 1e-8 }] }).wallPiers[0].section;
  close(carried.analysisShearArea, section.effectiveShearArea);
  close(carried.analysisWeakAxis.inertia, section.bendingInertia * 1e-8);
  close(carried.analysisWeakAxis.shearArea, section.effectiveShearArea * 1e-8);
});

test('the torsion of a wall: by the factor unless its own section is asked for, and the same for the model as for the sheets', () => {
  const wall = { id: 'M', sectionPolygon: [{ x: 0, y: 0 }, { x: 5.25, y: 0 }, { x: 5.25, y: 0.13 }, { x: 0, y: 0.13 }], material: { elasticModulus: 1, shearModulus: 0.4 } };
  const section = new WideColumnSectionFactory().create(wall, 'x');
  const residual = wallFrameSectionProperties(section, 'x', 1e-4);
  close(residual.torsion, section.bendingInertia * 1e-4);
  const own = wallFrameSectionProperties(section, 'x', 1e-4, { additional: { torsion: 'section' } });
  assert.ok(Math.abs(own.torsion / (5.25 * 0.13 ** 3 * (1 / 3 - 0.21 * (0.13 / 5.25))) - 1) < 0.002, String(own.torsion));
  assert.ok(own.torsion < section.bendingInertia / 100, 'nothing like an inertia of the section');
});

test('the torsion chosen reaches the element OpenSees builds, and the frames of a sill', async () => {
  const { assembleCase, buildArtifact } = await import('@app-alba/opensees-engine/strategies/OpenSees3DModelAssembly');
  const polygon = rect(0, 0, 5.25, 0.13);
  const own = new WideColumnSectionFactory().create({ id: 'M', sectionPolygon: polygon, material }, 'x');
  const model = withWallSectionPolicy({ id: 'm', loadCaseIds: ['C'], baseElevation: 0, nodes: [{ id: 'a', x: 0, y: 0, z: 0 }, { id: 'b', x: 0, y: 0, z: 3 }], fixedNodeIds: ['a'], floorConstraints: [], rigidArms: [], lintels: [], loads: [],
    wallPiers: [{ id: 'P', wallId: 'M', direction: 'x', startNodeId: 'a', endNodeId: 'b', section: own, outOfPlaneStiffnessRatio: 1e-4 }] }, { additional: { torsion: 'section' } });
  const expected = wallFrameSectionProperties(own, 'x', 1e-4, { additional: { torsion: 'section' } }).torsion;
  close(model.wallPiers[0].section.analysisTorsion, expected);
  close(wallFrameSection(model.wallPiers[0].section, 'x', 1e-4).torsion, expected);
  const elements = [];
  const ops = new Proxy({}, { get: (_, name) => (...args) => { if (name === 'element') elements.push(args); return 0; } });
  assembleCase({ ops }, model, buildArtifact(model, 'C'), false);
  close(elements[0][6], expected);
});
