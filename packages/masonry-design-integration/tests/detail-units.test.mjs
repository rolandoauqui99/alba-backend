import test from "node:test";
import assert from "node:assert/strict";
import {
  createMasonryDesignInUnits,
  defaultDesignConfiguration,
  createDesignDetailSource,
  DesignDetailUnitsAdapter,
  drawingLengthUnit,
  readDrawingLengthUnit,
  createDesignConfigurationDocument,
  parseDesignConfigurationDocument,
  createDesignResultDocument,
} from "../dist/index.js";
const contexts = [
  { force: "N", length: "mm" },
  { force: "kN", length: "m" },
  { force: "tf", length: "m" },
];
const adapter = new DesignDetailUnitsAdapter();
const near = (a, b) =>
  assert.ok(
    Math.abs(a - b) <=
      1e-10 * Math.max(Math.abs(a), Math.abs(b), Number.MIN_VALUE),
    `${a} != ${b}`,
  );
async function example(context = contexts[0]) {
  const configuration = defaultDesignConfiguration(context);
  configuration.catalog = {
    ...configuration.catalog,
    bars: configuration.catalog.bars.map((b) => ({
      ...b,
      effectiveDiameter: b.diameter * 1.01,
    })),
  };
  const result =
    await createMasonryDesignInUnits(context).design(configuration);
  assert.equal(result.status, "COMPLETED");
  assert.ok(result.alternatives.length);
  return { configuration, result, solution: result.alternatives[0] };
}
function compareGeometry(a, b, scale) {
  near(a.element.length * scale, b.element.length);
  near(a.section.width * scale, b.section.width);
  near(a.section.depth * scale, b.section.depth);
  const r = a.reinforcement,
    q = b.reinforcement;
  assert.equal(r.bars.length, q.bars.length);
  r.bars.forEach((p, i) => {
    const v = q.bars[i];
    assert.equal(p.catalogId, v.catalogId);
    for (const k of [
      "x",
      "y",
      "diameter",
      "effectiveDiameter",
      "startExtension",
      "endExtension",
    ])
      near(p[k] * scale, v[k]);
    near(p.area * scale ** 2, v.area);
  });
  for (const k of [
    "diameter",
    "effectiveDiameter",
    "hookTail",
    "bendInsideDiameter",
  ])
    near(r.stirrup[k] * scale, q.stirrup[k]);
  near(r.stirrup.area * scale ** 2, q.stirrup.area);
  assert.equal(r.stirrup.hookDegrees, q.stirrup.hookDegrees);
  r.stirrup.centerline.forEach((p, i) => {
    near(p.x * scale, q.stirrup.centerline[i].x);
    near(p.y * scale, q.stirrup.centerline[i].y);
  });
  for (const k of [
    "positions",
    "startJointPositions",
    "endJointPositions",
    "footingPositions",
  ]) {
    assert.equal(r.stirrup[k].length, q.stirrup[k].length);
    r.stirrup[k].forEach((n, i) => near(n * scale, q.stirrup[k][i]));
  }
  r.stirrup.zones.forEach((z, i) => {
    for (const k of ["from", "to", "spacing"])
      near(z[k] * scale, q.stirrup.zones[i][k]);
  });
}
test("verified designs in N-mm, kN-m and tf-m prepare physically identical DWG details in metres and millimetres", async () => {
  let reference;
  for (const context of contexts) {
    const { solution } = await example(context),
      source = createDesignDetailSource(solution, context),
      before = structuredClone(source),
      mm = adapter.convert(source, "mm"),
      m = adapter.convert(source, "m");
    assert.equal(mm.reinforcement.id, source.solution.reinforcement.id);
    assert.equal(m.reinforcement.id, source.solution.reinforcement.id);
    compareGeometry(mm, m, 0.001);
    if (reference) compareGeometry(reference, mm, 1);
    else reference = mm;
    assert.deepEqual(source, before);
    assert.equal("verification" in mm, false);
    assert.equal("demands" in mm, false);
    assert.equal(mm.designReference.sourceUnits.force, context.force);
  }
});
test("source and prepared geometry are independent snapshots; drawing output cannot be converted twice", async () => {
  const { solution } = await example(),
    source = createDesignDetailSource(solution, contexts[0]),
    geometry = adapter.convert(source, "mm");
  assert.notEqual(source.solution, solution);
  geometry.reinforcement.bars[0].x = 999;
  assert.notEqual(source.solution.reinforcement.bars[0].x, 999);
  assert.throws(() => adapter.convert(geometry, "m"), /previously converted/);
  assert.throws(
    () => createDesignDetailSource(solution, undefined),
    /Explicit/,
  );
  assert.throws(
    () =>
      createDesignDetailSource(
        { ...solution, validity: "INCOMPLETE" },
        contexts[0],
      ),
    /verified/,
  );
  assert.throws(() => adapter.convert(source, "N"), /length|unit/);
});
test("DWG units come from explicit INSUNITS metadata and never from geometry size", async () => {
  for (const [code, unit] of [
    [1, "in"],
    [2, "ft"],
    [4, "mm"],
    [5, "cm"],
    [6, "m"],
  ])
    assert.equal(drawingLengthUnit(code), unit);
  let reads = 0;
  assert.equal(
    await readDrawingLengthUnit(async () => {
      reads++;
      return 6;
    }),
    "m",
  );
  assert.equal(reads, 1);
  for (const value of [0, 3, 7, -1, 4.5, NaN])
    assert.throws(() => drawingLengthUnit(value), /INSUNITS/);
});
test("configuration/result JSON carries source units and preserves numerical design values exactly", async () => {
  const { configuration, result } = await example(),
    context = { ...contexts[0] },
    document = createDesignConfigurationDocument(context, configuration),
    parsed = parseDesignConfigurationDocument(
      JSON.parse(JSON.stringify(document)),
    );
  assert.deepEqual(parsed.configuration, configuration);
  assert.deepEqual(parsed.units, context);
  assert.throws(
    () => parseDesignConfigurationDocument(configuration),
    /explicit units/,
  );
  assert.throws(
    () => parseDesignConfigurationDocument({ ...document, units: undefined }),
    /Explicit/,
  );
  const artifact = createDesignResultDocument(context, configuration, {
    mode: "automatic",
    result,
    units: context,
  });
  assert.deepEqual(JSON.parse(JSON.stringify(artifact)).output.result, result);
  assert.equal("units" in artifact.output, false);
  context.length = "m";
  assert.equal(document.units.length, "mm");
  assert.equal(artifact.units.length, "mm");
});

test("tie station counts tolerate floating point roundoff but retain genuinely shorter spacing", async () => {
  const { positions } = await import("@rolandoauqui99/masonry-design");
  const metres = positions(2.15, 2.6 - 0.05, 0.05),
    millimetres = positions(2150, 2550, 50);
  assert.equal(metres.length, 9);
  assert.equal(millimetres.length, 9);
  metres.forEach((n, i) => near(n * 1000, millimetres[i]));
  assert.equal(positions(0, 8.000001, 1).length, 10);
  assert.equal(positions(0, 1e-16, 1).length, 2);
});
