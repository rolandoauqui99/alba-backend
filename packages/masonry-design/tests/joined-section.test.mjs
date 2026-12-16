import test from "node:test";
import assert from "node:assert/strict";
import { joinedBars, hoopCenterline, hoopLegs, sectionParts, sectionProperties, GeometryVerifier, SolutionRanker } from "../dist/index.js";

const bar = { id: "12", diameter: 12, area: Math.PI * 36, longitudinal: true, transverse: false, available: true, preference: 0 };
const cover = 40, tie = 6, bend = 24;
// An L: the own leg 250 wide and 440 along its wall, the other 350 along the other wall, 250 wide, at the top end.
const L = { width: 250, depth: 440, joined: [{ x: 50, y: 95, width: 350, depth: 250 }] };
const layoutOf = (s, bars) => {
  const [own, ...joined] = sectionParts(s).map((p) => hoopCenterline(p, cover, tie));
  return { bars, stirrup: { diameter: tie, area: Math.PI * 9, bendInsideDiameter: bend, hookDegrees: 135, hookTail: 75, centerline: own, joined, positions: [50, 100], zones: [] } };
};

test("an L counts its whole area and the union of the cores its two hoops confine", () => {
  const p = sectionProperties(L, cover);
  assert.equal(p.area, 250 * 440 + 350 * 250 - 250 * 250);
  assert.equal(p.coreArea, 170 * 360 + 270 * 170 - 170 * 170);
  assert.equal(p.coreWidth, 170);
  assert.equal(p.depth, 440);
});

test("an L takes a bar at every corner of both hoops and at the re-entrant corner, all held both ways", () => {
  const bars = joinedBars(L, cover, tie, bar, [{ widthBars: 2, depthBars: 2 }, { widthBars: 2, depthBars: 2 }], 0, 0, bend);
  assert.equal(bars.length, 8);
  const layout = layoutOf(L, bars);
  const failed = new GeometryVerifier().verify({ context: { cover }, demands: { element: { length: 2400 } } }, { id: "L", ...L }, layout).filter((c) => c.status !== "PASS").map((c) => c.id);
  assert.deepEqual(failed, []);
  assert.ok(hoopLegs(layout).held.every(Boolean));
  // The re-entrant corner: on the inner faces of both legs.
  assert.ok(bars.some((b) => Math.abs(b.x - (125 - cover - tie - 6)) < 1e-9 && Math.abs(b.y - (220 - 250 + cover + tie + 6)) < 1e-9));
});

test("bars asked on a face go only where it is an outer face", () => {
  const bars = joinedBars(L, cover, tie, bar, [{ widthBars: 2, depthBars: 3 }, { widthBars: 2, depthBars: 2 }], 0, 0, bend);
  // The own leg's two long faces take one more each, on the stretch below the other leg.
  const extra = bars.filter((b) => !b.part && (b.face === "left" || b.face === "right"));
  assert.equal(extra.length, 2);
  for (const b of extra) assert.ok(b.y < 95 - 125, `${b.face} bar at ${b.y} below the other leg`);
  const { legs, held } = hoopLegs(layoutOf(L, bars));
  assert.equal(held.filter((h) => !h).length, 2);
  assert.ok(legs.every((leg) => leg.length >= 2));
});

test("with the same vertical steel, the thinner hoop is preferred", () => {
  const ranker = new SolutionRanker(), catalog = { bars: [] }, preferences = { priorities: ["steel-area", "hoop-diameter"] };
  const solution = (id, diameter) => { const s = { id, section: { width: 240, depth: 250 }, reinforcement: { bars: [bar, bar, bar, bar], stirrup: { diameter } } }; return { ...s, score: ranker.score(s, preferences, catalog) }; };
  const ranked = [solution("b", 9.525), solution("a", 6.35), solution("c", 8)].sort((p, q) => ranker.compare(p, q));
  assert.deepEqual(ranked.map((s) => s.reinforcement.stirrup.diameter), [6.35, 8, 9.525]);
});
