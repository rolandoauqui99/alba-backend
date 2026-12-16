import test from "node:test";
import assert from "node:assert/strict";
import {
  peruReinforcementCatalog,
  peruBarDesignation,
  defaultDesignConfiguration,
  createMasonryDesignInUnits,
} from "../dist/index.js";
import { SteelCatalog } from "@rolandoauqui99/masonry-design";
test("commercial nominal diameters and published areas remain distinct from nearby metric bars", () => {
  const c = peruReinforcementCatalog({ force: "N", length: "mm" }),
    by = (id) => c.bars.find((b) => b.id === id);
  assert.equal(by('3/8"').diameter, 9.525);
  assert.equal(by('3/8"').area, 71);
  assert.equal(by('1/2"').diameter, 12.7);
  assert.equal(by('1/2"').area, 129);
  assert.equal(by("12 mm").diameter, 12);
  assert.equal(by("6 mm").diameter, 6);
  assert.equal(by('1/4"').diameter, 6.35);
  assert.equal(by('1/4"').available, false);
  assert.ok(!c.bars.some((b) => b.diameter === 10 || b.diameter === 16));
  assert.equal(peruBarDesignation('3/8"', 0.009525, "m"), '3/8"');
  assert.equal(peruBarDesignation('3/8"', 10, "mm"), undefined);
});
test("supplier availability and intended use filter candidates independently of numerical normative checks", () => {
  assert.throws(
    () =>
      peruReinforcementCatalog(
        { force: "N", length: "mm" },
        { available: ['1/4"'] },
      ),
    /Confirm/,
  );
  const c = peruReinforcementCatalog(
    { force: "kN", length: "m" },
    {
      available: ['1/4"', '3/8"'],
      confirmedQuarterInch: { diameterMm: 6.35, areaMm2: 31.67 },
    },
  );
  assert.equal(new SteelCatalog(c).available("longitudinal")[0].id, '3/8"');
  assert.ok(
    Math.abs(c.bars.find((b) => b.id === '1/4"').diameter - 0.00635) < 1e-12,
  );
});
test("the designer selects only enabled commercial sizes and verifies the selected real cage", async () => {
  const context = { force: "N", length: "mm" },
    c = defaultDesignConfiguration(context);
  c.catalog = peruReinforcementCatalog(context, {
    available: ["6 mm", "8 mm", '3/8"', '1/2"'],
  });
  const result = await createMasonryDesignInUnits(context).design(c);
  assert.ok(result.alternatives.length);
  for (const s of result.alternatives) {
    assert.equal(s.validity, "VERIFIED");
    for (const bar of s.reinforcement.bars)
      assert.ok(["8 mm", '3/8"', '1/2"'].includes(bar.catalogId));
    assert.ok(
      ["6 mm", "8 mm", '3/8"'].includes(s.reinforcement.stirrup.catalogId),
    );
  }
});
