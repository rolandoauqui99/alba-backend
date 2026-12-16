import test from "node:test";
import assert from "node:assert/strict";
import { CadSession } from "cad-ts";
import { CadTsDrawingAdapter, defaultDetailLayers } from "../dist/cad-ts.js";
import {
  MasonryDetailWorkflow,
  defaultDetailOptions,
} from "../dist/masonry.js";
import { documents } from "./fixture.mjs";
class Host {
  records = [
    { handle: "foreign", name: "USER_BLOCK", type: "INSERT", layer: "0" },
  ];
  messages = [];
  counter = 0;
  fail=false;
  definitions=new Map();
  properties=new Map();
  async send(message) {
    this.messages.push(message);
    let data;
    const ref=id=>({$cad:'object',id});
    if(message.type==='get')data=ref(message.member);
    if(message.type==='call'&&message.member==='Item')data=ref(message.target+'/'+message.args[0]);
    if(message.type==='setMany')this.properties.set(message.target,Object.fromEntries(message.entries.map(e=>[e.member,e.value])));
    if (message.type === "native") {
      const c = message.command;
      if(message.service==='drawing'&&c.type==='defineBlock'){
        assert.ok(c.geometry.every(p=>typeof p.layer==='string'));
        assert.ok(c.geometry.every(p=>['line','polyline','circle','arc','text','hatch','dimLinear'].includes(p.type)));
        this.definitions.set(c.name,c.geometry);
      }
      if (message.service === "selection") {
        const prefix = c.dxf[0].value.slice(0, -1);
        data = {
          status: "ok",
          entities: this.records.filter((r) => r.name.startsWith(prefix)),
        };
      } else if (message.service === "edit") {
        assert.equal(c.undoGroup, true);
        const candidate = [...this.records];
        const handles = [];
        for (const a of c.actions) {
          if (a.kind === "draw" && a.command.type === "defineBlock") {
            assert.ok(a.command.geometry.length);
            assert.ok(
              a.command.geometry.every((p) => typeof p.layer === "string"),
            );
            assert.ok(
              a.command.geometry.every((p) =>
                ["line", "polyline", "circle", "arc", "text"].includes(p.type),
              ),
            );
          } else if (a.kind === "draw" && a.command.type === "insertBlock") {
            const handle = "h" + ++this.counter;
            candidate.push({
              handle,
              name: a.command.blockName,
              type: "INSERT",
              layer: a.command.layer,
            });
            handles.push(handle);
          } else if (a.kind === "erase") {
            candidate.splice(
              candidate.findIndex((r) => r.handle === a.handle),
              1,
            );
          }
        }
        if (this.fail) throw new Error("Simulated native transaction failure");
        this.records = candidate;
        data = { handles, documentId: "drawing-1" };
      }
    }
    return { ok: true, data };
  }
}
test("real cad-ts protocol emits complete geometry, updates one owned block atomically, preserves unrelated objects and retries safely", async () => {
  const scene = new MasonryDetailWorkflow().prepareDocuments(
      [(await documents())[0]],
      "mm",
      defaultDetailOptions("stable-detail", "mm"),
    ),
    host = new Host(),
    cad = new CadSession(host, "drawing-1"),
    adapter = new CadTsDrawingAdapter(),
    options = { insertion: { x: 10, y: 20 }, layers: defaultDetailLayers() };
  const first = await adapter.draw(cad, scene, options);
  assert.equal(first.replaced,0);
  assert.ok(first.nativeEntities>scene.primitives.length);
  const native=host.definitions.get(first.blockName);
  assert.ok(native.some(p=>p.type==='dimLinear'));
  assert.ok(native.some(p=>p.type==='hatch'));
  const overrides=[...host.properties.values()].filter(p=>p.TextOverride);
  assert.ok(overrides.length>0);
  assert.ok(overrides.every(p=>p.LinearScaleFactor>0&&p.TextHeight>0));
  assert.equal(host.records.length, 2);
  await adapter.draw(cad, scene, options);
  assert.equal(host.records.length, 2);
  const before = structuredClone(host.records),
    changed = {
      ...scene,
      primitives: scene.primitives.map((p) =>
        p.kind === "text" ? { ...p, text: p.text + " v2" } : p,
      ),
    };
  host.fail = true;
  await assert.rejects(
    () => adapter.draw(cad, changed, options),
    /transaction failure/,
  );
  assert.deepEqual(host.records, before);
  host.fail = false;
  const updated = await adapter.draw(cad, changed, options);
  assert.notEqual(updated.blockName, first.blockName);
  assert.equal(host.records.length, 2);
  assert.equal(host.records[0].handle, "foreign");
  assert.ok(host.messages.every((m) => m.documentId === "drawing-1"));
  assert.ok(!host.messages.some((m) => m.service === "metadata"));
});
test("concurrent writers sharing one session serialize the same logical drawing and produce no duplicate insertions", async () => {
  const scene = new MasonryDetailWorkflow().prepareDocuments(
      [(await documents())[0]],
      "mm",
      defaultDetailOptions("concurrent", "mm"),
    ),
    host = new Host(),
    cad = new CadSession(host, "drawing-1"),
    options = { insertion: { x: 0, y: 0 }, layers: defaultDetailLayers() };
  await Promise.all([
    new CadTsDrawingAdapter().draw(cad, scene, options),
    new CadTsDrawingAdapter().draw(cad, scene, options),
  ]);
  assert.equal(host.records.length, 2);
});
