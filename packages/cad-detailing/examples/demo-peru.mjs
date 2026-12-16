import { mkdir, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { resolve, join, basename } from "node:path";
import { AutoCad } from "cad-ts";
import {
  createMasonryDesignInUnits,
  defaultDesignConfiguration,
  peruReinforcementCatalog,
  createDesignResultDocument,
  readDrawingLengthUnit,
} from "@app-alba/masonry-design-integration";
import {
  MasonryDetailWorkflow,
  defaultDetailOptions,
} from "../dist/masonry.js";
import { CadTsDrawingAdapter, defaultDetailLayers } from "../dist/cad-ts.js";
import { SvgSceneRenderer } from "../dist/index.js";
const context = { force: "N", length: "mm" },
  out = resolve("packages/cad-detailing/artifacts/live-peru");
await mkdir(out, { recursive: true });
const documents = [];
for (const kind of ["column", "solera", "lintel"]) {
  const c = defaultDesignConfiguration(context);
  c.catalog = peruReinforcementCatalog(context, {
    available: ["6 mm", "8 mm", '3/8"', '1/2"', '5/8"'],
  });
  c.demands = {
    ...c.demands,
    element: {
      ...c.demands.element,
      id: { column: "C1", solera: "S1", lintel: "D1" }[kind],
      kind,
    },
  };
  if (kind === "solera")
    c.demands = {
      ...c.demands,
      points: [
        {
          caseId: "U",
          station: 0,
          tension: 30000,
          compression: 0,
          shear: 0,
          moment: 0,
          axial: 0,
          torsion: 0,
        },
      ],
    };
  if (kind === "lintel") {
    c.demands = {
      ...c.demands,
      element: { ...c.demands.element, length: 3000 },
      regime: "ordinary-lintel",
      points: [
        {
          caseId: "U+",
          station: 1500,
          tension: 0,
          compression: 0,
          shear: 30000,
          moment: 25000000,
          axial: 0,
          torsion: 0,
        },
        {
          caseId: "U-",
          station: 0,
          tension: 0,
          compression: 0,
          shear: 30000,
          moment: -15000000,
          axial: 0,
          torsion: 0,
        },
      ],
    };
    c.constraints = {
      ...c.constraints,
      sections: { mode: "fixed", section: { width: 250, depth: 300 } },
      maxCandidates: 2000,
    };
    c.context = { ...c.context, cover: 40, effectiveDepth: 240 };
  }
  const result = await createMasonryDesignInUnits(context).design(c);
  if (!result.alternatives.length)
    throw new Error(
      "No verified commercial cage for " +
        kind +
        ": " +
        result.diagnostics.join("; "),
    );
  const doc = createDesignResultDocument(context, c, {
    mode: "automatic",
    result,
  });
  documents.push(doc);
  await writeFile(
    join(out, kind + ".result.json"),
    JSON.stringify(doc, null, 2),
  );
}
const cad = process.argv.includes("--cad")
  ? new AutoCad({ requestTimeoutMs: 30000 })
  : undefined;
try {
  let session,
    target = "mm";
  const dwg = join(out, "DEMO-DETALLES-PERU.dwg");
  if (cad) {
    await cad.connect();
    const existing = (await cad.documents.list()).find(
      (d) => basename(d.name).toLowerCase() === basename(dwg).toLowerCase(),
    );
    if (existing) session = cad.forDocument(existing.id);
    else {
      if (existsSync(dwg)) await cad.documents.openDrawing(dwg);
      else await cad.documents.newDrawing();
      session = await cad.currentDocument();
    }
    await session.doc.call("Activate");
    await session.doc.call("SetVariable", "INSUNITS", 4);
    target = await readDrawingLengthUnit(() =>
      session.doc.call("GetVariable", "INSUNITS"),
    );
  }
  const scene = new MasonryDetailWorkflow().prepareDocuments(
    documents,
    target,
    defaultDetailOptions("DEMO-COMERCIAL-PERU", target),
  );
  await writeFile(
    join(out, "details.svg"),
    new SvgSceneRenderer().render(scene),
  );
  await writeFile(join(out, "scene.json"), JSON.stringify(scene, null, 2));
  console.log(
    documents.map((d) => ({
      element: d.configuration.demands.element.id,
      status: d.output.result.status,
      bars: d.output.result.alternatives[0].reinforcement.bars.map(
        (b) => b.catalogId,
      ),
      tie: d.output.result.alternatives[0].reinforcement.stirrup.catalogId,
    })),
  );
  if (session) {
    const adapter = new CadTsDrawingAdapter(),
      options = { insertion: { x: 0, y: 0 }, layers: defaultDetailLayers() };
    await adapter.draw(session, scene, options);
    const result = await adapter.draw(session, scene, options);
    if (result.handles.length !== 1 || result.replaced !== 1)
      throw new Error("Native update did not preserve a single instance");
    const contents = await session.blocks.contents(result.handles[0], {
      recursive: false,
    });
    if (contents.length !== result.nativeEntities)
      throw new Error(
        "Native content count differs from prepared scene: " +
          contents.length +
          "/" +
          scene.primitives.length,
      );
    await session.doc.call("SetVariable","LWDISPLAY",1);
    await session.app.call("ZoomExtents");
    if((await session.doc.get("FullName")))await session.doc.call("Save");
    else await session.documents.saveDrawing(dwg);
    const summary = {
      ...result,
      documentId: session.documentId,
      savedTo: dwg,
      views: scene.views.length,
      preparedEntities: scene.primitives.length,
      nativeEntities: contents.length,
      types: contents.reduce(
        (m, e) => ((m[e.type] = (m[e.type] ?? 0) + 1), m),
        {},
      ),
    };
    await writeFile(
      join(out, "native-receipt.json"),
      JSON.stringify(summary, null, 2),
    );
    console.log(JSON.stringify(summary));
  }
} finally {
  await cad?.close();
}
