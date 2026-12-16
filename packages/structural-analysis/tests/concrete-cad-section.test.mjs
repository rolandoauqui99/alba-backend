import test from "node:test";
import assert from "node:assert/strict";
import {
  Polygon,
  PolygonSectionGeometry,
  PolygonTorsionSolver,
} from "@app-alba/analysis-core";
import { AutoCadConcretePlanSource } from "../dist/sources/AutoCadConcretePlanSource.js";
import {
  ConcreteBoundaryAssembler,
  frameProperties,
} from "@app-alba/structural-core";
import { OpenSeesConcreteStrategy } from "@app-alba/opensees-engine";
import { CsiConcreteStrategy } from "@app-alba/csi-engine";
const contour = [
  { x: 0, y: 0 },
  { x: 0.6, y: 0 },
  { x: 0.6, y: 0.2 },
  { x: 0.2, y: 0.2 },
  { x: 0.2, y: 0.6 },
  { x: 0, y: 0.6 },
];
const config = {
  units: { force: "tonf", length: "m" },
  materials: {
    C: {
      type: "concrete",
      fc: 2100,
      elasticModulus: 2e6,
      poissonRatio: 0.2,
      unitWeight: 2.4,
    },
  },
  assignments: [
    {
      id: "cad",
      priority: 0,
      select: { role: "column" },
      sectionSource: "cad",
      material: "C",
    },
  ],
};
const query = { getTagsByHandles: async () => ({ L: "C1" }) };
const level = {
  id: "N1",
  bottom: 0,
  top: 3,
  columns: {
    layer: "C",
    selector: {
      resolve: async () => [
        {
          handle: "L",
          closed: true,
          points: contour.map((p) => ({ ...p, z: 0 })),
        },
      ],
    },
  },
  beams: { layer: "B", selector: { resolve: async () => [] } },
};
const near = (a, b, tol = 1e-8) =>
  assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${a} != ${b}`);
test("CAD L column reuses Polygon area centroid and shear; no dimensions catalog", async () => {
  const model = await new AutoCadConcretePlanSource().load(
      query,
      [level],
      config,
    ),
    f = model.frames[0].physical,
    p = frameProperties(f);
  near(p.A, 0.2);
  near(f.start.x, 0.22);
  near(f.start.y, 0.22);
  near(f.rotationDegrees, 45);
  const polygon = new Polygon(f.section.contour);
  near(p.I22, polygon.Ix());
  near(p.I33, polygon.Iy());
  near(p.AS2, p.A * polygon.kx());
  near(p.AS3, p.A * polygon.ky());
  assert.ok(p.J < polygon.J() / 2);
  assert.equal(f.section.torsionMethod, "prandtl-fem");
  assert.ok(f.section.torsionRelativeChange < 0.035);
  const analysis = new ConcreteBoundaryAssembler().assemble(model, {
    supports: [
      {
        select: { elevation: 0 },
        restraint: [true, true, true, true, true, true],
      },
    ],
    cases: [
      { id: "G", selfWeight: true },
      {
        id: "X",
        nodal: [
          {
            select: { elevation: 3 },
            values: [10, 0, 0, 0, 0, 0],
            distribution: "total",
          },
        ],
      },
    ],
  });
  near(analysis.cases[0].uniform[0].global[2], -0.48);
  const result = await new OpenSeesConcreteStrategy().analyze(analysis);
  assert.ok(result.cases.every((c) => c.equilibrium.error < 1e-7));
});
test("polygon geometry is translation and winding independent", () => {
  const g = new PolygonSectionGeometry(),
    a = g.calculate(contour),
    b = g.calculate(
      [...contour]
        .reverse()
        .map((p) => ({ x: p.x + 500000, y: p.y + 8000000 })),
    );
  near(a.area, b.area);
  near(b.centroid.x, 500000.22);
  near(b.centroid.y, 8000000.22);
  near(a.i22, b.i22);
  near(a.i33, b.i33);
  assert.throws(
    () =>
      g.calculate([
        { x: 0, y: 0 },
        { x: 1, y: 1 },
        { x: 0, y: 1 },
        { x: 1, y: 0 },
      ]),
    /intersect/,
  );
});
test("Prandtl solver agrees with rectangular Saint-Venant series", () => {
  const a = 0.5,
    b = 0.3;
  let series = 0;
  for (let n = 1; n < 200; n += 2)
    series += Math.tanh((n * Math.PI * a) / (2 * b)) / n ** 5;
  const exact =
    ((a * b ** 3) / 3) * (1 - ((192 * b) / (Math.PI ** 5 * a)) * series);
  const calculated = new PolygonTorsionSolver().calculate([
    { x: 0, y: 0 },
    { x: a, y: 0 },
    { x: a, y: b },
    { x: 0, y: b },
  ]);
  assert.ok(Math.abs(calculated.value / exact - 1) < 0.04);
});
test("CSI polygon uses General properties rather than bounding rectangle", async () => {
  const geometry = await new AutoCadConcretePlanSource().load(
    query,
    [level],
    config,
  );
  const model = new ConcreteBoundaryAssembler().assemble(geometry, {
    supports: [
      {
        select: { elevation: 0 },
        restraint: [true, true, true, true, true, true],
      },
    ],
    cases: [],
  });
  const calls = [];
  const group = (name) =>
    new Proxy(
      {},
      {
        get:
          (_, method) =>
          async (...args) => {
            calls.push({ name, method, args });
            if (method === "addCartesian" || method === "addByPoint")
              return { name: args[3] };
          },
      },
    );
  const client = new Proxy({}, { get: (_, name) => group(name) });
  await new CsiConcreteStrategy(
    client,
    "sap2000",
    "C:/temporary/l.sdb",
      { units: { force: "tf", length: "m" } },
  ).createModel(model);
  assert.equal(calls.filter((c) => c.method === "setRectangle").length, 0);
  const call = calls.find((c) => c.method === "setGeneral");
  near(call.args[4], 0.2);
  near(call.args[7], model.frames[0].physical.section.properties.J);
});
