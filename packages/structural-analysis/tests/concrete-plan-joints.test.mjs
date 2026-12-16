import test from "node:test";
import assert from "node:assert/strict";
import { ConcretePlanJointResolver } from "../dist/sources/ConcretePlanJointResolver.js";

const point = (x, y, z = 3) => ({ x, y, z });
const ring = [
  [0, 0],
  [0.9, 0],
  [0.9, 0.25],
  [0.3, 0.25],
  [0.3, 0.9],
  [0, 0.9],
].map(([x, y]) => ({ x, y }));
function fixture() {
  const centroid = point(0.342857142857, 0.333928571429);
  return [
    {
      role: "column",
      start: { ...centroid, z: 0 },
      end: centroid,
      sectionContour: ring,
    },
    {
      role: "beam",
      start: point(0.9, 0.125),
      end: point(4, 0.125),
      jointStart: { ...centroid },
      jointEnd: point(4.2, 0.125),
    },
    {
      role: "beam",
      start: point(0.15, 0.9),
      end: point(0.15, 4),
      jointStart: { ...centroid },
      jointEnd: point(0.15, 4.2),
    },
  ];
}
test("L-column reference is the CAD beam-axis intersection; physical centroids and beam faces stay unchanged", () => {
  const members = fixture();
  const original = structuredClone(members);
  new ConcretePlanJointResolver().resolve(members, 1e-6);
  const [column, horizontal, vertical] = members;
  assert.ok(Math.abs(column.jointEnd.x - 0.15) < 1e-10);
  assert.ok(Math.abs(column.jointEnd.y - 0.125) < 1e-10);
  assert.deepEqual(horizontal.jointStart, column.jointEnd);
  assert.deepEqual(vertical.jointStart, column.jointEnd);
  assert.deepEqual(column.jointStart, { ...column.jointEnd, z: 0 });
  for (let i = 0; i < members.length; i++) {
    assert.deepEqual(members[i].start, original[i].start);
    assert.deepEqual(members[i].end, original[i].end);
  }
  assert.ok(Math.abs(horizontal.jointStart.y - horizontal.jointEnd.y) < 1e-10);
  assert.ok(Math.abs(vertical.jointStart.x - vertical.jointEnd.x) < 1e-10);
});
test("nonconcurrent beam axes retain explicit eccentric connections instead of forcing a false intersection", () => {
  const members = fixture();
  const centroid = { ...members[0].end };
  members.push({
    role: "beam",
    start: point(0.9, 0.2),
    end: point(4, 0.2),
    jointStart: { ...centroid },
    jointEnd: point(4.2, 0.2),
  });
  new ConcretePlanJointResolver().resolve(members, 1e-6);
  assert.equal(members[0].jointEnd, undefined);
  assert.deepEqual(members[1].jointStart, centroid);
});
