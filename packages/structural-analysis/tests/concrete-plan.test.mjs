import test from "node:test";
import assert from "node:assert/strict";
import { AutoCadConcretePlanSource } from "../dist/sources/AutoCadConcretePlanSource.js";
import { ByLayer } from '@app-alba/analysis-core';
import { concreteConfig, concreteFixture } from "./concrete-fixture.mjs";
import { OpenSeesConcreteStrategy } from "@app-alba/opensees-engine";
import { ConcreteBoundaryAssembler } from "@app-alba/structural-core";
const rect = (handle, x, y) => ({
  handle,
  type: "Polyline",
  closed: true,
  points: [
    [-0.25, -0.15],
    [0.25, -0.15],
    [0.25, 0.15],
    [-0.25, 0.15],
  ].map(([dx, dy]) => ({ x: x + dx, y: y + dy, z: 0 })),
  length: 1.6,
  area: 0.15,
});
const columns = [rect("A", 0, 0), rect("B", 4, 0)];
const beam = {
  handle: "E",
  type: "Line",
  closed: false,
  points: [
    { x: 0.25, y: 0, z: 0 },
    { x: 3.75, y: 0, z: 0 },
  ],
  length: 3.5,
  area: 0,
};
const query = {
  getGeometryByLayer: async (l) => (l === "C" ? columns : [beam]),
  getTagsByHandles: async () => ({ A: "C1", B: "C2", E: "V1" }),
  getGeometryByTag: async () => [],
};
const level = {
  id: "N1",
  bottom: 0,
  top: 3,
  columns: { selector: new ByLayer("C"), layer: "C" },
  beams: { selector: new ByLayer("B"), layer: "B" },
  beamEndSnapDistance: 0.26,
};
test("2D plan preserves beam faces and connects them to column centroids through joint offsets", async () => {
  const model = await new AutoCadConcretePlanSource().load(
    query,
    [level],
    concreteConfig,
  );
  assert.equal(model.frames.length, 3);
  assert.equal(model.nodes.length, 4);
  assert.equal(model.frames[2].physical.tag, "V1");
  assert.equal(model.frames[2].physical.start.x, 0.25);
  assert.equal(model.frames[2].physical.end.x, 3.75);
  assert.equal(model.frames[2].jointOffsets.i.x, 0.25);
  assert.equal(model.frames[2].jointOffsets.j.x, -0.25);
  assert.ok(Math.abs(model.frames[2].jointOffsets.i.y) < 1e-10);
  assert.equal(model.frames[0].physical.rotationDegrees, 0);
});
test("missing tags and ambiguous snapping are rejected", async () => {
  await assert.rejects(
    new AutoCadConcretePlanSource().load(
      { ...query, getTagsByHandles: async () => ({}) },
      [level],
      concreteConfig,
    ),
    /Missing column tag/,
  );
  await assert.rejects(
    new AutoCadConcretePlanSource().load(
      query,
      [{ ...level, beamEndSnapDistance: 5 }],
      concreteConfig,
    ),
    /Ambiguous/,
  );
});
test("empty CAD selection reports the level and source layers before boundary assignment", async () => {
  await assert.rejects(
    new AutoCadConcretePlanSource().load(
      {
        ...query,
        getGeometryByLayer: async () => [],
        getTagsByHandles: async () => {
          throw new Error("should not query tags");
        },
      },
      [level],
      concreteConfig,
    ),
    /Level "N1": no CAD geometry selected.*layer:C.*layer:B/,
  );
});
test("explicit handle policy supports untagged drawings and preserves separate beam source layers", async () => {
  const second = {
    ...beam,
    handle: "F",
    points: [
      { x: 0, y: 0, z: 0 },
      { x: 0, y: 4, z: 0 },
    ],
  };
  const model = await new AutoCadConcretePlanSource().load(
    {
      ...query,
      getGeometryByLayer: async (layer) =>
        layer === "C" ? columns : layer === "BX" ? [beam] : [second],
      getTagsByHandles: async () => ({ A: "C1" }),
    },
    [
      {
        ...level,
        missingTagPolicy: "handle",
        beams: [
          { selector: new ByLayer("BX"), layer: "BX" },
          { selector: new ByLayer("BY"), layer: "BY" },
        ],
      },
    ],
    concreteConfig,
  );
  assert.equal(
    model.frames.find((f) => f.physical.sourceHandle === "A").physical.tag,
    "C1",
  );
  assert.equal(
    model.frames.find((f) => f.physical.sourceHandle === "B").physical.tag,
    "COLUMN:B",
  );
  for (const [handle, layer] of [
    ["E", "BX"],
    ["F", "BY"],
  ]) {
    const member = model.frames.find(
      (f) => f.physical.sourceHandle === handle,
    ).physical;
    assert.equal(member.tag, `BEAM:${handle}`);
    assert.equal(member.layer, layer);
  }
});
test("boundary diagnostics distinguish supports, diaphragms and nodal load selectors", () => {
  const model = concreteFixture(),
    assembler = new ConcreteBoundaryAssembler();
  const supports = [
    {
      select: { elevation: 0 },
      restraint: [true, true, true, true, true, true],
    },
  ];
  assert.throws(
    () =>
      assembler.assemble(model, {
        supports: [{ ...supports[0], select: { elevation: -1 } }],
        cases: [],
      }),
    /Support rule 1:.*elevation.*-1.*available elevations \(m\): 0, 3, 6/,
  );
  assert.throws(
    () =>
      assembler.assemble(model, {
        supports,
        diaphragms: [{ id: "ROOF", elevation: 9 }],
        cases: [],
      }),
    /Diaphragm "ROOF":.*elevation.*9/,
  );
  assert.throws(
    () =>
      assembler.assemble(model, {
        supports,
        cases: [
          {
            id: "SX",
            nodal: [
              {
                select: { tags: ["absent"] },
                values: [1, 0, 0, 0, 0, 0],
                distribution: "total",
              },
            ],
          },
        ],
      }),
    /Load case "SX", nodal load 1:.*absent/,
  );
  assert.throws(
    () =>
      assembler.assemble(
        { units: model.units, nodes: [], frames: [] },
        { supports, cases: [] },
      ),
    /Concrete model has no nodes or frames/,
  );
});
test("two-storey concrete frame runs with gravity and lateral load; diaphragms move together", async () => {
  const model = concreteFixture();
  const result = await new OpenSeesConcreteStrategy().analyze(model);
  for (const c of result.cases) assert.ok(c.equilibrium.error < 1e-7);
  const lateral = result.cases.find((c) => c.id === "SX");
  const d = model.diaphragms[1];
  const u = lateral.nodes.find((n) => n.id === d.master).displacements;
  for (const id of d.nodes) {
    const n = model.nodes.find((n) => n.id === id),
      v = lateral.nodes.find((n) => n.id === id).displacements,
      master = model.nodes.find((n) => n.id === d.master);
    assert.ok(
      Math.abs(v[0] - (u[0] - (n.position.y - master.position.y) * u[5])) <
        1e-9,
    );
  }
});
