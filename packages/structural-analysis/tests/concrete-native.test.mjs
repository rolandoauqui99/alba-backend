import test from "node:test";
import assert from "node:assert/strict";
import {
  ConcretePropertyResolver,
  ConcreteFrameAssembler,
  ConcreteBoundaryAssembler,
  frameProperties,
} from "@app-alba/structural-core";
import { OpenSeesConcreteStrategy } from "@app-alba/opensees-engine";
const conf = {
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
  sections: { S: { type: "rectangle", width: 0.3, depth: 0.5, material: "C" } },
  assignments: [{ id: "all", priority: 0, select: {}, section: "S" }],
};
const member = (id, start, end) => ({
  id,
  tag: id,
  layer: "X",
  level: "N1",
  role: "beam",
  sourceHandle: id,
  start,
  end,
});
const prepare = (ms) =>
  new ConcreteFrameAssembler().assemble(
    new ConcretePropertyResolver().resolve(ms, conf),
  );
const near = (a, b) =>
  assert.ok(Math.abs(a - b) < 1e-6 * Math.max(1, Math.abs(b)), `${a} != ${b}`);
test("native OpenSees cantilever agrees with Timoshenko analytical displacement", async () => {
  const geom = prepare([
    member("C", { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 3 }),
  ]);
  const model = new ConcreteBoundaryAssembler().assemble(geom, {
    supports: [
      {
        select: { elevation: 0 },
        restraint: [true, true, true, true, true, true],
      },
    ],
    cases: [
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
  const result = await new OpenSeesConcreteStrategy().analyze(model);
  const p = frameProperties(geom.frames[0].physical),
    G = 2e6 / 2.4,
    expected = (10 * 27) / (3 * 2e6 * p.I33) + (10 * 3) / (G * p.AS2);
  near(
    result.cases[0].nodes.find((n) => n.id === "N2").displacements[0],
    expected,
  );
  near(result.cases[0].reactions[0].values[0], -10);
  near(result.cases[0].reactions[0].values[4], -30);
});
test("native uniform gravity retains fixed-end moments", async () => {
  const geom = prepare([
    member("B", { x: 0, y: 0, z: 0 }, { x: 4, y: 0, z: 0 }),
  ]);
  const model = new ConcreteBoundaryAssembler().assemble(geom, {
    supports: [
      {
        select: { position: { x: 0, y: 0, z: 0 } },
        restraint: [true, true, true, true, true, true],
      },
    ],
    cases: [{ id: "G", uniform: [{ tags: ["B"], global: [0, 0, -2] }] }],
  });
  const r = await new OpenSeesConcreteStrategy().analyze(model);
  near(r.cases[0].reactions[0].values[2], 8);
  near(r.cases[0].reactions[0].values[4], -16);
});
test("intersections split frames and preserve source mapping; skew bars stay separate", () => {
  const m = prepare([
    member("A", { x: -1, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }),
    member("B", { x: 0, y: -1, z: 0 }, { x: 0, y: 1, z: 0 }),
  ]);
  assert.equal(m.frames.length, 4);
  assert.equal(m.nodes.length, 5);
  assert.equal(m.frames.filter((f) => f.physical.id === "A").length, 2);
  const skew = prepare([
    member("A", { x: -1, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }),
    member("B", { x: 0, y: -1, z: 1 }, { x: 0, y: 1, z: 1 }),
  ]);
  assert.equal(skew.nodes.length, 4);
});
