import { everyLintel } from './lintel-depths.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { EtabsClient } from 'csi-ts';
import { inspectNativeBackend } from 'opensees-ts';
import { SpatialWideColumnModelAssembler, Etabs3DStaticStrategy, OpenSees3DStaticStrategy, AutoCadSpatialModelSource } from '../dist/index.js';
import { prepareEtabsGroups } from '../dist/strategies/etabs/EtabsGroupWriter.js';
import { planEtabsPropertyNames } from '../dist/strategies/etabs/EtabsPropertyNaming.js';
import { spatialSampleInput, material } from './fixture.mjs';

function input() {
  const base = spatialSampleInput();
  const concrete = { ...material, elasticModulus: material.elasticModulus * 10, shearModulus: material.shearModulus * 10 };
  return { ...base, lintels: base.lintels.map(frame => ({ ...frame, material: concrete })),
    slabThickness: 0.2, solera: { width: 0.2, depth: 0.2, material: concrete, stiffnessFactor: 1e4 },
    sills: base.levels.map(level => ({ id: `A1:${level.id}`, tag: 'A1', levelId: level.id, direction: 'x',
      wallAId: 'MX-S-1', wallBId: 'MX-S-2', startFace: { x: 2, y: 0.1 }, endFace: { x: 4, y: 0.1 },
      width: 0.2, depth: 1, height: 1, material })) };
}

test('lower sill has two interface hinges; upper sills replace the beam below without duplicate members', () => {
  // The beam below with the slab beside it, 4 thicknesses a side: what a lintel with its collaborating slab is.
  const data = input(); data.lintels = data.lintels.map(frame => ({ ...frame, slab: { perSide: 4, sides: [0.2, 0.2] } }));
  const model = new SpatialWideColumnModelAssembler().assemble(data);
  assert.equal(model.lintels.length, 6);
  assert.equal(model.lintels.filter(frame => frame.role === 'sill').length, 2);
  assert.deepEqual(model.lintels.filter(frame => frame.role === 'sill').map(frame => frame.levelId), ['N1', 'N2']);
  assert.ok(model.lintels.filter(frame => frame.role === 'sill').every(frame => !frame.releases.inPlaneMomentStart && !frame.releases.inPlaneMomentEnd));
  assert.ok(model.lintels.filter(frame => frame.role === 'sill').every(frame => Object.values(frame.equivalentSection).every(Number.isFinite)));
  assert.ok(model.lintels.filter(frame => frame.role === 'sill').every(frame => Math.abs(frame.equivalentSection.area - 4.2) < 1e-8));
  const hinges = model.sillFrames.filter(frame => frame.releaseStart || frame.releaseEnd);
  assert.equal(hinges.length, 2);
  assert.ok(hinges.every(frame => model.nodes.find(node => node.id === frame.startNodeId).z === 1));
  assert.deepEqual(hinges.map(frame => model.nodes.find(node => node.id === frame.startNodeId).x).sort(), [2, 4]);
  const core = model.sillFrames.find(frame => frame.role === 'sill');
  assert.ok(Math.abs(core.section.area - 0.4) < 1e-12);
  assert.equal(model.nodes.find(node => node.id === core.endNodeId).z, 1);
  assert.ok(model.fixedNodeIds.includes(core.startNodeId));
  assert.equal(model.sillFrames.filter(frame => frame.role === 'wall-continuation').length, 6);
  const upperZones = model.wallPiers.filter(pier => pier.stiffnessFactor !== undefined);
  assert.equal(upperZones.length, 4);
  for (const pier of upperZones) {
    const start = model.nodes.find(node => node.id === pier.startNodeId);
    const end = model.nodes.find(node => node.id === pier.endNodeId);
    assert.equal(end.z - start.z, 1);
    assert.equal(pier.stiffnessFactor, 1e4);
    assert.equal(model.nodes.find(node => node.id === pier.storyEndNodeId).z, start.z + 3);
  }
  assert.ok(model.lintels.filter(frame => frame.role === 'sill').every(frame => frame.width === 0.2));
  const groups = prepareEtabsGroups(model, { categories: { sills: { name: 'Alfeizares' } } });
  assert.ok(groups[0].frameIds.includes(core.id));
  assert.equal(model.wallPiers.length, 18); // One reported base per wall and story.
  const invalid = input(); invalid.sills[0].height = 3;
  assert.throws(() => new SpatialWideColumnModelAssembler().assemble(invalid), /altura/);
});

test('CAD sills inherit the common wall thickness and reject mismatched or missing dimensions', async () => {
  const base = input();
  const raw = (handle, points) => ({ handle, type: 'Polyline', closed: true, points });
  const selector = values => ({ resolve: async () => values });
  const sill = raw('A1', [{ x: 2, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 0.2 }, { x: 2, y: 0.2 }]);
  const options = { id: 'cad-sills', sources: {
    wallsX: selector(base.walls.filter(wall => wall.direction === 'x').map(wall => raw(wall.id, wall.sectionPolygon))),
    wallsY: selector(base.walls.filter(wall => wall.direction === 'y').map(wall => raw(wall.id, wall.sectionPolygon))),
    sills: selector([sill]),
  }, levels: base.levels, loadCases: base.loadCases, wallMaterial: material, lintelMaterial: base.solera.material,
    lintelDepths: everyLintel(0.4), sillHeight: 1, integratedSills: ['A1'], slabThickness: 0.2, solera: base.solera };
  const query = { getTagsByHandles: async handles => Object.fromEntries(handles.map(handle => [handle, handle])) };
  const loaded = await AutoCadSpatialModelSource.load(query, options);
  assert.equal(loaded.coverage.sourceSillCount, 1);
  assert.equal(loaded.input.sills.length, 3);
  // Isolated by their joints, as E.070 15.7 asks, a sill is not in the model: each one as it is built.
  assert.equal((await AutoCadSpatialModelSource.load(query, { ...options, integratedSills: ['otro'] })).input.sills, undefined);
  assert.ok(loaded.input.sills.every(sill => Math.abs(sill.width - 0.2) < 1e-8 && sill.material === material));
  const model = new SpatialWideColumnModelAssembler().assemble(loaded.input);
  assert.equal(model.lintels.filter(frame => frame.role === 'sill').length, 2); // No pre-existing lintel is required.
  await assert.rejects(AutoCadSpatialModelSource.load(query, { ...options, sillHeight: undefined }), /altura del alféizar/);
  sill.points[2].y = 0.3; sill.points[3].y = 0.3;
  await assert.rejects(AutoCadSpatialModelSource.load(query, options), /espesor/);
});

test('the beam under an upper sill takes the slab the lintels do: its rectangle alone without it, the T of the option with it', () => {
  const data = input();
  data.lintels = data.lintels.map(frame => ({ ...frame, depth: 0.2 }));
  const area = (model) => model.lintels.filter(frame => frame.role === 'sill').map(frame => frame.equivalentSection.area);
  // n = 10; masonry .2 x 1; the beam .2 x .2. Polygon booleans run on an integer grid (1e-8), so areas carry ~1e-9 rounding.
  for (const value of area(new SpatialWideColumnModelAssembler().assemble(data))) assert.ok(Math.abs(value - (0.2 + 10 * 0.2 * 0.2)) < 1e-7);
  // A flat beam with 4 slab thicknesses a side: one strip .2 + 2 x .8 wide, its volume counted once.
  data.lintels = data.lintels.map(frame => ({ ...frame, slab: { perSide: 4, sides: [0.2, 0.2] } }));
  const model = new SpatialWideColumnModelAssembler().assemble(data);
  for (const value of area(model)) assert.ok(Math.abs(value - (0.2 + 10 * 1.8 * 0.2)) < 1e-7);
  for (const frame of model.lintels.filter(frame => frame.role === 'sill')) { assert.equal(frame.width, 0.2); assert.equal(frame.displayBottomOffset, -0.2); }
});

test('sill sections share identical definitions but separate different stiffness, geometry and materials', () => {
  const model = new SpatialWideColumnModelAssembler().assemble(input());
  const links = model.sillFrames.filter(frame => frame.role === 'sill-link');
  links[1].stiffnessFactor *= 2;
  links[2].section = { ...links[2].section, i33: links[2].section.i33 * 1.1 };
  links[3].material = { ...links[3].material, elasticModulus: links[3].material.elasticModulus * 1.1 };
  const names = planEtabsPropertyNames(model);
  assert.equal(new Set(links.map(frame => names.sills.get(frame.id))).size, 4);
});

for (const mode of ['stiffness', 'end-offsets']) test(`CSI writes masonry general sections and interface-only releases in ${mode} mode`, async () => {
  const model = new SpatialWideColumnModelAssembler().assemble(input());
  const calls = [];
  const client = new EtabsClient({ async request(message) {
    calls.push(message);
    if (message.api === 'cPropMaterial' && message.method === 'GetNameList') return { myName: ['REBAR_DEFAULT'] };
    if (message.api === 'cPropRebar' && message.method === 'GetNameList') return { myName: ['#3', '#4'] };
    if (message.method === 'GetTypeRebar') return { myType: message.parameters.Name.startsWith('SOLERA') ? 2 : 1 };
    if (message.method === 'AddCartesian' || message.method === 'AddByPoint') return { name: message.parameters.UserName };
  } });
  await new Etabs3DStaticStrategy(client, { rigidArmMode: mode }).createModel(model);
  const sections = calls.filter(call => call.api === 'cPropFrame' && call.method === 'SetGeneral');
  assert.ok(sections.some(call => call.parameters.Name.startsWith('ALFEIZAR_')));
  assert.ok(sections.filter(call => /ALFEIZAR/.test(call.parameters.Name)).every(call => call.parameters.MatProp === 'ALBANILERIA'));
  const creates = calls.filter(call => call.api === 'cFrameObj' && call.method === 'AddByPoint');
  assert.equal(creates.length, model.wallPiers.length + model.lintels.length + model.sillFrames.length + (mode === 'stiffness' ? model.rigidArms.length : 0));
  const releaseCalls = calls.filter(call => call.method === 'SetReleases' && /SILL_.*_LINK_/.test(call.parameters.Name));
  assert.equal(releaseCalls.length, 2);
  assert.ok(releaseCalls.every(call => call.parameters.II[5] && !call.parameters.JJ[5]));
  const links = model.sillFrames.filter(frame => frame.role === 'sill-link');
  for (const link of links) {
    assert.ok(Math.abs(link.section.area - link.width * link.depth) < 1e-12);
    const name = planEtabsPropertyNames(model).sills.get(link.id);
    assert.ok(sections.some(call => call.parameters.Name === name && call.parameters.Area === link.section.area));
    assert.ok(calls.some(call => call.api === 'cPropFrame' && call.method === 'SetModifiers'
      && call.parameters.Name === name && call.parameters.Value.slice(0, 6).every(k => k === link.stiffnessFactor)
      && call.parameters.Value.slice(6).every(k => k === 1)));
  }
  const properties = planEtabsPropertyNames(model);
  const uniqueSills = new Set(model.sillFrames.filter(frame => frame.role !== 'wall-continuation').map(frame => properties.sills.get(frame.id)));
  assert.equal(uniqueSills.size, 2); // One short column and one common rigid connection.
  for (const name of uniqueSills) assert.equal(sections.filter(call => call.parameters.Name === name).length, 1);
  for (const frame of model.sillFrames.filter(frame => frame.role === 'wall-continuation')) {
    assert.equal(properties.sills.get(frame.id), properties.walls.get(frame.wallId));
  }
  // Only drawn, never analysed: sills' beams by their bottom, the other lintels and the rigid arms hanging from the slab by their top centre.
  const display = calls.filter(call => call.method === 'SetInsertionPoint');
  // With end offsets the arms are the lintels' own rigid ends: no frame of their own to draw.
  assert.equal(display.length, model.lintels.length + (mode === 'stiffness' ? model.rigidArms.length : 0));
  assert.ok(display.every(call => call.parameters.StiffTransform === false && call.parameters.CSys === 'Global'));
  const bottoms = display.filter(call => call.parameters.CardinalPoint === 2);
  assert.equal(bottoms.length, 2);
  assert.ok(bottoms.every(call => call.parameters.Offset1[2] === -0.4 && call.parameters.Offset2[2] === -0.4));
  assert.ok(display.filter(call => call.parameters.CardinalPoint !== 2).every(call => call.parameters.CardinalPoint === 8
    && call.parameters.Offset1.every(v => v === 0) && call.parameters.Offset2.every(v => v === 0)));
  const zones = model.wallPiers.filter(pier => pier.stiffnessFactor);
  assert.equal(calls.filter(call => call.api === 'cFrameObj' && call.method === 'SetModifiers').length, zones.length);
  for (const zone of zones) {
    const name = zone.id.replace(/[^a-zA-Z0-9_-]/g, '_');
    assert.ok(calls.some(call => call.api === 'cFrameObj' && call.method === 'SetModifiers' && call.parameters.Name === name
      && call.parameters.Value.slice(0, 6).every(value => value === zone.stiffnessFactor)));
    assert.ok(calls.some(call => call.method === 'SetEndLengthOffset' && call.parameters.Name === name
      && call.parameters.Length1 === 0 && call.parameters.Length2 === 0));
  }
});

const backend = inspectNativeBackend();
test('native OpenSees solves lower sill and upper equivalent sections without disconnected nodes', {
  skip: backend.available ? false : backend.reason,
}, async () => {
  const model = new SpatialWideColumnModelAssembler().assemble(input());
  const result = await new OpenSees3DStaticStrategy().analyze(model);
  assert.equal(result.cases.length, 3);
  assert.ok(result.cases.every(item => item.converged), result.diagnostics.join('\n'));
  assert.ok(result.cases.every(item => item.wallActions.length === model.wallPiers.length));
  // Previous representation: the same factor embedded in all six section properties.
  const previousModel = structuredClone(model);
  for (const frame of previousModel.sillFrames.filter(frame => frame.stiffnessFactor)) {
    frame.section = Object.fromEntries(Object.entries(frame.section).map(([key, value]) => [key, value * frame.stiffnessFactor]));
    delete frame.stiffnessFactor;
  }
  const previous = await new OpenSees3DStaticStrategy().analyze(previousModel);
  assert.ok(previous.cases.every(item => item.converged));
  result.cases.forEach((item, i) => item.levels.forEach((level, j) => {
    for (const key of ['ux', 'uy', 'rz']) assert.ok(Math.abs(level[key] - previous.cases[i].levels[j][key])
      < Math.max(Math.abs(level[key]) * 1e-7, 1e-11), `Equivalent stiffness: ${key}, new=${level[key]}, previous=${previous.cases[i].levels[j][key]}`);
  }));
  const stiffer = input();
  stiffer.solera.stiffnessFactor = 1e5;
  const limit = await new OpenSees3DStaticStrategy().analyze(new SpatialWideColumnModelAssembler().assemble(stiffer));
  assert.ok(limit.cases.every(item => item.converged), limit.diagnostics.join('\n'));
  result.cases.forEach((item, i) => item.levels.forEach((level, j) => {
    const other = limit.cases[i].levels[j];
    const norm = Math.hypot(level.ux, level.uy);
    assert.ok(Math.hypot(level.ux - other.ux, level.uy - other.uy) < Math.max(norm * 0.01, 1e-10),
      `Rigid-zone amplification sensitivity ${item.caseId}/${level.levelId}: ${Math.hypot(level.ux - other.ux, level.uy - other.uy) / norm}`);
  }));
  const rotated = input();
  const point = p => ({ x: -p.y, y: p.x });
  rotated.walls = rotated.walls.map(wall => ({ ...wall, direction: wall.direction === 'x' ? 'y' : 'x', sectionPolygon: wall.sectionPolygon.map(point) }));
  rotated.lintels = rotated.lintels.map(frame => ({ ...frame, direction: frame.direction === 'x' ? 'y' : 'x' }));
  rotated.sills = rotated.sills.map(sill => ({ ...sill, direction: 'y', startFace: point(sill.startFace), endFace: point(sill.endFace) }));
  rotated.levels = rotated.levels.map(level => ({ ...level, centerOfMass: point(level.centerOfMass) }));
  rotated.loadCases = rotated.loadCases.map(load => ({ ...load, levelLoads: load.levelLoads.map(item => ({ ...item, fx: -item.fy, fy: item.fx })) }));
  const other = await new OpenSees3DStaticStrategy().analyze(new SpatialWideColumnModelAssembler().assemble(rotated));
  assert.ok(other.cases.every(item => item.converged), other.diagnostics.join('\n'));
  result.cases.forEach((item, i) => item.levels.forEach((level, j) => {
    assert.ok(Math.abs(level.ux - other.cases[i].levels[j].uy) < 1e-8);
    assert.ok(Math.abs(level.uy + other.cases[i].levels[j].ux) < 1e-8);
  }));
});

test('the wall above an upper sill keeps the section of its own storey', async () => {
  const { withWallSectionPolicy } = await import('@app-alba/structural-core/geometry/WallSectionPolicy');
  const model = new SpatialWideColumnModelAssembler().assemble(input());
  // A section of its own at each storey, as when flanges or columns change from one to the next.
  const wallPiers = model.wallPiers.map(pier => ({ ...pier, section: { ...pier.section, area: pier.section.area * (pier.levelId === 'N1' ? 1 : 2) } }));
  const placed = withWallSectionPolicy({ ...model, wallPiers });
  for (const frame of placed.sillFrames.filter(frame => frame.role === 'wall-continuation')) {
    const pier = placed.wallPiers.find(pier => pier.wallId === frame.wallId && pier.levelId === frame.levelId);
    assert.equal(frame.wallSection, pier.section, `${frame.id}`);
  }
});
