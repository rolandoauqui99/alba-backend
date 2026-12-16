import test from "node:test";
import assert from "node:assert/strict";
import { units } from "@app-alba/engineering-units";
import { RectangularBeam, rectangularBeamParameters } from "@app-alba/peru-rne";
import { Confinement } from "@app-alba/peru-rne/numeric/Confinement";
import { StaticSeismic } from "@app-alba/peru-rne/numeric/StaticSeismic";
import {
  createMasonryDesignInUnits,
  defaultDesignConfiguration,
  rneDesignParameters,
} from "../dist/index.js";
const contexts = [
  { force: "N", length: "mm" },
  { force: "kN", length: "m" },
  { force: "tf", length: "m" },
];
const near = (a, b) =>
  assert.ok(
    Math.abs(a - b) <=
      1e-9 * Math.max(Math.abs(a), Math.abs(b), Number.MIN_VALUE),
    `${a} != ${b}`,
  );
const scales = (c) => {
  const L = units.convert(1, "mm", c.length),
    F = units.convert(1, "N", c.force);
  return { L, F, S: F / L ** 2 };
};
function beamResult(c) {
  const { L, F, S } = scales(c),
    b = new RectangularBeam(rectangularBeamParameters(c));
  return {
    moment:
      b.flexureCapacity(21 * S, 420 * S, 250 * L, 450 * L, 1000 * L ** 2) /
      (F * L),
    steel:
      b.requiredFlexureSteel(150e6 * F * L, 21 * S, 420 * S, 250 * L, 450 * L) /
      L ** 2,
    shear: b.concreteShear(21 * S, 250 * L, 450 * L) / F,
    development:
      b.straightDevelopment({
        fy: 420 * S,
        fc: 21 * S,
        diameter: 16 * L,
        cb: 40 * L,
        topCast: false,
        epoxyCoated: false,
      }) / L,
    beta: b.beta1(35 * S),
  };
}
test("E.060 dimensional coefficients preserve bending, shear, development and beta1 across N-mm, kN-m and tf-m", () => {
  const ref = beamResult(contexts[0]);
  for (const c of contexts)
    for (const [k, n] of Object.entries(beamResult(c))) near(n, ref[k]);
});
function columnResult(c) {
  const { L, F, S } = scales(c),
    b = new Confinement(rneDesignParameters(c).confinement),
    r = b.columnRequirements({
      shear: 30000 * F,
      tension: 40000 * F,
      compression: 180000 * F,
      fc: 21 * S,
      fy: 420 * S,
      friction: 1,
      area: 150 * L * 250 * L,
      coreArea: (150 - 50) * L * (250 - 50) * L,
      wallThickness: 150 * L,
      transverseWall: false,
      cracked: true,
    });
  return {
    steel: r.requiredSteel / L ** 2,
    concrete: r.minimumConcreteArea / L ** 2,
    core: r.coreArea / L ** 2,
  };
}
test("E.070 confinement requirements are physically identical in three coherent systems", () => {
  const ref = columnResult(contexts[0]);
  for (const c of contexts)
    for (const [k, n] of Object.entries(columnResult(c))) near(n, ref[k]);
});
test("E.030 Rayleigh retains weight rather than mass and uses explicitly supplied gravity", () => {
  let expected;
  for (const c of contexts) {
    const l = units.convert(1, "m", c.length),
      f = units.convert(1, "kN", c.force),
      s = new StaticSeismic({
        gravity: 9.80665 * l,
        periodBreak: 0.5,
        periodSlope: 0.5,
        periodIntercept: 0.75,
        periodMaximumExponent: 2,
        approximatePeriodCoefficients: {
          concreteOrSteelFrame: 35 * l,
          bracedFrame: 45 * l,
          masonryDualOrWalls: 60 * l,
        },
      }),
      levels = [
        { weight: 100 * f, lateralForce: 10 * f, displacement: 0.01 * l },
        { weight: 100 * f, lateralForce: 20 * f, displacement: 0.02 * l },
      ],
      result = s.rayleighPeriod(levels, true);
    if (expected === undefined) expected = result;
    near(result, expected);
    near(s.approximatePeriod(6 * l, "masonryDualOrWalls"), 0.1);
    near(
      s.baseShear({
        zoneFactor: 0.45,
        useFactor: 1,
        soilFactor: 1,
        amplificationFactor: 2.5,
        reductionFactor: 6,
        weight: 200 * f,
      }).baseShear / f,
      37.5,
    );
  }
});
test("automatic design preserves explored candidates, selected bars and physical sections across coherent systems", async () => {
  let reference;
  for (const c of contexts) {
    const input = defaultDesignConfiguration(c),
      before = structuredClone(input),
      result = await createMasonryDesignInUnits(c).design(input),
      { L } = scales(c);
    assert.deepEqual(input, before);
    assert.equal(result.status, "COMPLETED");
    const canonical = {
      explored: result.explored,
      alternatives: result.alternatives.map((s) => ({
        width: s.section.width / L,
        depth: s.section.depth / L,
        bars: s.reinforcement.bars.map((b) => b.catalogId),
      })),
    };
    if (!reference) reference = canonical;
    assert.equal(canonical.explored, reference.explored);
    assert.equal(canonical.alternatives.length, reference.alternatives.length);
    canonical.alternatives.forEach((s, i) => {
      near(s.width, reference.alternatives[i].width);
      near(s.depth, reference.alternatives[i].depth);
      assert.deepEqual(s.bars, reference.alternatives[i].bars);
    });
  }
});


test('integration rejects omitted unit contexts instead of selecting a default',()=>{
 assert.throws(()=>createMasonryDesignInUnits(),/Explicit force and length/);
 assert.throws(()=>defaultDesignConfiguration(),/Explicit force and length/);
});
