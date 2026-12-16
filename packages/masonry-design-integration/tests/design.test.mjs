import {rneDesignParameters} from '../dist/index.js';
const DESIGN_CONTEXT={force:'kN',length:'mm'};
import test from "node:test";
import assert from "node:assert/strict";
import {
  createMasonryDesignInUnits,
  defaultDesignConfiguration,
  RneE070RulesAdapter,
  AnalysisResultsAdapter,
} from "../dist/index.js";
import {
  E070ConfinementDesign2006,
  E060RectangularBeam2009,
} from "@app-alba/peru-rne";
import {
  DemandPreparer,
  SectionProposer,
  DesignVerifier,
  DesignEngine,
  ReinforcementProposer,
  DesignCoordinator,
  summarize,
  check,
  validateInput,
  SteelCatalog,
} from "@rolandoauqui99/masonry-design";
const close = (a, b, tol = 1e-9) =>
  assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${a} != ${b}`);
const section = { id: "150x200", width: 150, depth: 200 };
const wallContext = {
  analysisLevel: "moderate",
  story: 1,
  position: "edge",
  wallLength: 4000,
  largestPanel: 2500,
  columnCount: 3,
  vmCurrent: 120,
  vmFirst: 120,
  gravity: {
    direct: 30,
    leftPanel: 20,
    rightPanel: 40,
    transverseTributary: 5,
  },
};
const clone = (v) => structuredClone(v);
async function valid() {
  const c = defaultDesignConfiguration(DESIGN_CONTEXT),
    r = await createMasonryDesignInUnits(DESIGN_CONTEXT).design(c);
  assert.ok(r.alternatives.length);
  return { c, r, s: r.alternatives[0] };
}
function lintel() {
  const c = defaultDesignConfiguration(DESIGN_CONTEXT);
  c.demands = {
    ...c.demands,
    element: { ...c.demands.element, id: "D1", kind: "lintel", length: 3000 },
    regime: "ordinary-lintel",
    points: [
      {
        caseId: "U+",
        station: 1500,
        tension: 0,
        compression: 0,
        shear: 30,
        moment: 25000,
        axial: 0,
        torsion: 0,
      },
      {
        caseId: "U-",
        station: 0,
        tension: 0,
        compression: 0,
        shear: 30,
        moment: -15000,
        axial: 0,
        torsion: 0,
      },
    ],
  };
  c.constraints = {
    ...c.constraints,
    sections: { mode: "fixed", section: { width: 250, depth: 300 } },
    maxCandidates: 1000,
  };
  c.context = { ...c.context, cover: 40, effectiveDepth: 240 };
  return c;
}
test("E.070 Table 11 reference: Pc=65, F=111, Vc=28.125, T=46, C=176 kN", () => {
  const c = defaultDesignConfiguration(DESIGN_CONTEXT),
    p = new DemandPreparer(new RneE070RulesAdapter(rneDesignParameters(DESIGN_CONTEXT))).fromWall(
      c.demands.element,
      [{ caseId: "SX", shear: 40, moment: 200000, firstElasticShear: 40 }],
      wallContext,
      c.demands.origin,
    );
  assert.equal(p.points[0].caseId, "SX");
  close(p.points[0].shear, 28.125);
  close(p.points[0].tension, 46);
  close(p.points[0].compression, 176);
  assert.equal(p.regime, "cracked");
});
test("Severe actions are not amplified twice; concurrent records stay separate", () => {
  const c = defaultDesignConfiguration(DESIGN_CONTEXT),
    preparer = new DemandPreparer(new RneE070RulesAdapter(rneDesignParameters(DESIGN_CONTEXT))),
    a = preparer.fromWall(
      c.demands.element,
      [
        { caseId: "A", shear: 120, moment: 600000, firstElasticShear: 40 },
        { caseId: "B", shear: 80, moment: 300000, firstElasticShear: 40 },
      ],
      { ...wallContext, analysisLevel: "severe" },
      c.demands.origin,
    );
  close(a.points[0].compression, 176);
  close(a.points[1].compression, 101);
  assert.equal(a.points.length, 2);
  assert.equal(a.points[1].caseId, "B");
});
test("Interior column Table 11 and uncracked upper storey are distinct", () => {
  const rules = new RneE070RulesAdapter(rneDesignParameters(DESIGN_CONTEXT)),
    e = defaultDesignConfiguration(DESIGN_CONTEXT).demands.element,
    r = { caseId: "X", shear: 120, moment: 600000, firstElasticShear: 40 };
  const interior = rules.prepareWall(e, r, {
    ...wallContext,
    analysisLevel: "severe",
    position: "interior",
  });
  close(interior.point.tension, 13);
  close(interior.point.compression, 26);
  const upper = rules.prepareWall(
    e,
    { ...r, shear: 30 },
    { ...wallContext, story: 2, position: "interior", analysisLevel: "severe" },
  );
  assert.equal(upper.regime, "uncracked");
  close(upper.point.tension, 0);
});
test("E.070 column compression and combined friction/tension independently calculated", () => {
  const code = new E070ConfinementDesign2006();
  close(
    code.columnCompressionCapacityKN(21, 420, 15000, 201.06192982974676, false),
    207.04239231936742,
  );
  const x = code.columnRequirements({
    shearKN: 40,
    tensionKN: 80,
    compressionKN: 100,
    fcMPa: 21,
    fyMPa: 420,
    friction: 0.8,
    widthMm: 150,
    wallThicknessMm: 150,
    depthMm: 200,
    coverMm: 25,
    transverseWall: false,
    cracked: true,
  });
  close(x.requiredSteelMm2, 364.1456582633053);
  close(x.minimumConcreteAreaMm2, 22500);
});

test("E.060 hand reference: phiMn=152.3117647 kNm, Vc=87.6417602 kN, ld=426.5961374 mm", () => {
  const code = new E060RectangularBeam2009();
  close(code.flexureCapacityKNm(21, 420, 250, 450, 1000), 152.31176470588235);
  close(code.concreteShearKN(21, 250, 450), 87.64176016603045);
  close(
    code.straightDevelopmentMm({
      fyMPa: 420,
      fcMPa: 21,
      diameterMm: 16,
      cbMm: 40,
      topCast: false,
      epoxyCoated: false,
    }),
    426.5961374213436,
  );
  close(
    code.requiredFlexureSteelMm2(152.31176470588235, 21, 420, 250, 450),
    1000,
  );
});

test("Solera tension uses its own E.070 procedure", async () => {
  const c = defaultDesignConfiguration(DESIGN_CONTEXT);
  c.demands = {
    ...c.demands,
    element: { ...c.demands.element, kind: "solera" },
  };
  const point = new RneE070RulesAdapter(rneDesignParameters(DESIGN_CONTEXT)).prepareWall(
    c.demands.element,
    { caseId: "SX", shear: 120, moment: 600000, firstElasticShear: 40 },
    { ...wallContext, analysisLevel: "severe" },
  );
  close(point.point.tension, 37.5);
  c.demands = { ...c.demands, points: [point.point] };
  const r = await createMasonryDesignInUnits(DESIGN_CONTEXT).design(c);
  assert.ok(r.alternatives.length);
  assert.ok(r.alternatives.every((a) => a.validity === "VERIFIED"));
});
test("Section enumeration is discrete, bounded and deduplicated", () => {
  const p = new SectionProposer();
  assert.deepEqual(
    [...p.propose({ mode: "list", sections: [section, section] }, 10)].map(
      (s) => s.id,
    ),
    ["150x200"],
  );
  assert.deepEqual(
    [
      ...p.propose(
        {
          mode: "grid",
          width: { min: 150, max: 200, step: 50 },
          depth: { min: 200, max: 300, step: 50 },
        },
        3,
      ),
    ].map((s) => s.id),
    ["150x200", "150x250", "150x300"],
  );
  assert.throws(() => [
    ...p.propose(
      {
        mode: "grid",
        width: { min: 150, max: 200, step: 0 },
        depth: { min: 200, max: 300, step: 50 },
      },
      3,
    ),
  ]);
});
test("Automatic design and independent manual verification use real coordinates and actual stations", async () => {
  const { c, r, s } = await valid();
  assert.equal(r.exhaustive, true);
  assert.equal(
    createMasonryDesignInUnits(DESIGN_CONTEXT).verify(c, s.section, s.reinforcement).status,
    "VERIFIED",
  );
  const shifted = clone(s.reinforcement);
  shifted.bars[0].x = s.section.width;
  assert.equal(
    createMasonryDesignInUnits(DESIGN_CONTEXT).verify(c, s.section, shifted).status,
    "REJECTED",
  );
  const gaps = clone(s.reinforcement);
  gaps.stirrup.positions = [50, c.demands.element.length - 50];
  assert.equal(
    createMasonryDesignInUnits(DESIGN_CONTEXT).verify(c, s.section, gaps).status,
    "REJECTED",
  );
  assert.ok(s.reinforcement.stirrup.startJointPositions.length >= 2);
});
test("A cage chosen by hand is laid out as the search does: the automatic one comes back the same and verified", async () => {
  const { c, s } = await valid(), service = createMasonryDesignInUnits(DESIGN_CONTEXT);
  const bars = s.reinforcement.bars, top = Math.max(...bars.map((b) => b.y)), right = Math.max(...bars.map((b) => b.x));
  const zones = s.reinforcement.stirrup.zones, end = zones[0].spacing, middle = (zones.find((z) => z.id === "middle") ?? zones[0]).spacing;
  const spec = { bar: bars[0].catalogId, widthBars: bars.filter((b) => b.face === "top").length, depthBars: bars.filter((b) => b.x === right).length,
    tie: s.reinforcement.stirrup.catalogId, endSpacing: end, middleSpacing: middle };
  const chosen = service.cage(c, s.section, spec);
  assert.deepEqual(chosen.layout, s.reinforcement);
  assert.equal(chosen.report.status, "VERIFIED");
  assert.ok(chosen.requirements.requiredTotalSteel > 0);
  void top;
  // Hoops farther apart than the code allows, and bars that cannot fit, are not designs.
  assert.equal(service.cage(c, s.section, { ...spec, middleSpacing: 1000 }).report.status, "REJECTED");
  assert.throws(() => service.cage(c, s.section, { ...spec, widthBars: 40 }), /do not fit/);
});
test("Insufficient steel, congested and invalidly labeled manual cages are rejected", async () => {
  const { c, s } = await valid(),
    service = createMasonryDesignInUnits(DESIGN_CONTEXT);
  for (const mutate of [
    (l) => {
      l.bars = l.bars.slice(0, 2);
    },
    (l) => {
      l.bars[1] = { ...l.bars[0] };
    },
    (l) => {
      l.bars[0].face = "top";
    },
    (l) => {
      l.stirrup.hookTail = 10;
    },
    (l) => {
      l.bars[0].startExtension = 20;
    },
    (l) => {
      l.bars[0].area *= 3;
    },
  ]) {
    const l = clone(s.reinforcement);
    mutate(l);
    assert.equal(service.verify(c, s.section, l).status, "REJECTED");
  }
});
test("Impossible section and unavailable catalogs yield no fabricated alternative", async () => {
  for (const mutate of [
    (c) => {
      c.constraints.sections = {
        mode: "fixed",
        section: { width: 60, depth: 60 },
      };
    },
    (c) => {
      c.catalog.bars = c.catalog.bars.map((b) => ({ ...b, available: false }));
    },
  ]) {
    const c = defaultDesignConfiguration(DESIGN_CONTEXT);
    mutate(c);
    const r = await createMasonryDesignInUnits(DESIGN_CONTEXT).design(c);
    assert.equal(r.status, "NO_SOLUTION");
    assert.equal(r.alternatives.length, 0);
  }
});
test("Bending/shear lintel validates both signs using actual effective depths", async () => {
  const c = lintel(),
    r = await createMasonryDesignInUnits(DESIGN_CONTEXT).design(c);
  assert.ok(r.alternatives.length, JSON.stringify(r.rejectedChecks));
  const s = r.alternatives[0];
  assert.ok(
    s.verification.checks.some((v) => v.id.startsWith("lintel.flexure.U+")),
  );
  assert.ok(
    s.verification.checks.some((v) => v.id.startsWith("lintel.flexure.U-")),
  );
  assert.equal(s.validity, "VERIFIED");
});
test("Unsupported interaction and unevaluated mandatory checks never pass", async () => {
  const c = lintel();
  c.context = {
    ...c.context,
    deflectionSensitive: true,
    lintelRole: "seismic-coupling",
  };
  const r = await createMasonryDesignInUnits(DESIGN_CONTEXT).design(c);
  assert.equal(r.alternatives.length, 0);
  assert.ok(r.incompleteCandidates > 0);
  const reference = { code: "E.060", edition: "2009", clause: "test" };
  assert.equal(
    summarize([
      check("missing", "missing", null, null, "NOT_EVALUATED", reference),
    ]).status,
    "INCOMPLETE",
  );
});
test("Requirements mode selects no bars and leaves inputs unchanged", () => {
  const c = defaultDesignConfiguration(DESIGN_CONTEXT),
    before = JSON.stringify(c),
    r = createMasonryDesignInUnits(DESIGN_CONTEXT).calculateRequirements(c, section);
  assert.ok(r.requiredTotalSteel >= 201);
  assert.equal("reinforcement" in r, false);
  assert.equal(JSON.stringify(c), before);
});
test("Cancellation and raw-candidate limits terminate exploration deterministically", async () => {
  const c = defaultDesignConfiguration(DESIGN_CONTEXT),
    controller = new AbortController();
  controller.abort();
  const aborted = await createMasonryDesignInUnits(DESIGN_CONTEXT).design(c, {
    signal: controller.signal,
  });
  assert.equal(aborted.status, "CANCELLED");
  assert.equal(aborted.alternatives.length, 0);
  c.constraints = { ...c.constraints, maxCandidates: 1 };
  const limited = await createMasonryDesignInUnits(DESIGN_CONTEXT).design(c);
  assert.equal(limited.status, "LIMIT_REACHED");
  assert.equal(limited.explored, 1);
  assert.equal(limited.exhaustive, false);
  const a = await createMasonryDesignInUnits(DESIGN_CONTEXT).design(defaultDesignConfiguration(DESIGN_CONTEXT)),
    b = await createMasonryDesignInUnits(DESIGN_CONTEXT).design(defaultDesignConfiguration(DESIGN_CONTEXT));
  assert.deepEqual(a, b);
});
test("Nonfinite data, unit mismatch and catalog duplicates are rejected", () => {
  const c = defaultDesignConfiguration(DESIGN_CONTEXT);
  c.materials.concrete.fc = NaN;
  assert.throws(() => validateInput(c));
  const d = defaultDesignConfiguration(DESIGN_CONTEXT);
  d.demands.units = { ...d.demands.units, force: "tonf" };
  assert.throws(() => validateInput(d));
  const catalog = defaultDesignConfiguration(DESIGN_CONTEXT).catalog;
  catalog.bars.push(catalog.bars[0]);
  assert.throws(() => new SteelCatalog(catalog));
});
function analysis() {
  return {
    engine: "etabs",
    modelId: "MODEL",
    diagnostics: [],
    cases: [
      {
        caseId: "SX",
        converged: true,
        equilibriumError: 0,
        levels: [],
        wallActions: [
          {
            wallId: "M1X",
            levelId: "N1",
            shear: 40 / 9.80665,
            moment: 200 / 9.80665,
            axial: 100,
            station: "bottom",
            direction: "x",
          },
        ],
        appliedResultant: { fx: 0, fy: 0, mz: 0 },
        baseReaction: { fx: 0, fy: 0, mz: 0 },
      },
    ],
  };
}
const importContext = {
  forceUnit: "tonf",
  lengthUnit: "m",
  modelRevision: "r1",
  analysisRevision: "a1",
  caseIds: ["SX"],
  equilibriumTolerance: 0.01,
  actionLevel: "ultimate-member",
};
test("Analysis adapter converts units and does not transfer wall axial force to confinement", () => {
  const c = defaultDesignConfiguration(DESIGN_CONTEXT),
    adapter = new AnalysisResultsAdapter(DESIGN_CONTEXT),
    r = adapter.wall(
      analysis(),
      c.demands.element,
      importContext,
      wallContext,
      "N1",
    );
  close(r.points[0].compression, 176);
  assert.equal(r.points[0].axial, 0);
  assert.equal(r.origin.modelId, "MODEL");
  assert.equal(r.origin.analysisRevision, "a1");
  assert.throws(
    () =>
      adapter.wall(
        analysis(),
        { ...c.demands.element, wallId: "OTHER" },
        importContext,
        wallContext,
        "N1",
      ),
    /association/,
  );
});
test("Failed cases, absent signed member output and mismatched association are rejected", () => {
  const adapter = new AnalysisResultsAdapter(DESIGN_CONTEXT),
    a = analysis(),
    e = { ...defaultDesignConfiguration(DESIGN_CONTEXT).demands.element, kind: "lintel" };
  assert.throws(
    () => adapter.lintel(a, e, importContext, "D1", "m3-v2", 1),
    /missing/,
  );
  a.cases[0].converged = false;
  assert.throws(
    () => adapter.wall(a, e, importContext, wallContext, "N1"),
    /Unusable/,
  );
});

test("Signed lintel import preserves cases, station sides and steps; envelopes are rejected", () => {
  const a = analysis(),
    row = {
      frameId: "D1",
      etabsName: "D1",
      kind: "lintel",
      levelId: "N1",
      wallId: "M1X",
      element: "e1",
      station: 1,
      elementStation: 1,
      stepType: "",
      step: 0,
      p: 0,
      v2: 2,
      v3: 0,
      t: 0,
      m2: 0,
      m3: -3,
    };
  a.cases[0].details = { frameStations: [row, { ...row, element: "e2" }] };
  const e = { ...defaultDesignConfiguration(DESIGN_CONTEXT).demands.element, kind: "lintel" },
    adapter = new AnalysisResultsAdapter(DESIGN_CONTEXT),
    d = adapter.lintel(a, e, importContext, "D1", "m3-v2", -1);
  assert.equal(d.points[0].caseId, "SX");
  assert.notEqual(d.points[0].sourceRecordId, d.points[1].sourceRecordId);
  close(d.points[0].moment, 29419.95);
  close(d.points[0].station, 1000);
  const config = defaultDesignConfiguration(DESIGN_CONTEXT);
  config.demands = d;
  validateInput(config);
  a.cases[0].details.frameStations[0].stepType = "Max";
  assert.throws(
    () => adapter.lintel(a, e, importContext, "D1", "m3-v2", 1),
    /envelope/,
  );
  assert.throws(
    () =>
      adapter.lintel(
        a,
        e,
        { ...importContext, actionLevel: "wall-procedure" },
        "D1",
        "m3-v2",
        1,
      ),
    /ultimate/,
  );
});

test("Physical effective diameters affect the cage and remain traceable to its catalog", async () => {
  const c = defaultDesignConfiguration(DESIGN_CONTEXT);
  c.catalog.bars = c.catalog.bars.map((b) => ({
    ...b,
    effectiveDiameter: b.diameter + 1,
  }));
  const r = await createMasonryDesignInUnits(DESIGN_CONTEXT).design(c);
  assert.ok(r.alternatives.length);
  const a = r.alternatives[0];
  assert.ok(
    a.reinforcement.bars.every(
      (b) => b.effectiveDiameter === b.diameter + 1,
    ),
  );
  const tampered = structuredClone(a.reinforcement);
  delete tampered.bars[0].effectiveDiameter;
  assert.equal(
    createMasonryDesignInUnits(DESIGN_CONTEXT).verify(c, a.section, tampered).status,
    "REJECTED",
  );
});
test("Missing assumed effective depth produces explicit unevaluated requirements, no invented value", () => {
  const c = lintel();
  c.context = { ...c.context, effectiveDepth: 0 };
  const r = createMasonryDesignInUnits(DESIGN_CONTEXT).calculateRequirements(c, {
    id: "250x300",
    width: 250,
    depth: 300,
  });
  assert.equal(r.effectiveDepth, 0);
  assert.equal(r.requiredTotalSteel, null);
  assert.ok(r.checks.some((x) => x.status === "NOT_EVALUATED"));
});

test("E.070 11.10: a confinement element of a plastered wall takes 20 mm to its ties, of a fair-faced one 30 mm", async () => {
  const design = async (exposure, cover) => {
    const c = defaultDesignConfiguration(DESIGN_CONTEXT);
    c.context = { ...c.context, exposure, cover };
    return createMasonryDesignInUnits(DESIGN_CONTEXT).design(c);
  };
  const coverCheck = (r) => (r.alternatives[0]?.verification.checks ?? r.rejectedChecks ?? []).find((v) => v.id === "cover.minimum");
  assert.equal(coverCheck(await design("interior", 25)).status, "PASS");
  const fairFaced = await design("fair-faced", 25);
  assert.equal(fairFaced.alternatives.length, 0, "25 mm is not enough in a fair-faced wall");
  assert.ok(JSON.stringify(fairFaced.rejectedChecks ?? fairFaced).includes("cover.minimum"));
  assert.equal(coverCheck(await design("fair-faced", 30)).status, "PASS");
});
