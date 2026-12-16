import test from "node:test";
import assert from "node:assert/strict";
import {
  SectionProposer,
  summarize,
  check,
  minimumClearSpacing,
  effectiveDepth,
} from "../dist/index.js";
const ref = { code: "Project", edition: "1", clause: "test" };
test("Mandatory missing checks are not approvals; optional missing checks do not block", () => {
  assert.equal(
    summarize([check("a", "a", null, null, "NOT_EVALUATED", ref)]).status,
    "INCOMPLETE",
  );
  assert.equal(
    summarize([check("a", "a", null, null, "NOT_APPLICABLE", ref)]).status,
    "VERIFIED",
  );
  assert.equal(
    summarize([
      check("a", "a", null, null, "UNSUPPORTED", ref, "", null, false),
    ]).status,
    "VERIFIED",
  );
});
test("Actual bar coordinates determine depth and geometric clearance", () => {
  const bars = [
    { face: "bottom", x: -50, y: -90, diameter: 20, area: 100 },
    { face: "bottom", x: 50, y: -80, diameter: 20, area: 100 },
  ];
  assert.equal(
    effectiveDepth({ width: 200, depth: 300 }, bars, "bottom"),
    235,
  );
  assert.equal(minimumClearSpacing(bars), Math.hypot(100, 10) - 20);
});
test("Explicit section search never invents intermediate dimensions", () => {
  assert.deepEqual(
    [
      ...new SectionProposer().propose(
        {
          mode: "grid",
          width: { min: 150, max: 210, step: 50 },
          depth: { min: 200, max: 200, step: 25 },
        },
        10,
      ),
    ].map((s) => s.width),
    [150, 200],
  );
});
