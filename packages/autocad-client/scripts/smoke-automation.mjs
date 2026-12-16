import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { AutoCad, AutoCadAutomationClient } from "../dist/index.js";

// Explicit opt-in: creates a new, unsaved drawing in a running AutoCAD instance.
if (!process.argv.includes("--run")) {
  console.log("Use --run to test the updated bridge in a separate drawing.");
  process.exit(0);
}
function directHostClient() {
  const dll = fileURLToPath(
    new URL(
      "../../../bridges/tests/AutoCAD.Automation/bin/Debug/net10.0/AutoCAD.Automation.dll",
      import.meta.url,
    ),
  );
  const host = spawn("dotnet", [dll, "--live-host"], {
    stdio: ["pipe", "pipe", "inherit"],
  });
  const pending = new Map();
  createInterface({ input: host.stdout }).on("line", (line) => {
    const response = JSON.parse(line);
    const entry = pending.get(response.id);
    if (entry) {
      clearTimeout(entry.timer);
      pending.delete(response.id);
      entry.resolve(response);
    }
  });
  host.on("exit", (code) => {
    for (const entry of pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(new Error(`Integration host exited (${code}).`));
    }
    pending.clear();
  });
  const client = new AutoCadAutomationClient({
    send(request) {
      const id = randomUUID();
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error("Direct integration host timeout."));
        }, 15000);
        pending.set(id, { resolve, reject, timer });
        host.stdin.write(JSON.stringify({ ...request, id }) + "\n");
      });
    },
  });
  client.connect = () => client.capabilities();
  client.close = async () => {
    try {
      await client.request("dispose", "application");
    } finally {
      host.stdin.end();
    }
  };
  return client;
}
const cad = process.argv.includes("--direct-host")
  ? directHostClient()
  : new AutoCad({ requestTimeoutMs: 15000 });
const checks = [];
try {
  const info = await cad.connect();
  assert.equal(info.protocol, 2);
  checks.push("automation protocol");
  const documents = await cad.app.get("Documents");
  const document = await documents.call("Add");
  // External ActiveX creation returns before Civil 3D finishes initializing its
  // document UI. This delay is only for the optional direct integration harness.
  if (process.argv.includes("--direct-host")) await new Promise(resolve => setTimeout(resolve, 1500));
  console.log("Temporary drawing:", await document.get("Name"));
  const layers = await document.get("Layers");
  const layer = await layers.call("Add", "AUTOMATION_SMOKE");
  await layer.set({ Color: 3 });
  checks.push("document and layer creation");

  const line = await cad.model.addLine([0, 0], [3, 4]);
  assert.equal(await line.get("Length"), 5);
  await line.setLayer({ name: "AUTOMATION_SMOKE" });
  assert.equal(await line.get("Layer"), "AUTOMATION_SMOKE");
  await line.setColor({ r: 40, g: 160, b: 220 });
  const rgb = await line.get("TrueColor");
  assert.deepEqual(await rgb.snapshot("Red", "Green", "Blue"), {
    Red: 40,
    Green: 160,
    Blue: 220,
  });
  checks.push("line, properties, layer and RGB");

  const handle = await line.get("Handle");
  assert.equal(await cad.fromHandle(handle), line);
  const bounds = await line.boundingBox();
  assert.deepEqual(bounds.min.toArray(), [0, 0, 0]);
  assert.deepEqual(bounds.max.toArray(), [3, 4, 0]);
  checks.push("handle identity and COM output parameters");

  const copy = await line.copy();
  await copy.move([0, 0], [10, 0]);
  await copy.rotate([10, 0], Math.PI / 2);
  await copy.scale([10, 0], 2);
  assert.ok(Math.abs((await copy.get("Length")) - 10) < 1e-8);
  checks.push("copy, move, rotate and scale");

  const polyline = await cad.model.addPolyline(
    [
      [0, 0, 2],
      [4, 0, 2],
      [4, 3, 2],
      [0, 3, 2],
    ],
    true,
  );
  assert.equal(await polyline.get("Area"), 12);
  assert.equal(await polyline.get("Elevation"), 2);
  checks.push("lightweight polyline, area and elevation");
  const poly3D = await cad.model.addPolyline3D([
    [0, 0, 0],
    [1, 0, 1],
    [1, 1, 2],
  ]);
  assert.equal(await poly3D.get("ObjectName"), "AcDb3dPolyline");
  const circle = await cad.model.addCircle([8, 4], 1);
  assert.ok(Math.abs((await circle.get("Area")) - Math.PI) < 1e-8);
  const offsets = await circle.offset(0.5);
  assert.equal(offsets.length, 1);
  const mirror = await line.mirror([0, 0], [0, 1]);
  checks.push("3D polyline, circle, offset and mirror");

  const text = await cad.model.addText("AUTOMATION OK", [0, 6], 0.3);
  await text.set({ TextString: "AUTOMATION VERIFIED" });
  const mtext = await cad.model.addMText("TypeScript / ActiveX", [0, 7], 5);
  const table = await cad.model.addTable([12, 7], 3, 2, 0.5, 2);
  await table.callMany("SetText", [
    [0, 0, "Automation"],
    [1, 0, "Length"],
    [1, 1, "5"],
    [2, 0, "Area"],
    [2, 1, "12"],
  ]);
  assert.equal(await table.call("GetText", 1, 1), "5");
  checks.push("text, MText, table and bulk calls");

  const lines = [];
  for await (const entity of cad.iterObjects({
    types: "AcDbLine",
    pageSize: 1,
  }))
    lines.push(entity);
  assert.equal(lines.length, 3);
  const found = await cad.findOne(
    { types: "Text" },
    async (object) =>
      (await object.get("TextString")) === "AUTOMATION VERIFIED",
  );
  assert.equal(found, text);
  const layouts = [];
  for await (const layout of cad.iterLayouts())
    layouts.push(await layout.get("Name"));
  assert.ok(layouts.includes("Model"));
  checks.push("paged iteration, async search and layouts");

  await mirror.delete();
  await poly3D.delete();
  await mtext.release();
  assert.throws(() => mtext.get("Layer"), /released/);
  checks.push("delete and release");
  if (cad.drawing) {
    await cad.layers.create({name: 'NATIVE_SMOKE', color: '#3366AA'});
    const polygon = [{x:20,y:0},{x:24,y:0},{x:24,y:3},{x:20,y:3}];
    const created = await cad.drawing.polyline(polygon, true, {layer:{name:'NATIVE_SMOKE'}});
    await cad.metadata.tags.set(created.handle, 'SMOKE_WALL');
    const geometry = await cad.geometry.getGeometryByLayer({name:'NATIVE_SMOKE'});
    assert.equal(geometry.find(g=>g.handle===created.handle).area,12);
    assert.equal((await cad.metadata.tags.getMany([created.handle]))[created.handle],'SMOKE_WALL');
    assert.ok((await cad.geometry.getGeometryByTag('SMOKE_WALL')).some(g=>g.handle===created.handle));
    await cad.drawing.hatch(polygon, 'SOLID', 1, {layer:{name:'NATIVE_SMOKE'},color:'#3366AA'});
    checks.push('unified native drawing, geometry, tags and hatch');
    const before=await cad.model.get('Count');
    await assert.rejects(cad.drawing.batch(batch=>{
      batch.line({x:30,y:0},{x:31,y:0});
      batch.insertBlock('__UNDEFINED_SMOKE_BLOCK__', {x:30,y:2});
    }));
    assert.equal(await cad.model.get('Count'),before);
    await cad.drawing.batch(batch=>batch.line({x:30,y:0},{x:31,y:0}).circle({x:30,y:2},1));
    assert.equal(await cad.model.get('Count'),before+2);
    checks.push('native batch commit and rollback');
    assert.ok((await cad.plot.getDevices()).length>0);
    await cad.plot.getStyles();
    await cad.plot.getLayouts();
    checks.push('unified native plot queries');
  }
  await cad.app.call("ZoomExtents");
  console.log(
    JSON.stringify(
      { passed: checks.length, checks, drawing: await document.get("Name") },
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
