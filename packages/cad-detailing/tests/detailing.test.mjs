import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir, mkdir, writeFile } from "node:fs/promises";
import { DetailDrawingGenerator, SvgSceneRenderer } from "../dist/index.js";
import {
  MasonryResultsAdapter,
  MasonryDetailWorkflow,
  defaultDetailOptions,
  masonryDetailId,
} from "../dist/masonry.js";
import { documents } from "./fixture.mjs";
const workflow = new MasonryDetailWorkflow(),
  options = () => defaultDetailOptions("project-N1-reinforcement", "mm");
const close = (a, b) =>
  assert.ok(Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b)), `${a} != ${b}`);
test("real verified column, solera and lintel results generate all requested views with exact bars and no input mutation", async () => {
  const docs = await documents(),
    before = structuredClone(docs),
    scene = workflow.prepareDocuments(docs, "mm", options());
  assert.equal(scene.views.length, 12);
  assert.deepEqual(docs, before);
  assert.equal(
    new Set(scene.primitives.map((p) => p.id)).size,
    scene.primitives.length,
  );
  for (const [i, doc] of docs.entries()) {
    const kind = doc.configuration.demands.element.kind,
      view = scene.views.find(
        (v) =>
          v.memberId ===
            masonryDetailId("N1", kind, doc.configuration.demands.element.id) &&
          v.kind === "section",
      ),
      source = doc.output.result.alternatives[0];
    assert.equal(
      view.primitives.filter((p) => p.kind === "circle").length,
      source.reinforcement.bars.length,
    );
    const circles = view.primitives.filter((p) => p.kind === "circle");
    for (let j = 0; j < circles.length; j++)
      close(
        circles[j].radius,
        ((source.reinforcement.bars[j].effectiveDiameter ??
          source.reinforcement.bars[j].diameter) /
          2) *
          view.scale,
      );
    assert.ok(view.primitives.some((p) => p.role === "dimensions"));
  }
  assert.ok(scene.diagnostics.some((s) => s.includes("locales")));
  assert.deepEqual(workflow.prepareDocuments(docs, "mm", options()), scene);
});
test("automatic layout includes annotation bounds and separates all view rectangles", async () => {
  const scene = workflow.prepareDocuments(await documents(), "mm", {
    ...options(),
    rowWidth: 200,
  });
  for (let i = 0; i < scene.views.length; i++)
    for (let j = i + 1; j < scene.views.length; j++) {
      const a = scene.views[i].bounds,
        b = scene.views[j].bounds;
      assert.ok(
        a.max.x < b.min.x ||
          b.max.x < a.min.x ||
          a.max.y < b.min.y ||
          b.max.y < a.min.y,
        `${i} overlaps ${j}`,
      );
    }
});
test("design stations, extensions, hook bend radius and tail remain real geometry; scaling changes only representation", async () => {
  const doc = (await documents())[0],
    adapter = new MasonryResultsAdapter(),
    source = adapter.sourceFromDocument(doc),
    member = adapter.fromSource(source, "mm"),
    g = new DetailDrawingGenerator();
  const scene = g.generate([member], {
    ...options(),
    views: ["profile", "details"],
  });
  const arc = scene.views
    .find((v) => v.kind === "details")
    .primitives.find((p) => p.kind === "arc");
  close(
    arc.radius,
    ((member.tie.bendInsideDiameter + member.tie.physicalDiameter) / 2) *
      options().scales.details,
  );
  assert.ok(
    scene.primitives.some((p) => p.kind === "text" && p.text.includes("135")),
  );
  const profile = scene.views.find((v) => v.kind === "profile"),
    steel = profile.primitives.filter(
      (p) => p.kind === "line" && p.role === "steel",
    );
  assert.ok(
    steel.some((p) => Math.abs(p.b.y - p.a.y) > member.length * profile.scale),
  );
  const mm = workflow.prepareDocuments([doc], "mm", options()),
    metres = workflow.prepareDocuments(
      [doc],
      "m",
      defaultDetailOptions(mm.id, "m"),
    );
  assert.equal(mm.primitives.length, metres.primitives.length);
  for (let i = 0; i < mm.primitives.length; i++) {
    const a = mm.primitives[i],
      b = metres.primitives[i];
    assert.equal(a.kind, b.kind);
    if (a.kind === "line") {
      close(a.a.x, b.a.x * 1000);
      close(a.b.y, b.b.y * 1000);
    }
    if (a.kind === "circle") close(a.radius, b.radius * 1000);
  }
});
test("assembly uses only explicit real placements; explicit splices and connection paths are drawn without guessing", async () => {
  const docs = await documents(),
    adapter = new MasonryResultsAdapter(),
    member = adapter.fromSource(adapter.sourceFromDocument(docs[1]), "mm", {
      origin: { x: 1200, y: 700 },
      rotation: Math.PI / 2,
    });
  const m = {
    ...member,
    splices: [{ id: "L1", barId: member.bars[0].id, from: 1000, to: 1500 }],
    connections: [
      {
        id: "J1",
        label: "Conexion suministrada",
        paths: [
          [
            { x: 0, y: 0 },
            { x: 200, y: 0 },
            { x: 200, y: 150 },
          ],
        ],
      },
    ],
  };
  const scene = new DetailDrawingGenerator().generate([m], options());
  assert.ok(scene.views.some((v) => v.kind === "assembly"));
  assert.ok(
    scene.primitives.some(
      (p) => p.kind === "text" && p.text.includes("Empalme L1"),
    ),
  );
  assert.ok(
    scene.primitives.some(
      (p) => p.kind === "text" && p.text.includes("Conexion suministrada"),
    ),
  );
  assert.throws(
    () =>
      new DetailDrawingGenerator().generate(
        [{ ...m, splices: [{ ...m.splices[0], barId: "absent" }] }],
        options(),
      ),
    /splice/,
  );
});
test("unverified results, requirements-only artifacts, duplicate members and invalid geometry fail before CAD", async () => {
  const adapter = new MasonryResultsAdapter(),
    doc = (await documents())[0],
    bad = structuredClone(doc);
  bad.output.result.alternatives[0].validity = "INCOMPLETE";
  assert.throws(
    () => workflow.prepareDocuments([bad], "mm", options()),
    /verified/,
  );
  assert.throws(
    () => workflow.prepareDocuments([doc, doc], "mm", options()),
    /Duplicate/,
  );
  assert.throws(
    () =>
      adapter.sourceFromDocument({ ...doc, output: { mode: "requirements" } }),
    /Requirements/,
  );
  assert.throws(
    () =>
      workflow.prepareDocuments([doc], "mm", {
        ...options(),
        scales: { ...options().scales, section: 0 },
      }),
    /Positive/,
  );
  assert.throws(
    () =>
      workflow.prepareDocuments([doc], "mm", {
        ...options(),
        maxPrimitives: 2,
      }),
    /limit/,
  );
});
test("core imports only CAD-neutral local modules and SVG previews the complete same scene", async () => {
  const files = await readdir(new URL("../src/core/", import.meta.url));
  for (const file of files) {
    const source = await readFile(
      new URL("../src/core/" + file, import.meta.url),
      "utf8",
    );
    assert.ok(!/from\s+['"](?:cad-ts|@app-alba|@rolando)/.test(source), file);
  }
  const scene = workflow.prepareDocuments(await documents(), "mm", options()),
    svg = new SvgSceneRenderer().render(scene);
  assert.ok(svg.startsWith("<svg"));
  assert.equal((svg.match(/data-id=/g) ?? []).length, scene.primitives.length);
  await mkdir(new URL("../artifacts/", import.meta.url), { recursive: true });
  await writeFile(
    new URL("../artifacts/verified-details.svg", import.meta.url),
    svg,
  );
  await writeFile(
    new URL("../artifacts/verified-result.json", import.meta.url),
    JSON.stringify((await documents())[0], null, 2),
  );
});


test("professional annotations use actual bar groups, required development and semantic physical dimensions",async()=>{
 const doc=(await documents())[2],adapter=new MasonryResultsAdapter(),source=adapter.sourceFromDocument(doc),member=adapter.fromSource(source,'mm');
 const scene=new DetailDrawingGenerator().generate([member],options());
 const texts=scene.primitives.filter(p=>p.kind==='text').map(p=>p.text);
 assert.ok(texts.some(t=>t.includes('MARCA')));
 assert.ok(texts.some(t=>t.includes('B01')));
 assert.ok(texts.some(t=>t.includes('E01')));
 assert.ok(texts.some(t=>t.includes('SECCION A-A')));
 assert.ok(texts.some(t=>t.includes('ld req.')));
 const required=source.solution.verification.checks.find(c=>c.id==='anchorage.0.start');
 close(member.bars[0].developmentStart,required.demand);
 const dimension=scene.views.find(v=>v.kind==='profile').primitives.find(p=>p.kind==='dimension'&&Math.abs(p.measurement-member.length)<1e-8);
 close(dimension.measurement,member.length);
 close(Math.hypot(dimension.b.x-dimension.a.x,dimension.b.y-dimension.a.y),member.length*options().scales.profile);
 assert.ok(scene.appearance.steel.width>scene.appearance.dimensions.width);
 assert.ok(scene.primitives.filter(p=>p.kind==='circle'&&p.role==='steel').every(p=>p.filled));
 assert.ok(!texts.some(t=>t.includes('EJE ')),'An axis must not be inferred from wall identity');
});

test("neutral wall and beam inputs retain explicit reinforcement without inventing ties",async()=>{
 const adapter=new MasonryResultsAdapter(),member=adapter.fromSource(adapter.sourceFromDocument((await documents())[0]),'mm');
 const {tie,...untied}=member;
 const wall={...untied,id:'W1',kind:'wall',label:'W1',transverseBars:[{id:'H1',station:100,from:-30,to:30,diameter:8}]};
 const scene=new DetailDrawingGenerator().generate([wall],{...options(),views:['profile','section']});
 const lines=scene.views.find(v=>v.kind==='profile').primitives.filter(p=>p.kind==='line'&&p.role==='steel');
 assert.ok(lines.some(p=>Math.abs(p.b.x-p.a.x-60*options().scales.profile)<1e-8));
 assert.ok(!scene.primitives.some(p=>p.role==='ties'));
 const beam={...member,id:'V1',kind:'beam',label:'V1'};
 assert.equal(new DetailDrawingGenerator().generate([beam],options()).views.length,4);
});
