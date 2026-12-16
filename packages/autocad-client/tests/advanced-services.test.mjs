import test from "node:test";
import assert from "node:assert/strict";
import { CadSession, Layer, APoint } from "../dist/index.js";
function fixture(answer = () => null) {
  const messages = [];
  const session = new CadSession(
    {
      async send(message) {
        messages.push(message);
        return { ok: true, data: await answer(message) };
      },
    },
    "drawing-A",
  );
  return { session, messages };
}

test("every service carries the same explicit document scope and serializes points/layers", async () => {
  const { session, messages } = fixture();
  await session.selection.select({
    mode: "window",
    points: [
      [0, 0],
      [4, 3],
    ],
    layers: [new Layer("MUROS")],
    types: ["LINE"],
    dxf: [{ code: 62, value: 3 }],
  });
  assert.equal(messages[0].documentId, "drawing-A");
  assert.deepEqual(messages[0].command.points, [
    { x: 0, y: 0, z: 0 },
    { x: 4, y: 3, z: 0 },
  ]);
  assert.deepEqual(messages[0].command.layers, ["MUROS"]);
  await session.curves.transform(
    [[1, 2]],
    { type: "ocs", normal: [0, 0, 1] },
    { type: "wcs" },
  );
  assert.deepEqual(messages[1].command.from.normal, { x: 0, y: 0, z: 1 });
  await session
    .forDocument("drawing-B")
    .metadata.setRecord("AB", "DATA", { value: 3 });
  assert.equal(messages[2].documentId, "drawing-B");
  assert.equal(session.documentId, "drawing-A");
});

test("transaction requests combine creation, edits and deletions in one native message", async () => {
  const { session, messages } = fixture(() => ({ handles: ["NEW"] }));
  const result = await session.transactions.execute([
    {
      kind: "draw",
      command: {
        type: "line",
        p1: { x: 0, y: 0 },
        p2: { x: 2, y: 0 },
        layer: new Layer("L"),
      },
    },
    {
      kind: "set",
      handle: "A",
      properties: { layer: new Layer("L"), position: [2, 3] },
    },
    { kind: "move", handle: "B", from: [0, 0], to: new APoint(4, 5) },
    { kind: "erase", handle: "C" },
  ]);
  assert.deepEqual(result.handles, ["NEW"]);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].service, "edit");
  assert.equal(messages[0].command.undoGroup, true);
  assert.equal(messages[0].command.actions[0].command.layer, "L");
  assert.equal(messages[0].command.actions[1].properties.layer, "L");
  assert.deepEqual(messages[0].command.actions[2].to, { x: 4, y: 5, z: 0 });
});

test("curves, blocks and metadata forward explicit operations without reducing exact geometry", async () => {
  const snapshot = [
    { handle: "A", geometry: { kind: "polyline", vertices: [{ bulge: 0.5 }] } },
  ];
  const { session, messages } = fixture((m) =>
    m.service === "curves" ? snapshot : null,
  );
  assert.deepEqual(await session.curves.read(["A"]), snapshot);
  await session.blocks.contents("B", { recursive: true, maxDepth: 4 });
  await session.blocks.setAttributes("B", { NOMBRE: "M1" });
  await session.blocks.setDynamicProperties("B", { Distancia: 4 });
  await session.metadata.setXData("A", "TEST", [
    { code: 1070, value: 3 },
    { code: 1010, value: [1, 2] },
  ]);
  assert.deepEqual(messages.at(-1).command.values[1].value, {
    x: 1,
    y: 2,
    z: 0,
  });
  assert.deepEqual(
    messages.map((m) => m.service),
    ["curves", "blocks", "blocks", "blocks", "metadata"],
  );
});

test("advanced entities expose holes, curved vertices, solids and dimensions with native layer names", async () => {
  const { session, messages } = fixture();
  await session.advanced.create({
    kind: "polyline",
    vertices: [{ point: [0, 0], bulge: 1 }, { point: [2, 0] }],
    layer: { name: "CURVAS" },
    normal: [0, 1, 0],
  });
  await session.advanced.create({
    kind: "hatch",
    loops: [
      { kind: "outer", handles: ["A"] },
      { kind: "hole", handles: ["B"] },
    ],
  });
  await session.advanced.create({
    kind: "box",
    origin: [0, 0],
    length: 2,
    width: 3,
    height: 4,
  });
  await session.advanced.create({
    kind: "aligned-dimension",
    first: [0, 0],
    second: [4, 0],
    dimensionLine: [2, -1],
  });
  assert.equal(messages[0].command.entity.vertices[0].bulge, 1);
  assert.equal(messages[0].command.entity.layer, "CURVAS");
  assert.equal(messages[1].command.entity.loops[1].kind, "hole");
  assert.deepEqual(messages[2].command.entity.origin, { x: 0, y: 0, z: 0 });
});

test("invalid geometry, limits and non-JSON metadata fail before transport", () => {
  const { session, messages } = fixture();
  for (const action of [
    () => session.selection.select({ mode: "window", points: [[0, 0]] }),
    () => session.curves.trim("A", 3, 2),
    () => session.curves.read([]),
    () => session.transactions.execute([]),
    () =>
      session.transactions.execute([
        { kind: "scale", handle: "A", base: [0, 0], factor: 0 },
      ]),
    () => session.blocks.contents("A", { maxDepth: 0 }),
    () => session.events.poll(-1),
    () => session.metadata.setRecord("A", "K", { bad: Infinity }),
    () =>
      session.advanced.create({ kind: "sphere", center: [0, 0], radius: -1 }),
    () => session.advanced.boolean("A", "A", "union"),
  ])
    assert.throws(action);
  assert.equal(messages.length, 0);
});

test("event watch detects overflow and unsubscribes without silently losing notifications", async () => {
  const { session, messages } = fixture((m) =>
    m.command.type === "subscribe"
      ? { cursor: 3 }
      : m.command.type === "poll"
        ? { events: [], cursor: 10, lost: 2 }
        : null,
  );
  const controller = new AbortController();
  await assert.rejects(async () => {
    for await (const event of session.events.watch({
      signal: controller.signal,
    }))
      void event;
  }, /events were lost/);
  assert.deepEqual(
    messages.map((m) => m.command.type),
    ["subscribe", "poll", "unsubscribe"],
  );
});

test("event subscriptions cannot replace a different document scope on the same connection", async () => {
  const { session, messages } = fixture(() => ({ cursor: 0 }));
  const other = session.forDocument("drawing-B");
  await session.events.subscribe();
  await assert.rejects(other.events.subscribe(), /One event subscription/);
  await assert.rejects(other.events.unsubscribe(), /another document scope/);
  assert.equal(messages.length, 1);
  await session.events.unsubscribe();
  await other.events.subscribe();
  await other.events.unsubscribe();
});
