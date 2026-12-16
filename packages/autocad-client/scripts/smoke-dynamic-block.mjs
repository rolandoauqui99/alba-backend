import assert from "node:assert/strict";
import { mkdir, copyFile } from "node:fs/promises";
import { resolve } from "node:path";
import { AutoCad } from "../dist/index.js";
if (!process.argv.includes("--run")) {
  console.log(
    "Use --run to test an owned copy of the installed Autodesk dynamic-block sample.",
  );
  process.exit(0);
}
const fixtureIndex = process.argv.indexOf("--fixture");
const source = fixtureIndex >= 0 ? process.argv[fixtureIndex + 1] : "";
const fixture =
  source && source !== "--run"
    ? source
    : "C:/Program Files/Autodesk/AutoCAD 2024/Sample/en-us/Dynamic Blocks/Architectural - Metric.dwg";
const folder = resolve("artifacts/cad-api-tests");
await mkdir(folder, { recursive: true });
const destination = resolve(folder, `dynamic-${Date.now()}.dwg`);
await copyFile(fixture, destination);
const cad = new AutoCad({ requestTimeoutMs: 30000 });
let session;
try {
  await cad.connect();
  await cad.documents.openDrawing(destination);
  const current = (await cad.documents.list()).find((d) => d.active);
  session = cad.forDocument(current.id);
  const selection = await session.selection.select({ types: ["INSERT"] });
  let tested;
  for (const entity of selection.entities) {
    const block = await session.blocks.inspect(entity.handle);
    if (!block.dynamic) continue;
    const property = block.properties.find(
      (p) =>
        !p.readOnly &&
        p.allowedValues.length > 1 &&
        p.allowedValues.some((v) => v !== p.value),
    );
    if (!property) continue;
    const value = property.allowedValues.find((v) => v !== property.value);
    await session.blocks.setDynamicProperties(entity.handle, {
      [property.name]: value,
    });
    assert.equal(
      (await session.blocks.inspect(entity.handle)).properties.find(
        (p) => p.name === property.name,
      ).value,
      value,
    );
    tested = {
      block: block.effectiveName,
      property: property.name,
      before: property.value,
      after: value,
    };
    break;
  }
  assert.ok(
    tested,
    "No writable dynamic property with alternative allowed values was found.",
  );
  console.log(
    JSON.stringify(
      { passed: true, fixtureCopy: destination, ...tested },
      null,
      2,
    ),
  );
} finally {
  if (session) await session.documents.closeDrawing(false);
  await cad.close();
}
