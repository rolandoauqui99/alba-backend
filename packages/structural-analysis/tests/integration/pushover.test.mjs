import assert from 'node:assert/strict';
import test from 'node:test';
import { inspectNativeBackend } from 'opensees-ts';
import { OpenSees3DStaticStrategy, SpatialWideColumnModelAssembler } from '../../dist/index.js';
import { OpenSeesPushover } from '@app-alba/opensees-engine';
import { confinedMasonryBackbone } from '@app-alba/structural-core/seismic/pushover/ConfinedMasonryBackbone';
import { material, spatialSampleInput } from '../fixture.mjs';

const availability = inspectNativeBackend();
const native = { skip: availability.available ? false : availability.reason };
// The spring holds the freedoms of a wall other than its shear in plane with 10⁴ times the wall's stiffness: the
// elastic push matches the linear analysis to that, about 0.01%.
const SPRING_PENALTY = 2e-4;
const near = (a, b, tolerance) => assert.ok(Math.abs(a - b) <= tolerance * Math.abs(b), `${a} != ${b}`);

const model = () => new SpatialWideColumnModelAssembler().assemble(spatialSampleInput());
// The shape of SX of the fixture: 10, 20 and 30 kN.
const pattern = { N1: 1 / 6, N2: 2 / 6, N3: 3 / 6 };
const xWalls = ['MX-S-1', 'MX-S-2', 'MX-N-1', 'MX-N-2'];
const walls = (crackingShear) => ['N1', 'N2', 'N3'].flatMap((levelId) => [...xWalls, 'MY-W', 'MY-E'].map((wallId) => ({ wallId, levelId, crackingShear })));
const definition = (overrides) => ({ direction: 'x', sense: 1, pattern, walls: walls(100), sills: [], targetRoofDrift: 0.03, steps: 300, stopAtStrengthShare: 0.8, ...overrides });

test('before any wall cracks, the pushover is the linear analysis of the same forces', native, async () => {
  const linear = await new OpenSees3DStaticStrategy().analyze(model());
  const roof = linear.cases.find((item) => item.caseId === 'SX').levels.find((level) => level.levelId === 'N3').ux;
  const result = new OpenSeesPushover().analyze(model(), definition({ walls: walls(1e6), targetRoofDrift: 1e-4, steps: 4 }));
  const first = result.curve[0];
  near(first.baseShear / first.roofDisplacement, 60 / roof, SPRING_PENALTY);
  assert.equal(result.stop, 'target');
  assert.ok(result.walls.every((wall) => wall.reached.cracking === undefined));
});

test('cracked, the first storey reaches the peak of its walls and the push stops past it', native, () => {
  const result = new OpenSeesPushover().analyze(model(), definition({}));
  const peak = Math.max(...result.curve.map((point) => point.baseShear));
  const first = result.walls.filter((wall) => wall.levelId === 'N1' && xWalls.includes(wall.wallId));
  const strength = first.reduce((sum, wall) => sum + wall.backbone.peak.force, 0);
  assert.equal(strength, 4 * confinedMasonryBackbone(100, 1).peak.force);
  // The rest of the model, elastic, adds a little: the lintels and the walls out of their plane.
  assert.ok(peak >= 0.98 * strength && peak <= 1.1 * strength, `${peak} vs ${strength}`);
  for (const wall of first) assert.ok(wall.reached.cracking < wall.reached.peak, wall.wallId);
  assert.equal(result.stop, 'strength', result.stopReason);
  assert.ok(result.curve.at(-1).drifts.N1 > result.curve.at(-1).drifts.N3, 'the damage concentrates in the first storey');
});

test('a symmetric building gives the same curve pushed either way', native, () => {
  const ahead = new OpenSeesPushover().analyze(model(), definition({ targetRoofDrift: 0.002, steps: 40 }));
  const back = new OpenSeesPushover().analyze(model(), definition({ sense: -1, targetRoofDrift: 0.002, steps: 40 }));
  assert.equal(ahead.curve.length, back.curve.length);
  ahead.curve.forEach((point, i) => near(back.curve[i].baseShear, point.baseShear, 1e-6));
});

test('the envelope of Alcocer et al. (2013): equations (11), (15), (18) and (21) with x = 0.25', () => {
  const backbone = confinedMasonryBackbone(100, 50_000), dagr = 100 / 50_000;
  near(backbone.cracking.displacement, dagr, 1e-12);
  near(backbone.peak.force, 125, 1e-12);
  near(backbone.peak.displacement, 4 * 1.25 * dagr, 1e-12);
  near(backbone.ultimate.force, 100, 1e-12);
  near(backbone.ultimate.displacement, 7.11 * 1.25 * dagr, 1e-3);
  near(backbone.last.force, 50, 1e-12);
  near(backbone.last.displacement, 13.33 * 1.25 * dagr, 1e-3);
  // (19): the descending branch of the paper, 0.0643 Ke, through the ultimate point and the last.
  near((backbone.peak.force - backbone.last.force) / (backbone.last.displacement - backbone.peak.displacement), 0.0643 * 50_000, 1e-3);
  near(backbone.peak.displacement + 0.2 * backbone.peak.force / (0.0643 * 50_000), backbone.ultimate.displacement, 1e-3);
});

// The fixture of the sills: walls split by a sill, rigid zones in the upper storeys, and a sill post in the first.
const withSills = () => {
  const base = spatialSampleInput(), concrete = { ...material, elasticModulus: material.elasticModulus * 10, shearModulus: material.shearModulus * 10 };
  return new SpatialWideColumnModelAssembler().assemble({ ...base, lintels: base.lintels.map((frame) => ({ ...frame, material: concrete })),
    slabThickness: 0.2, solera: { width: 0.2, depth: 0.2, material: concrete, stiffnessFactor: 1e4 },
    sills: base.levels.map((level) => ({ id: `A1:${level.id}`, tag: 'A1', levelId: level.id, direction: 'x', wallAId: 'MX-S-1', wallBId: 'MX-S-2',
      startFace: { x: 2, y: 0.1 }, endFace: { x: 4, y: 0.1 }, width: 0.2, depth: 1, height: 1, material })) });
};
const sillPost = (crackingShear) => [{ frameId: 'SILL:A1:N1', crackingShear }];

test('walls split by sills, rigid zones and the sill post: elastic, still the linear analysis', native, async () => {
  const linear = await new OpenSees3DStaticStrategy().analyze(withSills());
  const roof = linear.cases.find((item) => item.caseId === 'SX').levels.find((level) => level.levelId === 'N3').ux;
  const result = new OpenSeesPushover().analyze(withSills(), definition({ walls: walls(1e6), sills: sillPost(1e6), targetRoofDrift: 1e-4, steps: 4 }));
  near(result.curve[0].baseShear / result.curve[0].roofDisplacement, 60 / roof, SPRING_PENALTY);
  const sill = result.walls.find((wall) => wall.kind === 'sill');
  assert.equal(sill.wallId, 'SILL:A1:N1');
  assert.ok(Math.abs(sill.height - 1) < 1e-9);
  const split = result.walls.find((wall) => wall.wallId === 'MX-S-1' && wall.levelId === 'N1');
  assert.ok(Math.abs(split.height - 3) < 1e-9, 'the wall is its whole height, pier and continuation');
});

test('with the sill post cracking too, the strength of the building is bounded by its first storey', native, () => {
  const result = new OpenSeesPushover().analyze(withSills(), definition({ sills: sillPost(30) }));
  const peak = Math.max(...result.curve.map((point) => point.baseShear));
  const first = result.walls.filter((wall) => wall.levelId === 'N1' && wall.direction === 'x');
  const strength = first.reduce((sum, wall) => sum + wall.backbone.peak.force, 0);
  assert.equal(result.walls.find((wall) => wall.kind === 'sill').backbone.peak.force, 30, 'no dowels: Vmáx = Vm');
  assert.ok(peak <= 1.1 * strength, `${peak} vs ${strength}`);
  assert.equal(result.stop, 'strength', result.stopReason);
});
