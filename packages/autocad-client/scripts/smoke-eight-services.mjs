import assert from "node:assert/strict";
import { AutoCad, APoint } from "../dist/index.js";
if (!process.argv.includes("--run")) {
  console.log("Use --run: creates a separate unsaved CAD document.");
  process.exit(0);
}
const cad = new AutoCad({ requestTimeoutMs: 30000 });
const checks = [];
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);
try {
  await cad.connect();
  await cad.documents.newDrawing();
  const active = (await cad.documents.list()).find((d) => d.active);
  assert.ok(active);
  const s = cad.forDocument(active.id);
  const one = async (entity) => {
    const result = await s.entities.create(entity);
    assert.ok(result.handles[0]);
    return result.handles[0];
  };
  const snapshot = async (handle) => (await s.entities.read([handle]))[0];
  await s.layers.create({ name: "API_RECT", color: 3 });
  await s.layers.create({ name: "API_CURVED", color: 4 });
  const rectangle = await one({
    kind: "polyline",
    closed: true,
    layer: { name: "API_RECT" },
    vertices: [
      { point: [20, 0] },
      { point: [24, 0] },
      { point: [24, 3] },
      { point: [20, 3] },
    ],
  });
  near((await snapshot(rectangle)).geometry.area, 12);
  let selection = await s.selection.select({
    types: ["LWPOLYLINE"],
    layers: [{ name: "API_RECT" }],
  });
  assert.equal(selection.entities.length, 1);
  assert.equal(selection.entities[0].documentId, active.id);
  selection = await s.selection.select({
    mode: "window",
    points: [
      [19, -1],
      [25, 4],
    ],
    layers: [{ name: "API_RECT" }],
  });
  assert.equal(selection.entities.length, 1);
  selection = await s.selection.select({
    mode: "crossing-polygon",
    points: [
      [19, -1],
      [25, -1],
      [25, 4],
      [19, 4],
    ],
    layers: [{ name: "API_RECT" }],
  });
  assert.equal(selection.entities.length, 1);
  checks.push("selection: DXF, layers, window and polygon");

  const curved = await one({
    kind: "polyline",
    closed: true,
    layer: { name: "API_CURVED" },
    vertices: [{ point: [0, 0], bulge: 1 }, { point: [2, 0] }],
  });
  const curve = await snapshot(curved);
  assert.equal(curve.geometry.vertices[0].bulge, 1);
  near(Math.abs(curve.geometry.area), Math.PI / 2);
  await assert.rejects(
    s.geometry.getGeometryByLayer("API_CURVED"),
    /curved segments/,
  );
  const circle = await s.model.addCircle([7, 0], 1);
  const circleHandle = await circle.get("Handle");
  const arc = await s.model.call("AddArc", new APoint(7, 3), 1, 0, Math.PI / 2);
  assert.equal((await snapshot(await arc.get("Handle"))).geometry.kind, "arc");
  const ellipse = await s.model.call(
    "AddEllipse",
    new APoint(7, 6),
    new APoint(2, 0),
    0.5,
  );
  assert.equal(
    (await snapshot(await ellipse.get("Handle"))).geometry.kind,
    "ellipse",
  );
  const spline = await one({
    kind: "spline",
    fitPoints: [
      [0, 5],
      [2, 6],
      [4, 5],
    ],
    startTangent: [1, 1],
    endTangent: [1, -1],
  });
  assert.ok(Object.keys((await snapshot(spline)).geometry.nurbs).length > 0);
  const wcs = await s.curves.transform(
    [[0, 0, 2]],
    { type: "ocs", normal: [0, 1, 0] },
    { type: "wcs" },
  );
  near(wcs[0].y, 2);
  near(wcs[0].x, 0);
  near(wcs[0].z, 0);
  const roundtrip = await s.curves.transform(
    wcs,
    { type: "wcs" },
    { type: "ocs", normal: [0, 1, 0] },
  );
  near(roundtrip[0].z, 2);
  checks.push("exact bulges, arcs, circles, ellipses, NURBS and OCS/WCS");

  const line = await s.model.addLine([0, 10], [4, 10]);
  const lineHandle = await line.get("Handle");
  const before = await line.get("StartPoint");
  await assert.rejects(
    s.transactions.execute([
      { kind: "move", handle: lineHandle, from: [0, 0], to: [1, 0] },
      { kind: "set", handle: lineHandle, properties: { radius: 2 } },
    ]),
  );
  assert.deepEqual(await line.get("StartPoint"), before);
  const copied = await s.transactions.execute([
    { kind: "copy", handle: lineHandle },
    { kind: "set", handle: lineHandle, properties: { colorIndex: 2 } },
  ]);
  assert.equal(copied.handles.length, 1);
  assert.equal(await line.get("Color"), 2);
  await s.transactions.execute([{ kind: "erase", handle: copied.handles[0] }]);
  await assert.rejects(s.entities.read(copied.handles));
  checks.push("atomic create/edit/delete, undo grouping and rollback");

  await s.metadata.tags.set(rectangle, "META_WALL");
  await s.metadata.setXData(rectangle, "API_TEST", [
    { code: 1000, value: "texto" },
    { code: 1070, value: 12 },
    { code: 1040, value: 3.5 },
    { code: 1010, value: [1, 2, 3] },
  ]);
  const xdata = await s.metadata.getXData(rectangle, "API_TEST");
  assert.equal(xdata[1].value, 12);
  assert.equal(xdata[3].value.z, 3);
  assert.equal(
    (await s.metadata.tags.getMany([rectangle]))[rectangle],
    "META_WALL",
  );
  const data = {
    name: "M1",
    value: 123,
    text: "abc".repeat(83) + "😀".repeat(300),
    nested: { enabled: true },
  };
  await s.metadata.setRecord(rectangle, "API_JSON", data);
  assert.deepEqual(await s.metadata.getRecord(rectangle, "API_JSON"), data);
  assert.ok((await s.metadata.recordKeys(rectangle)).includes("API_JSON"));
  assert.equal(await s.metadata.deleteRecord(rectangle, "API_JSON"), true);
  assert.equal(await s.metadata.getRecord(rectangle, "API_JSON"), null);
  checks.push("XData isolation and JSON extension records with Unicode");

  const blocks = await s.doc.get("Blocks");
  const child = await blocks.call("Add", new APoint(), "API_CHILD");
  await child.call("AddLine", new APoint(), new APoint(2, 0));
  await child.call(
    "AddAttribute",
    0.2,
    0,
    "Nombre",
    new APoint(0, 0.5),
    "NOMBRE",
    "INICIAL",
  );
  const inserted = await s.model.insertBlock("API_CHILD", [10, 10]);
  const childHandle = await inserted.get("Handle");
  const info = await s.blocks.inspect(childHandle);
  assert.ok(info.attributes.some((a) => a.tag === "NOMBRE"));
  await s.blocks.setAttributes(childHandle, { NOMBRE: "ACTUALIZADO" });
  assert.equal(
    (await s.blocks.inspect(childHandle)).attributes.find(
      (a) => a.tag === "NOMBRE",
    ).text,
    "ACTUALIZADO",
  );
  await assert.rejects(
    s.blocks.setDynamicProperties(childHandle, { Distancia: 4 }),
    /dynamic block/,
  );
  const parent = await blocks.call("Add", new APoint(), "API_PARENT");
  await parent.call("InsertBlock", new APoint(1, 0), "API_CHILD", 1, 1, 1, 0);
  const nested = await s.model.insertBlock(
    "API_PARENT",
    [10, 15],
    2,
    Math.PI / 2,
  );
  const contents = await s.blocks.contents(await nested.get("Handle"));
  const nestedLine = contents.find((e) => e.geometry.kind === "line");
  assert.equal(nestedLine.instancePath.length, 2);
  near(nestedLine.geometry.start.x, 10);
  near(nestedLine.geometry.start.y, 17);
  near(nestedLine.geometry.end.y, 21);
  checks.push(
    "block attributes, read-only validation and nested WCS transforms",
  );

  const cursor = await s.events.subscribe([
    "object-added",
    "object-modified",
    "transaction-committed",
    "transaction-aborted",
  ]);
  const eventCircle = await one({
    kind: "sphere",
    center: [30, 0, 1],
    radius: 1,
  });
  await s.transactions.execute([
    { kind: "set", handle: eventCircle, properties: { colorIndex: 1 } },
  ]);
  const page = await s.events.poll(cursor.cursor);
  assert.equal(page.lost, 0);
  assert.ok(
    page.events.some(
      (e) => e.kind === "object-added" && e.handle === eventCircle,
    ),
  );
  assert.ok(page.events.some((e) => e.kind === "transaction-committed"));
  await s.events.unsubscribe();
  checks.push("native object events, ordered cursors and commit notifications");

  const inner = await one({
    kind: "polyline",
    closed: true,
    vertices: [
      { point: [21, 1] },
      { point: [22, 1] },
      { point: [22, 2] },
      { point: [21, 2] },
    ],
  });
  const region = await one({ kind: "region", curves: [rectangle] });
  const hole = await one({ kind: "region", curves: [inner] });
  await s.solids.boolean(region, hole, "subtract");
  near((await snapshot(region)).geometry.area, 11);
  const extrusion = await one({
    kind: "extrusion",
    region,
    direction: [0, 0, 2],
  });
  near((await snapshot(extrusion)).geometry.volume, 22);
  const box = await one({
    kind: "box",
    origin: [30, 5, 0],
    length: 2,
    width: 3,
    height: 4,
  });
  near((await snapshot(box)).geometry.volume, 24);
  const small = await one({
    kind: "box",
    origin: [30, 5, 0],
    length: 1,
    width: 1,
    height: 1,
  });
  await s.solids.boolean(box, small, "subtract");
  near((await snapshot(box)).geometry.volume, 23);
  near((await snapshot(small)).geometry.volume, 1);
  const cylinder = await one({
    kind: "cylinder",
    center: [35, 5, 0],
    radius: 1,
    height: 2,
  });
  near((await snapshot(cylinder)).geometry.volume, 2 * Math.PI);
  await one({ kind: "surface", curve: rectangle });
  const hatch = await one({
    kind: "hatch",
    loops: [
      { kind: "outer", handles: [rectangle] },
      { kind: "hole", handles: [inner] },
    ],
  });
  near(await (await s.fromHandle(hatch)).get("Area"), 11);
  await one({
    kind: "aligned-dimension",
    first: [20, 0],
    second: [24, 0],
    dimensionLine: [22, -1],
  });
  await one({
    kind: "radial-dimension",
    center: [7, 0],
    chord: [8, 0],
    leaderLength: 1,
  });
  await one({
    kind: "diametric-dimension",
    first: [6, 0],
    second: [8, 0],
    leaderLength: 1,
  });
  const crossing = await s.model.addLine([2, 9], [2, 11]);
  const intersections = await s.curves.intersections(
    lineHandle,
    await crossing.get("Handle"),
  );
  assert.equal(intersections.length, 1);
  near(intersections[0].x, 2);
  const split = await s.curves.split(lineHandle, [[2, 10]]);
  assert.equal(split.handles.length, 2);
  const trimmed = await s.curves.trim(circleHandle, 0, Math.PI);
  assert.equal(trimmed.handles.length, 1);
  const offset = await s.curves.offset(circleHandle, 0.5);
  assert.equal(offset.handles.length, 1);
  near((await s.curves.closestPoint(lineHandle, [2, 12])).y, 10);
  checks.push(
    "regions, Boolean solids, extrusion, surfaces, hatch holes, dimensions and curve editing",
  );

  const aCount = await s.model.get("Count");
  await cad.documents.newDrawing();
  const bInfo = (await cad.documents.list()).find((d) => d.active);
  assert.notEqual(bInfo.id, active.id);
  const b = cad.forDocument(bInfo.id);
  const bCount = await b.model.get("Count");
  await s.drawing.line({ x: 40, y: 0 }, { x: 41, y: 0 });
  assert.equal(await s.model.get("Count"), aCount + 1);
  assert.equal(await b.model.get("Count"), bCount);
  await b.documents.closeDrawing(false);
  await assert.rejects(b.layers.getAll(), /session expired/);
  assert.ok((await s.layers.getAll()).length > 0);
  checks.push(
    "document binding survives activation changes and rejects closed drawings",
  );
  await cad.app.call("ZoomExtents");
  console.log(
    JSON.stringify(
      {
        passed: checks.length,
        checks,
        document: active.name,
        dynamicBlocks:
          "Validated separately by smoke-dynamic-block.mjs using Autodesk Window - Metric",
      },
      null,
      2,
    ),
  );
} catch (error) {
  console.error("Passed before failure:", checks);
  console.error(error);
  process.exitCode = 1;
} finally {
  await cad.close();
}
