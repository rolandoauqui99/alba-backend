import test from "node:test";
import assert from "node:assert/strict";
import { perimeterBars, faceBars } from "../dist/index.js";
const bar = { id: "12", diameter: 12, area: Math.PI * 36, longitudinal: true, transverse: false, available: true, preference: 0 };
const cover = 25, tie = 8, bend = 48;
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);
test("bars sit against their hoop: corner bars in the bend, the others on the straight leg", () => {
  const s = { width: 250, depth: 400 };
  const bars = perimeterBars(s, cover, tie, bar, 3, 4, 0, 0, bend);
  const innerX = s.width / 2 - cover - tie, innerY = s.depth / 2 - cover - tie, r = bend / 2;
  for (const b of bars) {
    const corner = Math.abs(Math.abs(b.x) - Math.abs(bars[0].x)) < 1e-9 && Math.abs(Math.abs(b.y) - Math.abs(bars[0].y)) < 1e-9;
    if (corner) near(Math.hypot(innerX - r - Math.abs(b.x), innerY - r - Math.abs(b.y)) + 6, r);
    else if (b.face === "top" || b.face === "bottom") near(innerY - Math.abs(b.y), 6);
    else near(innerX - Math.abs(b.x), 6);
  }
  assert.equal(bars.length, 2 * 3 + 2 * 2);
});
test("a beam row keeps its end bars in the bends and the rest against the leg", () => {
  const s = { width: 250, depth: 400 };
  const bars = faceBars(s, cover, tie, bar, bar, 3, 2, 0, 0, bend);
  const top = bars.filter((b) => b.face === "top");
  near(s.depth / 2 - cover - tie - top[1].y, 6);
  assert.ok(top[0].y < top[1].y, "the corner bar is lower, in the bend");
});
import { GeometryVerifier } from "../dist/index.js";
const hooked = (diameter, width, depth) => {
  const cover = 25, bend = 6 * diameter, tail = Math.max(6 * diameter, 75);
  const x = width / 2 - cover - diameter / 2, y = depth / 2 - cover - diameter / 2;
  const layout = { bars: [], stirrup: { diameter, bendInsideDiameter: bend, hookDegrees: 135, hookTail: tail, centerline: [{ x: -x, y: -y }, { x, y: -y }, { x, y }, { x: -x, y }], positions: [50, 100], zones: [] } };
  const input = { context: { cover }, demands: { element: { length: 2400 } } };
  return new GeometryVerifier().verify(input, { width, depth }, layout).find((check) => check.id === "geometry.hookTails").status;
};
test("a hoop whose hook tails would leave the core is not buildable", () => {
  assert.equal(hooked(12.7, 240, 150), "FAIL", "1/2 inch hoop in a 240 x 150 solera");
  assert.equal(hooked(6, 240, 150), "PASS");
  assert.equal(hooked(9.525, 240, 250), "PASS");
});
