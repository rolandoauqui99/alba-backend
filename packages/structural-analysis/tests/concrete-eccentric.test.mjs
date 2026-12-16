import test from "node:test";
import assert from "node:assert/strict";
import {
  ConcretePropertyResolver,
  ConcreteFrameAssembler,
  ConcreteBoundaryAssembler,
  ConcreteCadSectionFactory,
} from "@app-alba/structural-core";
import {
  CsiConcreteSectionRegistry,
  CsiConcreteStrategy,
} from "@app-alba/csi-engine";
import { OpenSeesConcreteStrategy } from "@app-alba/opensees-engine";
import { concreteConfig } from "./concrete-fixture.mjs";
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);

test("native eccentric beam retains its physical axis and transfers the offset moment to its support", async () => {
  const geometry = new ConcreteFrameAssembler().assemble(
    new ConcretePropertyResolver().resolve(
      [
        {
          id: "B",
          tag: "B",
          layer: "B",
          level: "N1",
          sourceHandle: "B",
          role: "beam",
          start: { x: 0, y: 0.25, z: 0 },
          end: { x: 4, y: 0.25, z: 0 },
          jointStart: { x: 0, y: 0, z: 0 },
          jointEnd: { x: 4, y: 0, z: 0 },
        },
      ],
      concreteConfig,
    ),
  );
  const model = new ConcreteBoundaryAssembler().assemble(geometry, {
    supports: [
      {
        select: { position: { x: 0, y: 0, z: 0 } },
        restraint: [true, true, true, true, true, true],
      },
    ],
    cases: [{ id: "G", uniform: [{ tags: ["B"], global: [0, 0, -1] }] }],
  });
  const result = await new OpenSeesConcreteStrategy().analyze(model);
  const r = result.cases[0].reactions[0].values;
  near(r[2], 4);
  near(r[3], 1);
  near(r[4], -8);
  near(result.cases[0].equilibrium.applied[3], -1);
  near(result.cases[0].equilibrium.applied[4], 8);
});

test("section registry merges numerical noise, vertex order, rotations and mirrored L shapes", () => {
  const registry = new CsiConcreteSectionRegistry("section-designer");
  const material = concreteConfig.materials.C;
  const factory = new ConcreteCadSectionFactory();
  const points = [
    { x: 0, y: 0 },
    { x: 0.9, y: 0 },
    { x: 0.9, y: 0.25 },
    { x: 0.3, y: 0.25 },
    { x: 0.3, y: 0.9 },
    { x: 0, y: 0.9 },
  ];
  const a = factory.create(points, "C");
  const b = factory.create(
    points.map((p) => ({ x: 100 - p.x, y: 200 + p.y })).reverse(),
    "C",
  );
  const one = registry.assign(a, material),
    two = registry.assign(b, material);
  assert.equal(one.name, two.name);
  assert.equal(two.mirror2, true);
  assert.equal(
    two.rotationAdjustment,
    0,
    "mirrored L must not acquire the native 180-degree regression",
  );
  const rectangular = registry.assign(
    { type: "rectangle", material: "C", width: 0.25, depth: 0.5 },
    material,
  );
  assert.equal(
    registry.assign(
      { type: "rectangle", material: "C", width: 0.25000000000003, depth: 0.5 },
      material,
    ).name,
    rectangular.name,
  );
  const turned = registry.assign(
    { type: "rectangle", material: "C", width: 0.5, depth: 0.25 },
    material,
  );
  assert.equal(turned.name, rectangular.name);
  assert.equal(turned.swapAxes, true);
  assert.notEqual(registry.assign(a, { ...material, fc: 2800 }).name, one.name);
});
test("CSI eccentric connections follow native I/J reversal and keep stiffness transformation active", async () => {
  const geometry = new ConcreteFrameAssembler().assemble(
    new ConcretePropertyResolver().resolve(
      [
        {
          id: "B",
          tag: "B",
          layer: "B",
          level: "N1",
          sourceHandle: "B",
          role: "beam",
          start: { x: 0, y: 0.25, z: 0 },
          end: { x: 4, y: 0.25, z: 0 },
          jointStart: { x: 0, y: 0, z: 0 },
          jointEnd: { x: 4, y: 0.5, z: 0 },
        },
      ],
      concreteConfig,
    ),
  );
  const model = new ConcreteBoundaryAssembler().assemble(geometry, {
    supports: [
      {
        select: { position: { x: 0, y: 0, z: 0 } },
        restraint: [true, true, true, true, true, true],
      },
    ],
    cases: [],
  });
  let connection, insertion;
  const group = (name) =>
    new Proxy(
      {},
      {
        get:
          (_, method) =>
          async (...args) => {
            if (method === "addCartesian") return { name: args[3] };
            if (method === "addByPoint") {
              connection = { point1: args[1], point2: args[0] };
              return { name: args[3] };
            }
            if (method === "getPoints") return connection;
            if (method === "setInsertionPoint")
              insertion = {
                cardinalPoint: args[1],
                mirror2: args[2],
                stiffTransform: args[3],
                offset1: args[4],
                offset2: args[5],
                cSys: args[6],
              };
            if (method === "getInsertionPoint") return insertion;
          },
      },
    );
  const client = new Proxy({}, { get: (_, name) => group(name) });
  const result = await new CsiConcreteStrategy(
    client,
    "sap2000",
    "C:/temporary/offset.sdb",
      { units: { force: "tf", length: "m" } },
  ).createModel(model);
  assert.deepEqual(insertion.offset1, [0, -0.25, 0]);
  assert.deepEqual(insertion.offset2, [0, 0.25, 0]);
  assert.equal(insertion.stiffTransform, true);
  assert.equal(insertion.cSys, "Global");
  assert.equal(result.sectionAssignments[0].nativeReversed, true);
});
