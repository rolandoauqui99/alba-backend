import { everyLintel } from './lintel-depths.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { AutoCadBuildingVerificationService } from '../dist/index.js';

const layers = new Map([
  ['MUROS_X', [
    rectangle('bottom', -0.2, -0.2, 10.2, 0),
    rectangle('top', -0.2, 4, 10.2, 4.2),
  ]],
  ['MUROS_Y', [
    rectangle('left', -0.2, -0.2, 0, 4.2),
    rectangle('right', 10, -0.2, 10.2, 4.2),
  ]],
  ['DINTELES', []],
]);
const tags = { bottom: 'M1X', top: 'M2X', left: 'M1Y', right: 'M2Y' };
const reads = new Map();
const query = {
  getGeometryByLayer: async (layer) => {
    reads.set(layer, (reads.get(layer) ?? 0) + 1);
    return layers.get(layer) ?? [];
  },
  getGeometryByTag: async () => [],
  getTagsByHandles: async (handles) => Object.fromEntries(handles.map((handle) => [handle, tags[handle] ?? null])),
};

test('extracts tags and geometry from AutoCAD for E.070 checks', async () => {
  const result = await AutoCadBuildingVerificationService.calculate(query, {
    levels: [{ id: 'N1', wallHeight: 2.6 }, { id: 'N2', wallHeight: 2.8 }],
    typicalFloor: {
      sources: {
        wallsX: { type: 'layer', values: ['MUROS_X'] },
        wallsY: { type: 'layer', values: ['MUROS_Y'] },
        lintels: { type: 'layer', values: ['DINTELES'] },
      },
      liveLoadPerArea: 2,
      lintelDepths: everyLintel(0.2),
      plasterThickness: 0.015,
      slab: { type: 'bidirectional' },
      closureTolerance: 0.25,
    },
    slabThickness: 0.2,
    seismicLiveLoadFactor: 0.25,
    specificWeights: { masonry: 18, concrete: 24, plaster: 20 },
    masonryUnit: { unitClass: 'Ladrillo IV', table9Unit: 'clay-king-kong-industrial', material: 'clay', geometry: 'solid', production: 'industrial', grout: 'none' },
    seismicParameters: { edition: '2026', zone: 4, soilProfile: 'S1', category: 'C' },
  });

  // The application receives the original equation evidence and the actual unrounded contributions.
  const serviceItems=result.levels.flatMap(level=>level.serviceContributions);
  for(const wall of result.axial){
    assert.equal(wall.procedure.reference,'E.070:2006 19.1.b');
    assert.equal(wall.procedure.steps[0].result.value,(wall.serviceDeadLoad+wall.serviceLiveLoad)/(wall.wallLength*wall.effectiveThickness));
    assert.ok(Math.abs(wall.procedure.steps[0].result.value/1000-wall.result.demand.value)<1e-12);
    assert.ok(Math.abs(wall.utilization-wall.result.demand.value/wall.result.limit.value)<1e-12);
    const items=serviceItems.filter(item=>item.owner===wall.tag);
    assert.ok(Math.abs(items.filter(item=>!item.live).reduce((sum,item)=>sum+item.weight,0)-wall.serviceDeadLoad)<1e-8);
    assert.ok(Math.abs(items.filter(item=>item.live).reduce((sum,item)=>sum+item.weight,0)-wall.serviceLiveLoad)<1e-8);
  }
  for(const level of result.levels){
    assert.ok(Math.abs(level.seismicContributions.reduce((sum,item)=>sum+item.weight,0)-level.seismicWeight)<1e-8);
    assert.ok(Math.abs(level.serviceContributions.reduce((sum,item)=>sum+item.weight,0)-level.totalServiceWeight)<1e-8);
    assert.ok(level.seismicContributions.every(item=>Number.isFinite(item.centroid.x)&&Number.isFinite(item.centroid.y)));
  }
  for(const density of result.density){
    assert.ok(density.procedure.steps.length>0);
    assert.ok(Math.abs(density.contributions.reduce((sum,item)=>sum+item.length*item.thickness,0)-density.providedWallArea)<1e-8);
  }
  assert.equal(result.source, 'autocad');
  assert.equal(result.levels.length, 2);
  assert.equal(result.axial.length, 4);
  assert.deepEqual(result.axial.map((wall) => wall.tag), ['M1X', 'M1Y', 'M2X', 'M2Y']);
  assert.ok(result.axial.every((wall) => wall.serviceDeadLoad > 0 && wall.serviceLiveLoad > 0));
  assert.ok(result.axial.every((wall) => wall.tributaryAreaPerFloor > 0 && Math.abs(wall.accumulatedTributaryArea - 2 * wall.tributaryAreaPerFloor) < 1e-9));
  assert.ok(Math.abs(result.axial.reduce((sum, wall) => sum + wall.serviceLiveLoad, 0) - 160) < 1e-9);
  assert.equal(result.density.length, 2);
  assert.deepEqual(result.seismicParameters, { edition: '2026', zone: 4, soilProfile: 'S1', category: 'C', zoneFactor: 0.45, useFactor: 1, soilFactor: 1 });
  assert.equal(result.masonryProperties.masonryCompressiveStrengthMpa, 6.4);
  assert.ok(result.levels[0].seismicWeight < result.levels[0].totalServiceWeight);
  assert.deepEqual(Object.fromEntries(reads), { MUROS_X: 1, MUROS_Y: 1, DINTELES: 1 });
  // E.070 19.1: t ≥ h/20 in zone 4, checked per wall and story with its own clear height.
  assert.equal(result.thickness.length, 8);
  const second = result.thickness.find((row) => row.tag === 'M1X' && row.levelId === 'N2');
  assert.ok(Math.abs(second.result.limit.value - 2.8 / 20) < 1e-12);
  assert.ok(result.thickness.every((row) => row.result.status === 'pass' && Math.abs(row.thickness - 0.2) < 1e-9));
  assert.deepEqual(result.plan.walls.map((wall) => [wall.tag, wall.direction]).sort(), [['M1X', 'x'], ['M1Y', 'y'], ['M2X', 'x'], ['M2Y', 'y']]);
  assert.equal(result.plan.slabs.length, 1);
});

test('transfers all slab live load through lintels to the adjacent walls', async () => {
  const geometry = new Map(layers);
  geometry.set('MUROS_X', [layers.get('MUROS_X')[0]]);
  geometry.set('DINTELES', [rectangle('lintel', -0.2, 4, 10.2, 4.2)]);
  const lintelQuery = {
    ...query,
    getGeometryByLayer: async (layer) => geometry.get(layer) ?? [],
  };
  const input = {
    levels: [{ id: 'N1', wallHeight: 2.6 }, { id: 'N2', wallHeight: 2.8 }],
    typicalFloor: {
      sources: {
        wallsX: { type: 'layer', values: ['MUROS_X'] },
        wallsY: { type: 'layer', values: ['MUROS_Y'] },
        lintels: { type: 'layer', values: ['DINTELES'] },
      },
      liveLoadPerArea: 2, lintelDepths: everyLintel(0.2), plasterThickness: 0.015,
      slab: { type: 'bidirectional' }, closureTolerance: 0.25,
    },
    slabThickness: 0.2, seismicLiveLoadFactor: 0.25,
    specificWeights: { masonry: 18, concrete: 24, plaster: 20 },
    masonryUnit: { unitClass: 'Ladrillo IV', table9Unit: 'clay-king-kong-industrial', material: 'clay', geometry: 'solid', production: 'industrial', grout: 'none' },
    seismicParameters: { edition: '2026', zone: 4, soilProfile: 'S1', category: 'C' },
  };
  for (const slab of [{ type: 'bidirectional' }, { type: 'unidirectional', spanDirection: 'y', selfWeightPerArea: 3 }]) {
    input.typicalFloor.slab = slab;
    const loaded = await AutoCadBuildingVerificationService.calculate(lintelQuery, input);
    const unloaded = await AutoCadBuildingVerificationService.calculate(lintelQuery, {
      ...input, typicalFloor: { ...input.typicalFloor, liveLoadPerArea: 0 },
    });
    // 40 m² x 2 kN/m² x 2 floors, including the area carried by the lintel.
    assert.ok(Math.abs(loaded.axial.reduce((sum, wall) => sum + wall.serviceLiveLoad, 0) - 160) < 1e-8);
    assert.ok(Math.abs(loaded.axial.reduce((sum, wall) => sum + wall.accumulatedTributaryArea, 0) - 80) < 1e-8);
    loaded.levels.forEach((level, index) => {
      assert.ok(Math.abs(level.totalServiceWeight - unloaded.levels[index].totalServiceWeight - 80) < 1e-8);
      assert.ok(Math.abs(level.seismicWeight - unloaded.levels[index].seismicWeight - 20) < 1e-8);
    });
  }
});

function rectangle(handle, x1, y1, x2, y2) {
  return {
    handle,
    type: 'Polyline',
    points: [[x1, y1], [x2, y1], [x2, y2], [x1, y2]].map(([x, y]) => ({ x, y, z: 0 })),
    length: 2 * (Math.abs(x2 - x1) + Math.abs(y2 - y1)),
    closed: true,
    area: Math.abs((x2 - x1) * (y2 - y1)),
  };
}

test('configurable wall coatings reach metering, axial loads and seismic weight like the legacy plaster', async () => {
  const input = {
    levels: [{ id: 'N1', wallHeight: 2.6 }, { id: 'N2', wallHeight: 2.8 }],
    typicalFloor: {
      sources: { wallsX: { type: 'layer', values: ['MUROS_X'] }, wallsY: { type: 'layer', values: ['MUROS_Y'] }, lintels: { type: 'layer', values: ['DINTELES'] } },
      liveLoadPerArea: 2, lintelDepths: everyLintel(0.2), plasterThickness: 0.015, slab: { type: 'bidirectional' }, closureTolerance: 0.25,
    },
    slabThickness: 0.2, seismicLiveLoadFactor: 0.25,
    specificWeights: { masonry: 18, concrete: 24, plaster: 20 },
    masonryUnit: { unitClass: 'Ladrillo IV', table9Unit: 'clay-king-kong-industrial', material: 'clay', geometry: 'solid', production: 'industrial', grout: 'none' },
    seismicParameters: { edition: '2026', zone: 4, soilProfile: 'S1', category: 'C' },
  };
  const legacy = await AutoCadBuildingVerificationService.calculate(query, { ...input, includePlaster: true });
  const coated = await AutoCadBuildingVerificationService.calculate(query, {
    ...input, includePlaster: false,
    wallCoatings: [{ name: 'Tarrajeo', thickness: 0.015, specificWeight: 20, faces: 2, includeSills: true }],
  });
  const bare = await AutoCadBuildingVerificationService.calculate(query, { ...input, includePlaster: false });
  const dead = (result) => result.axialByLevel.map((wall) => wall.serviceDeadLoad);
  dead(coated).forEach((value, index) => assert.ok(Math.abs(value - dead(legacy)[index]) < 1e-9));
  coated.levels.forEach((level, index) => assert.ok(Math.abs(level.seismicWeight - legacy.levels[index].seismicWeight) < 1e-9));
  assert.ok(dead(coated).every((value, index) => value > dead(bare)[index]));
  // Area loads are configurable and switch off without being deleted.
  const finishes = { name: 'Acabados', weightPerArea: 1, surfaces: ['internal-tributary'] };
  const withFinishes = await AutoCadBuildingVerificationService.calculate(query, { ...input, areaWeights: [finishes] });
  const disabled = await AutoCadBuildingVerificationService.calculate(query, { ...input, areaWeights: [{ ...finishes, enabled: false }] });
  assert.ok(withFinishes.levels[0].seismicWeight > legacy.levels[0].seismicWeight);
  assert.ok(Math.abs(disabled.levels[0].seismicWeight - legacy.levels[0].seismicWeight) < 1e-9);
});


test('CAD coordinate subtraction at the minimum thickness gives consistent reports on every level',async()=>{
 const move=g=>({...g,points:g.points.map(p=>({...p,x:p.x+100,y:p.y+200}))});
 const inputLayers=new Map([
  ['MX',[rectangle('XB',0,0,4,0.12999938105667752),rectangle('XT',0,3.87,4,4)].map(move)],
  ['MY',[rectangle('YL',0,0,.13,4),rectangle('YR',3.8701,0,4,4)].map(move)],
 ]);
 const result=await AutoCadBuildingVerificationService.calculate({getGeometryByLayer:async name=>inputLayers.get(name)??[],getGeometryByTag:async()=>[],getTagsByHandles:async ids=>Object.fromEntries(ids.map(id=>[id,id]))},{
  levels:[1,2,3,4].map(n=>({id:'N'+n,wallHeight:2.6})),
  typicalFloor:{sources:{wallsX:{type:'layer',values:['MX']},wallsY:{type:'layer',values:['MY']},lintels:{type:'layer',values:['D']}},liveLoadPerArea:2,lintelDepths: everyLintel(.2),plasterThickness:0,slab:{type:'bidirectional'},closureTolerance:.25},
  slabThickness:.2,seismicLiveLoadFactor:.25,specificWeights:{masonry:18,concrete:24,plaster:20},
  masonryUnit:{unitClass:'Ladrillo IV',table9Unit:'clay-king-kong-industrial',material:'clay',geometry:'solid',production:'industrial',grout:'none'},
  seismicParameters:{edition: '2026', zone:4,soilProfile:'S1',category:'C'},
 });
 assert.equal(result.thickness.length,16);
 for(const row of result.thickness){assert.equal(row.result.status,row.tag==='YR'?'fail':'pass',row.tag+'/'+row.levelId);assert.equal(row.result.demand.value,row.thickness);}
});
