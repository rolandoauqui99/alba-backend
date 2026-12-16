import test from "node:test";
import assert from "node:assert/strict";
import {
  APoint,
  CadArray,
  cadOut,
  AutoCadAutomationClient,
  AutoCadAutomationError,
} from "../dist/index.js";

function fixture(handler = () => null) {
  const requests = [];
  const client = new AutoCadAutomationClient({
    async send(request) {
      requests.push(request);
      return { ok: true, data: await handler(request) };
    },
  });
  return { client, requests };
}

test("APoint is immutable and performs vector operations without changing coordinates", () => {
  const point = new APoint(1, 2, 3);
  assert.deepEqual(point.add([2, 3]).toArray(), [3, 5, 3]);
  assert.deepEqual(point.cross([0, 1, 0]).toArray(), [-3, 0, 1]);
  assert.equal(point.dot([2, 0]), 2);
  assert.equal(point.distanceTo([1, 2, 7]), 4);
  assert.deepEqual(point.toArray(), [1, 2, 3]);
  assert.ok(Object.isFrozen(point));
  assert.throws(() => new APoint(NaN), /finite/);
  assert.throws(() => CadArray.short(32768), /Int16/);
  assert.throws(() => CadArray.int(1.5), /Int32/);
});

test("typed arguments preserve COM points, numeric arrays, output parameters and object identity", async () => {
  const { client, requests } = fixture(() => ({
    $cad: "object",
    id: "line-1",
  }));
  const line = await client.model.addLine([0, 0], [3, 4]);
  assert.equal(await client.fromHandle("ABC"), line);
  assert.deepEqual(requests[0].args, [
    { $cad: "point", values: [0, 0, 0] },
    { $cad: "point", values: [3, 4, 0] },
  ]);
  await line.call("Example", CadArray.double(1, 2), cadOut, line);
  assert.deepEqual(requests.at(-1).args, [
    { $cad: "array", elementType: "double", values: [1, 2] },
    { $cad: "out" },
    { $cad: "object", id: "line-1" },
  ]);
});

test("bounding boxes decode by-reference outputs", async () => {
  const { client } = fixture(() => ({
    value: null,
    args: [
      [1, 2, 0],
      [4, 6, 3],
    ],
  }));
  const box = await client.object("line").boundingBox();
  assert.deepEqual(box.min.toArray(), [1, 2, 0]);
  assert.deepEqual(box.max.toArray(), [4, 6, 3]);
});

test("iteration pages through the server, preserves filters and stops at a limit", async () => {
  const { client, requests } = fixture((r) => ({
    objects: [{ $cad: "object", id: `entity-${r.offset}` }],
    next: r.offset + 1,
  }));
  const entities = [];
  for await (const entity of client.iterObjects({
    types: ["Line", "Text"],
    pageSize: 2,
    limit: 3,
  }))
    entities.push(entity);
  assert.equal(entities.length, 3);
  assert.deepEqual(
    requests.map((r) => r.offset),
    [0, 1, 2],
  );
  assert.deepEqual(requests[0].types, ["Line", "Text"]);
  assert.equal(requests.at(-1).pageSize, 1);
});

test("iteration rejects invalid cursors and supports async predicates", async () => {
  const bad = fixture(() => ({ objects: [], next: 0 })).client;
  await assert.rejects(async () => {
    for await (const ignored of bad.iterObjects()) void ignored;
  }, /cursor/);
  const { client } = fixture(() => ({
    objects: [
      { $cad: "object", id: "a" },
      { $cad: "object", id: "b" },
    ],
    next: null,
  }));
  assert.equal(
    (await client.findOne({}, async (entity) => entity.id === "b")).id,
    "b",
  );
});

test("rejects cross-connection objects, cycles and released references before sending", async () => {
  const { client, requests } = fixture();
  assert.throws(
    () => client.model.call("Use", fixture().client.doc),
    /another/,
  );
  const cycle = [];
  cycle.push(cycle);
  assert.throws(() => client.model.call("Use", cycle), /Cyclic/);
  const entity = client.object("entity");
  await entity.release();
  assert.throws(() => entity.get("Area"), /released/);
  assert.equal(requests.length, 1);
});

test("remote failures retain operation, member and HRESULT", async () => {
  const client = new AutoCadAutomationClient({
    async send() {
      return { ok: false, error: "Invalid radius", hresult: -42 };
    },
  });
  await assert.rejects(
    client.model.call("AddCircle", new APoint(), -1),
    (error) => {
      assert.ok(error instanceof AutoCadAutomationError);
      assert.equal(error.member, "AddCircle");
      assert.equal(error.hresult, -42);
      return true;
    },
  );
});

test("planar polylines use lightweight XY arrays and retain elevation", async () => {
  const { client, requests } = fixture(() => ({ $cad: "object", id: "poly" }));
  await client.model.addPolyline(
    [
      [0, 0, 2],
      [2, 0, 2],
      [2, 3, 2],
    ],
    true,
  );
  assert.equal(requests[0].member, "AddLightWeightPolyline");
  assert.deepEqual(requests[0].args[0].values, [0, 0, 2, 0, 2, 3]);
  assert.deepEqual(requests[1].entries, [
    { member: "Closed", value: true },
    { member: "Elevation", value: 2 },
  ]);
  assert.throws(
    () =>
      client.model.addPolyline([
        [0, 0],
        [1, 1, 1],
      ]),
    /addPolyline3D/,
  );
});

test("bulk calls encode arguments and decode returned remote objects", async () => {
  const { client, requests } = fixture(() => [
    { $cad: "object", id: "a" },
    { $cad: "object", id: "b" },
  ]);
  const objects = await client.model.callMany("AddCircle", [
    [new APoint(), 1],
    [new APoint(2, 0), 2],
  ]);
  assert.equal(objects[1], client.object("b"));
  assert.equal(requests.length, 1);
  assert.equal(requests[0].type, "callMany");
});
