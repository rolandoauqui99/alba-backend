import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { AutoCad } from "../dist/index.js";
if (!process.argv.includes("--run")) {
  console.log("Use --run to launch the TS example from CAD in a new drawing.");
  process.exit(0);
}
const cad = new AutoCad({ requestTimeoutMs: 60000 });
const folder = join(tmpdir(), "APP-ALBA-CAD");
try {
  await cad.connect();
  await cad.documents.newDrawing();
  const info = (await cad.documents.list()).find((d) => d.active);
  const session = cad.forDocument(info.id);
  const before = new Set(await readdir(folder).catch(() => []));
  const script = fileURLToPath(
    new URL("../examples/desde-cad.ts", import.meta.url),
  ).replaceAll("\\", "/");
  await session.doc.call("SendCommand", `CADRUNFILE\n${script}\n`);
  const deadline = Date.now() + 30000;
  let result;
  while (Date.now() < deadline) {
    for (const file of (await readdir(folder).catch(() => [])).filter(
      (f) => !before.has(f),
    )) {
      const text = await readFile(join(folder, file), "utf8");
      if (/Exit: -?\d+/.test(text)) {
        result = { file, text };
        break;
      }
    }
    if (result) break;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  assert.ok(result, "CAD runner did not finish within 30 seconds.");
  assert.match(result.text, /Exit: 0\s*$/);
  const geometry = await session.geometry.getGeometryByLayer("DEMO_API");
  assert.equal(geometry.length, 1);
  assert.deepEqual(
    await session.metadata.getRecord(geometry[0].handle, "APP_ALBA_DEMO"),
    { tipo: "contorno", unidad: "m" },
  );
  console.log(
    JSON.stringify(
      {
        passed: true,
        command: "CADRUNFILE",
        document: info.name,
        log: join(folder, result.file),
      },
      null,
      2,
    ),
  );
} finally {
  await cad.close();
}
