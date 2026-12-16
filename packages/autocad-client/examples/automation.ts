import { AutoCad, APoint, AutoCadObject } from "@app-alba/autocad-client";

// Run from APP-ALBA: node packages/autocad-client/examples/automation.ts
// Requires the updated bridge loaded with NETLOAD and STARTBRIDGE.
const cad = new AutoCad();

try {
  console.log(await cad.connect());

  // A separate document protects the drawing that was open previously.
  const documents = await cad.app.get<AutoCadObject>("Documents");
  const document = await documents.call<AutoCadObject>("Add");
  const created = (await cad.documents.list()).find((item) => item.active);
  if (!created) throw new Error("The created drawing is not active.");
  const session = cad.forDocument(created.id);

  const layers = await document.get<AutoCadObject>("Layers");
  const layer = await layers.call<AutoCadObject>("Add", "DEMO_AUTOMATION");
  await layer.set({ Color: 3 });

  const start = new APoint(0, 0);
  const end = new APoint(4, 0);
  const line = await session.model.addLine(start, end);
  await line.setLayer({ name: "DEMO_AUTOMATION" });
  await line.setColor({ r: 40, g: 160, b: 220 });

  const copy = await line.copy();
  await copy.move(start, new APoint(0, 2));
  await copy.rotate(new APoint(0, 2), Math.PI / 6);

  const rectangle = await session.model.addPolyline(
    [
      [0, 0],
      [4, 0],
      [4, 3],
      [0, 3],
    ],
    true,
  );
  await rectangle.setLayer({ name: "DEMO_AUTOMATION" });
  console.log("Rectangle area:", await rectangle.get<number>("Area"));
  console.log("Line bounds:", await line.boundingBox());

  const label = await session.model.addText(
    "AutoCAD desde TypeScript",
    [0, 4],
    0.25,
  );
  await label.setLayer({ name: "DEMO_AUTOMATION" });

  const table = await session.model.addTable([6, 4], 3, 2, 0.5, 2);
  await table.callMany("SetText", [
    [0, 0, "Propiedades"],
    [1, 0, "Longitud"],
    [1, 1, String(await line.get<number>("Length"))],
    [2, 0, "Area"],
    [2, 1, String(await rectangle.get<number>("Area"))],
  ]);

  for await (const entity of session.iterObjects({
    types: ["Line", "Polyline", "Text"],
  })) {
    console.log(await entity.snapshot("Handle", "ObjectName", "Layer"));
  }

  await cad.app.call("ZoomExtents");
  // Keep the new document open for inspection; this example does not save it.
} finally {
  await cad.close();
}
