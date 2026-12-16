import test from "node:test";
import assert from "node:assert/strict";
import {
  ConcretePropertyResolver,
  ConcreteFrameAssembler,
} from "@app-alba/structural-core";
import { AutoCadConcreteModelSource } from "../dist/sources/AutoCadConcreteModelSource.js";
const config = () => ({
  materials: {
    C: {
      type: "concrete",
      fc: 2100,
      elasticModulus: 2e6,
      poissonRatio: 0.2,
      unitWeight: 2.4,
    },
  },
  sections: {
    S: { type: "rectangle", width: 0.3, depth: 0.5, material: "C" },
    T: { type: "rectangle", width: 0.4, depth: 0.6, material: "C" },
  },
  assignments: [{ id: "default", priority: 0, select: {}, section: "S" }],
});
const member = (id, start, end) => ({
  id,
  tag: id,
  layer: "COLUMNAS",
  level: "N1",
  role: "column",
  sourceHandle: id,
  start,
  end,
});
const a = member("C1", { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 3 });
test("properties inherit and override per field with trace", () => {
  const c = config();
  c.assignments.push({
    id: "override",
    priority: 10,
    select: { tags: ["C1"] },
    section: "T",
  });
  const [m] = new ConcretePropertyResolver().resolve([a], c);
  assert.equal(m.sectionId, "T");
  assert.equal(m.modifiers.I22, 1);
  assert.deepEqual(m.appliedRules, ["override"]);
});
test("conflicts and missing sections fail before modeling", () => {
  const c = config();
  c.assignments.push({ id: "conflict", priority: 0, select: {}, section: "T" });
  assert.throws(
    () => new ConcretePropertyResolver().resolve([a], c),
    /Conflicting/,
  );
  c.assignments = [];
  assert.throws(
    () => new ConcretePropertyResolver().resolve([a], c),
    /Missing section/,
  );
});
test("column and beam share node; duplicate geometry is rejected", () => {
  const b = { ...member("B1", a.end, { x: 4, y: 0, z: 3 }), role: "beam" };
  const resolved = new ConcretePropertyResolver().resolve([a, b], config());
  const model = new ConcreteFrameAssembler().assemble(resolved);
  assert.equal(model.nodes.length, 3);
  assert.equal(model.frames[0].nodeJ, model.frames[1].nodeI);
  assert.throws(
    () =>
      new ConcreteFrameAssembler().assemble([
        resolved[0],
        { ...resolved[0], id: "duplicate" },
      ]),
    /Overlapping/,
  );
});
test("CAD source preserves handle, tag and elevation", async () => {
  const selector = {
    resolve: async () => [
      { handle: "AA", type: "Line", points: [a.start, a.end], closed: false },
    ],
    resolveLabels: async () => new Map([["AA", "C1"]]),
  };
  const model = await new AutoCadConcreteModelSource().load(
    { getTagsByHandles: async () => ({ AA: "C1" }) },
    [
      {
        selector,
        layer: "COLUMNAS",
        level: "N1",
        role: "column",
        elevationOffset: 1,
      },
    ],
    config(),
  );
  assert.equal(model.nodes[0].position.z, 1);
  assert.equal(model.frames[0].physical.sourceHandle, "AA");
});
