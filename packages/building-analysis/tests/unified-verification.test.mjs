import { everyLintel } from './lintel-depths.mjs';
import test from "node:test";
import assert from "node:assert/strict";
import {
  MasonryVerificationEngine,
  createMasonryVerificationEngine,
} from "@app-alba/structural-core";
import { AutoCadBuildingVerificationService } from "../dist/index.js";
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`);
const wall = {
  id: "w",
  tag: "M1X",
  direction: "x",
  length: 4,
  thickness: 0.15,
};
const density = {
  floorArea: 100,
  stories: 2,
  zoneFactor: 0.45,
  useFactor: 1,
  soilFactor: 1,
};
test("One pure engine accumulates service loads and verifies axial and directional density", () => {
  const r = createMasonryVerificationEngine().verify({
    levels: [
      { id: "N1", clearHeight: 2.6, walls: [wall] },
      { id: "N2", clearHeight: 2.4, walls: [wall] },
    ],
    loads: [
      {
        levelId: "N1",
        wallId: "w",
        deadLoad: 80,
        liveLoad: 20,
        tributaryArea: 10,
      },
      {
        levelId: "N2",
        wallId: "w",
        deadLoad: 40,
        liveLoad: 10,
        tributaryArea: 10,
      },
    ],
    fm: 5000,
    density,
  });
  near(r.axial[0].stress, 250);
  near(r.axial[0].allowable, 750);
  near(r.axial[0].deadLoad, 120);
  near(r.axial[0].liveLoad, 30);
  assert.equal(r.axialByLevel.length, 2);
  near(r.density[0].provided, 0.006);
  near(r.density[0].required, 0.9 / 56);
  assert.equal(r.axial[0].report.clause, "19.1.b");
});
test("Normative rules are injected; pure engine does not require RNE, CAD or Electron", () => {
  let called = 0;
  const axial = {
      evaluateAxial: () => {
        called++;
        return {
          stress: 0,
          allowable: 1,
          utilization: 0,
          status: "PASS",
          report: "custom",
        };
      },
    },
    densityRule = {
      evaluateDensity: () => ({
        provided: 0,
        required: 0,
        report: "custom-density",
      }),
    };
  const r = new MasonryVerificationEngine(axial, densityRule).verify({
    levels: [{ id: "N1", clearHeight: 2, walls: [wall] }],
    loads: [
      { wallId: "w", levelId: "N1", deadLoad: 0, liveLoad: 0, tributaryArea: 0 },
    ],
    fm: 1,
    density,
  });
  assert.equal(called, 1);
  assert.equal(r.axial[0].report, "custom");
});
test("Discontinuous walls, duplicate tags and missing load rows fail explicitly", () => {
  const base = {
      levels: [{ id: "N1", clearHeight: 2, walls: [wall] }],
      loads: [
        {
          wallId: "w",
          levelId: "N1",
          deadLoad: 10,
          liveLoad: 2,
          tributaryArea: 1,
        },
      ],
      fm: 5000,
    },
    engine = createMasonryVerificationEngine();
  assert.throws(
    () =>
      engine.verify({
        ...base,
        levels: [
          { ...base.levels[0], walls: [wall, { ...wall, id: "other" }] },
        ],
      }),
    /Duplicate/,
  );
  assert.throws(() => engine.verify({ ...base, loads: [] }), /Missing/);
  assert.throws(
    () =>
      engine.verify({
        ...base,
        levels: [{ id: "N0", clearHeight: 2, walls: [] }, ...base.levels],
      }),
    /Discontinuous/,
  );
  const r = engine.verify({ ...base, fm: 0 });
  assert.equal(r.axial[0].status, "NOT_EVALUATED");
});
function rect(handle, x1, y1, x2, y2, scale = 1) {
  const points = [
    { x: x1, y: y1, z: 0 },
    { x: x2, y: y1, z: 0 },
    { x: x2, y: y2, z: 0 },
    { x: x1, y: y2, z: 0 },
  ].map((p) => ({ x: p.x * scale, y: p.y * scale, z: 0 }));
  return {
    handle,
    type: "Polyline",
    closed: true,
    points,
    length: 2 * (x2 - x1 + y2 - y1) * scale,
    area: (x2 - x1) * (y2 - y1) * scale ** 2,
  };
}
function fixture(scale = 1, duplicates = false) {
  const layers = {
      X: [
        rect("bottom", -0.2, -0.2, 10.2, 0, scale),
        rect("top", -0.2, 4, 10.2, 4.2, scale),
      ],
      Y: [
        rect("left", -0.2, -0.2, 0, 4.2, scale),
        rect("right", 10, -0.2, 10.2, 4.2, scale),
      ],
      C: [
        rect("c1", -0.4, -0.2, -0.2, 0, scale),
        rect("c2", 10.2, -0.2, 10.4, 0, scale),
      ],
    },
    tags = {
      bottom: "M1X",
      top: duplicates ? "M1X" : "M2X",
      left: "M1Y",
      right: "M2Y",
    };
  return {
    getGeometryByLayer: async (name) =>
      layers[typeof name === "string" ? name : name.name] ?? [],
    getGeometryByTag: async () => [],
    getTagsByHandles: async (hs) =>
      Object.fromEntries(hs.map((h) => [h, tags[h] ?? null])),
  };
}
function input() {
  return {
    levels: [
      { id: "N1", wallHeight: 2.6 },
      { id: "N2", wallHeight: 2.8 },
    ],
    typicalFloor: {
      sources: {
        wallsX: { type: "layer", values: ["X"] },
        wallsY: { type: "layer", values: ["Y"] },
      },
      liveLoadPerArea: 2,
      lintelDepths: everyLintel(0.2),
      plasterThickness: 0,
      slab: { type: "bidirectional" },
      closureTolerance: 0.25,
    },
    slabThickness: 0.2,
    seismicLiveLoadFactor: 0.25,
    specificWeights: { masonry: 18, concrete: 24, plaster: 20 },
    masonryUnit: {
      unitClass: "Ladrillo IV",
      table9Unit: "clay-king-kong-industrial",
      material: "clay",
      geometry: "solid",
      production: "industrial",
      grout: "none",
    },
    seismicParameters: { edition: '2026', zone: 4, soilProfile: "S1", category: "C" },
    includePlaster: false,
  };
}
test("Adapter reads equivalent metre/mm geometry and includes physical end confinements in both checks", async () => {
  const c = input(),
    m = await AutoCadBuildingVerificationService.calculate(fixture(), c),
    mm = await AutoCadBuildingVerificationService.calculate(fixture(1000), {
      ...c,
      drawingLengthUnit: "mm",
    });
  near(m.axial[0].serviceDeadLoad, mm.axial[0].serviceDeadLoad);
  near(m.density[0].providedWallArea, mm.density[0].providedWallArea);
  const withColumns = await AutoCadBuildingVerificationService.calculate(
    fixture(),
    {
      ...c,
      typicalFloor: {
        ...c.typicalFloor,
        sources: {
          ...c.typicalFloor.sources,
          columns: { type: "layer", values: ["C"] },
        },
      },
    },
  );
  near(withColumns.axial.find((w) => w.tag === "M1X").wallLength, 10.8);
  assert.ok(
    withColumns.density[0].providedWallArea > m.density[0].providedWallArea,
  );
  assert.equal(m.axialByLevel.length, 8);
});
test("Clear-height metering avoids the masonry/solera overlap and preserves total dead/live load", async () => {
  const c = input(),
    r = await AutoCadBuildingVerificationService.calculate(fixture(), c);
  const planWallArea = 2 * 10.4 * 0.2 + 2 * 4.4 * 0.2;
  const expected =
    planWallArea * (2.6 + 2.8) * 18 +
    planWallArea * 0.2 * 24 * 2 +
    40 * 0.2 * 24 * 2;
  near(
    r.axial.reduce((s, w) => s + w.serviceDeadLoad, 0),
    expected,
  );
  near(
    r.axial.reduce((s, w) => s + w.serviceLiveLoad, 0),
    160,
  );
});
test("Duplicate tags reject load ambiguity; the plan area is measured from the outline, walls and columns included", async () => {
  await assert.rejects(
    AutoCadBuildingVerificationService.calculate(fixture(1, true), input()),
    /duplicado/,
  );
  const r = await AutoCadBuildingVerificationService.calculate(fixture(), input());
  for (const row of r.density) near(row.floorArea, 10.4 * 4.4);
  const withColumns = input();
  withColumns.typicalFloor.sources.columns = { type: "layer", values: ["C"] };
  const columned = await AutoCadBuildingVerificationService.calculate(fixture(), withColumns);
  for (const row of columned.density) near(row.floorArea, 10.4 * 4.4 + 2 * 0.2 * 0.2);
  assert.ok(r.density.every((d) => d.result.status !== "manual"));
});

test("Density-only checking needs neither service loads nor a structural analysis", () => {
  const d = createMasonryVerificationEngine().verifyDensity([wall], density);
  near(d[0].provided, 0.006);
  assert.equal(d.length, 2);
});

test('Arbitrary consistent force/length scales preserve utilization and density without conversion in the engine',()=>{const engine=createMasonryVerificationEngine();const base={levels:[{id:'N1',clearHeight:2.6,walls:[wall]}],loads:[{wallId:'w',levelId:'N1',deadLoad:120,liveLoad:30,tributaryArea:20}],fm:5000,density};const original=engine.verify(base);for(const [f,l] of [[1000,1000],[7,3],[1/9.80665,1]]){const scaled=engine.verify({levels:[{id:'N1',clearHeight:2.6*l,walls:[{...wall,length:wall.length*l,thickness:wall.thickness*l}]}],loads:[{wallId:'w',levelId:'N1',deadLoad:120*f,liveLoad:30*f,tributaryArea:20*l*l}],fm:5000*f/(l*l),density:{...density,floorArea:density.floorArea*l*l}});near(scaled.axial[0].stress,original.axial[0].stress*f/(l*l));near(scaled.axial[0].utilization,original.axial[0].utilization);near(scaled.density[0].provided,original.density[0].provided);assert.equal(scaled.axial[0].status,original.axial[0].status);}});


test("Roof service breakdown keeps structural weights in the last storey and conserves totals", async () => {
  const c = input();
  c.roof = {
    liveLoadPerArea: 1,
    areaWeights: [{name: "Roof finish", weightPerArea: 0.5, surfaces: ["internal-tributary"]}],
    parapets: [{name: "P1", wallTag: "M1X", length: 2, height: 0.5, thickness: 0.13}],
  };
  const r = await AutoCadBuildingVerificationService.calculate(fixture(), c);
  const items = r.levels.flatMap(level => level.serviceContributions);
  const roof = items.filter(item => item.levelId === "Azotea");
  assert.ok(roof.length > 0);
  assert.ok(roof.every(item => !["Muro", "Solera", "Dintel", "Losa", "Tarrajeo", "Alféizar"].includes(item.component)));
  const last = items.filter(item => item.levelId === "N2");
  assert.ok(last.some(item => item.component === "Losa" && item.weight > 0));
  assert.ok(last.some(item => item.component === "Solera" && item.weight > 0));
  assert.ok(roof.some(item => item.component === "Parapetos"));
  assert.ok(roof.some(item => item.component === "Roof finish"));
  const wallArea = 2 * 10.4 * 0.2 + 2 * 4.4 * 0.2;
  const structural = wallArea * (2.6 + 2.8) * 18 + wallArea * 0.2 * 24 * 2 + 40 * 0.2 * 24 * 2;
  near(r.axial.reduce((sum, row) => sum + row.serviceDeadLoad, 0), structural + 40 * 0.5 + 2 * 0.5 * 0.13 * 18);
  near(r.axial.reduce((sum, row) => sum + row.serviceLiveLoad, 0), 40 * 2 * 2 + 40);
  for (const wall of r.axial) {
    const owned = items.filter(item => item.owner === wall.tag);
    near(owned.filter(item => !item.live).reduce((sum, item) => sum + item.weight, 0), wall.serviceDeadLoad);
    near(owned.filter(item => item.live).reduce((sum, item) => sum + item.weight, 0), wall.serviceLiveLoad);
  }
});


test("Service and seismic strategies keep independent participation and heights with shared permanent formulations", async () => {
  const runs = [];
  for (const alpha of [0, 0.25, 1]) {
    runs.push(await AutoCadBuildingVerificationService.prepare(fixture(), {...input(), seismicLiveLoadFactor: alpha}));
  }
  const baseline = runs[0];
  const sumKind = (level, kind) => level.result.contributions.filter(item => item.kind === kind).reduce((sum, item) => sum + item.weight, 0);
  for (const [index, run] of runs.entries()) {
    const alpha = [0, 0.25, 1][index];
    const {mass: seismic, axial: service} = run.preparation;
    assert.deepEqual(run.result.axial, baseline.result.axial);
    assert.deepEqual(service.metering, baseline.preparation.axial.metering);
    assert.ok(service.mass.levels.every(level => level.result.strategy === "axial" && level.result.liveLoadFactor === 1));
    assert.ok(seismic.levels.every(level => level.result.strategy === "seismic" && level.result.liveLoadFactor === alpha));
    near(service.mass.levels[0].effectiveVerticalHeight, 2.6);
    near(seismic.levels[0].effectiveVerticalHeight, ((2.6 + 0.2) + (2.8 + 0.2)) / 2);
    near(seismic.levels[1].effectiveVerticalHeight, (2.8 + 0.2) / 2);
    for (const [i, level] of seismic.levels.entries()) {
      for (const kind of ["slab", "bond-beam", "lintel"]) near(sumKind(level, kind), sumKind(service.mass.levels[i], kind));
      near(sumKind(level, "live-load"), 40 * 2 * alpha);
    }
    near(service.totalLive, 160);
    near(seismic.totalWeight, baseline.preparation.mass.totalWeight + 160 * alpha);
  }
});


test("Typical finishes and live load include the last physical storey without implicit roof actions",async()=>{
 const c=input();
 c.areaWeights=[{name:"Acabados",weightPerArea:0.5,surfaces:["internal-tributary"]}];
 const r=await AutoCadBuildingVerificationService.prepare(fixture(),c);
 const {axial:service}=r.preparation;
 const last=service.mass.levels.find(level=>level.id==="N2");
 const roof=service.mass.levels.find(level=>level.id===service.roofId);
 near(last.result.contributions.filter(item=>item.itemName==="Acabados").reduce((sum,item)=>sum+item.weight,0),40*0.5);
 near(last.result.contributions.filter(item=>item.kind==="live-load").reduce((sum,item)=>sum+item.weight,0),40*2);
 near(roof.result.totalWeight,0);
 assert.equal(roof.result.contributions.length,0);
 const noFinishes=await AutoCadBuildingVerificationService.prepare(fixture(),input());
 near(service.totalDead-noFinishes.preparation.axial.totalDead,40*0.5*2);
 near(service.totalLive,160);
});


test("Axial details expose net external plan areas separately from internal tributary cells",async()=>{
 const r=await AutoCadBuildingVerificationService.calculate(fixture(),input());
 near(r.axial.reduce((sum,row)=>sum+row.externalPlanArea,0),2*10.4*0.2+2*4.4*0.2);
 for(const row of r.axial) near(row.accumulatedExternalPlanArea,row.externalPlanArea*2);
 near(r.axial.reduce((sum,row)=>sum+row.accumulatedTributaryArea,0),40*2);
});


test("Local shear gravity uses full service wall heights and never substitutes seismic diaphragm allocations",async()=>{
 const {LocalShearVerification}=await import('../dist/index.js');
 const c=input(),r=await AutoCadBuildingVerificationService.calculate(fixture(),c);
 const actions=r.axialByLevel.map(row=>({wallId:row.tag,levelId:row.levelId,direction:row.direction,station:'bottom',shear:1,moment:3}));
 const result=new LocalShearVerification().calculate({input:c,metering:r,verification:r,analysis:{seismic:{level:'moderate'},engines:[{engine:'test',cases:[{caseId:'SX',converged:true,wallActions:actions}]}]}});
 for(const row of result.rows){
  const gravity=r.axialByLevel.find(w=>w.tag===row.wallId&&w.levelId===row.levelId);
  near(row.gravity,gravity.serviceDeadLoad+.25*gravity.serviceLiveLoad);
 }
 const top=result.rows.filter(row=>row.levelId==='N2').reduce((sum,row)=>sum+row.gravity,0);
 assert.ok(Math.abs(top-r.levels[1].seismicWeight)>1); // Half-story seismic allocation is physically different.
});
