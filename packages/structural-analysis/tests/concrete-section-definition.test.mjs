import test from "node:test";
import assert from "node:assert/strict";
import {
  CsiPolygonSectionWriter,
  CsiSectionOrientationVerifier,
} from "@app-alba/csi-engine";
import { PolygonSectionGeometry } from "@app-alba/analysis-core";
import {
  ConcreteCadSectionFactory,
  ConcretePropertyResolver,
  frameProperties,
} from "@app-alba/structural-core";
import { concreteConfig } from "./concrete-fixture.mjs";

const section = new ConcreteCadSectionFactory().create(
  [
    { x: 0, y: 0 },
    { x: 0.9, y: 0 },
    { x: 0.9, y: 0.25 },
    { x: 0.3, y: 0.25 },
    { x: 0.3, y: 0.9 },
    { x: 0, y: 0.9 },
  ],
  "C",
);
const definitionKey = "Frame Section Property Definitions - Section Designer";
const polygonKey = "Section Designer Shapes - Concrete Polygon";
const mock = (failure = "") => {
  const tables = new Map([
    [
      definitionKey,
      {
        fields: [
          "Name",
          "Material",
          "DesignType",
          "IsDesigned",
          "NotSizeType",
          "AMod",
          "A2Mod",
          "A3Mod",
          "JMod",
          "I2Mod",
          "I3Mod",
          "MMod",
          "WMod",
          "Notes",
        ],
        data: [],
      },
    ],
    [
      polygonKey,
      {
        fields: [
          "SectionType",
          "SectionName",
          "ShapeName",
          "Material",
          "X",
          "Y",
          "Reinforcing",
          "ZOrder",
        ],
        data: ["Frame", "OTHER", "KEEP", "C", "10", "20", "No", "1"],
      },
    ],
  ]);
  const p = section.properties;
  return {
    tables,
    client: {
      databaseTables: {
        getAllFieldsInTable: async (key) => ({
          fieldKey: tables.get(key).fields,
          isImportable: tables.get(key).fields.map(() => true),
        }),
        getTableForEditingArray: async (key) => {
          const t = tables.get(key);
          const data = [...t.data];
          if (failure === "contour" && key === polygonKey && data.length > 8)
            data[12] = "90";
          return {
            tableVersion: 1,
            fieldsKeysIncluded: t.fields,
            numberRecords: data.length / t.fields.length,
            tableData: data,
          };
        },
        setTableForEditingArray: async (key, version, fields, count, data) => {
          tables.set(key, { fields, data });
        },
        applyEditedTables: async () => ({
          numFatalErrors: 0,
          numErrorMsgs: failure === "import" ? 1 : 0,
          importLog: "test import failure",
        }),
      },
      propFrame: {
        getSectProps: async () => ({
          area: failure === "inertia" ? p.A * 2 : p.A,
          as2: p.AS2 * 0.95,
          as3: p.AS3 * 0.92,
          i22: p.I22,
          i33: p.I33,
          torsion: p.J * 1.03,
        }),
      },
    },
  };
};
test("Section Designer receives real local contour; CSI shear and torsion are read back without overrides", async () => {
  const { client, tables } = mock();
  const reports = await new CsiPolygonSectionWriter(client).write([
    { name: "L1", material: "C", section },
  ]);
  assert.equal(reports[0].source, "section-designer");
  assert.equal(reports[0].properties.A, section.properties.A);
  assert.equal(reports[0].properties.J, section.properties.J * 1.03);
  const t = tables.get(polygonKey),
    fields = t.fields;
  assert.equal(t.data[1], "OTHER");
  assert.equal(t.data.length / fields.length, section.contour.length + 1);
  for (let i = 0; i < section.contour.length; i++) {
    const row = t.data.slice((i + 1) * fields.length, (i + 2) * fields.length);
    assert.equal(Number(row[fields.indexOf("X")]), -section.contour[i].y);
    assert.equal(Number(row[fields.indexOf("Y")]), section.contour[i].x);
  }
});
test("Section Designer does not publish sections when import, vertex or centroidal-inertia checks fail", async () => {
  for (const failure of ["import", "contour", "inertia"]) {
    await assert.rejects(
      new CsiPolygonSectionWriter(mock(failure).client).write([
        { name: "L1", material: "C", section },
      ]),
      /import failed|differs from CAD|does not match/,
    );
  }
});
test("native extrusion reconstructs an upright L and rejects the reflected-axis regression", async () => {
  const { client } = mock();
  const theta = (section.rotationDegrees * Math.PI) / 180,
    co = Math.cos(theta),
    si = Math.sin(theta);
  client.frameObj = {
    getTransformationMatrix: async () => ({
      value: [0, co, -si, 0, si, co, 1, 0, 0],
    }),
  };
  const [report] = await new CsiPolygonSectionWriter(client).write([
    { name: "L1", material: "C", section },
  ]);
  const original = [
    { x: 0, y: 0 },
    { x: 0.9, y: 0 },
    { x: 0.9, y: 0.25 },
    { x: 0.3, y: 0.25 },
    { x: 0.3, y: 0.9 },
    { x: 0, y: 0.9 },
  ].map((p) => ({ x: p.x + 1362, y: p.y + 2563 }));
  const center = new PolygonSectionGeometry().centroid(original);
  const verifier = new CsiSectionOrientationVerifier(client);
  assert.ok(
    (await verifier.verifyColumn(
      "L1",
      center,
      original,
      report.sectionDesignerContour,
    )) < 1e-8,
  );
  await assert.rejects(
    verifier.verifyColumn(
      "L1",
      center,
      original,
      report.sectionDesignerContour.map((p) => ({ x: -p.x, y: p.y })),
    ),
    /does not match CAD/,
  );
  // Native ETABS preview: the right-hand L uses -theta, Mirror2=true,
  // with the same Section Designer definition as the left-hand L.
  client.frameObj.getTransformationMatrix = async () => ({
    value: [0, co, si, 0, -si, co, 1, 0, 0],
  });
  const mirrored = original.map((p) => ({ x: -p.x, y: p.y }));
  await verifier.verifyColumn(
    "right L",
    { x: -center.x, y: center.y },
    mirrored,
    report.sectionDesignerContour,
    true,
  );
  client.frameObj.getTransformationMatrix = async () => ({
    value: [0, -co, -si, 0, si, -co, 1, 0, 0],
  });
  await assert.rejects(
    verifier.verifyColumn(
      "right L",
      { x: -center.x, y: center.y },
      mirrored,
      report.sectionDesignerContour,
      true,
    ),
    /does not match CAD/,
  );
});
test("General catalog accepts explicit properties independently of CAD dimensions", () => {
  const config = structuredClone(concreteConfig);
  config.sections.MANUAL = {
    type: "general",
    width: 0.9,
    depth: 0.9,
    material: "C",
    properties: { A: 0.42, AS2: 0.3, AS3: 0.2, I22: 0.04, I33: 0.013, J: 0.01 },
  };
  config.assignments = [
    {
      id: "manual",
      priority: 0,
      select: {},
      section: "MANUAL",
      rotationDegrees: 17,
    },
  ];
  const member = {
    id: "C1:N1",
    tag: "C1",
    layer: "C",
    level: "N1",
    role: "column",
    sourceHandle: "H1",
    start: { x: 0, y: 0, z: 0 },
    end: { x: 0, y: 0, z: 3 },
  };
  const [resolved] = new ConcretePropertyResolver().resolve([member], config);
  assert.deepEqual(
    frameProperties(resolved),
    config.sections.MANUAL.properties,
  );
  assert.equal(resolved.rotationDegrees, 17);
  config.sections.MANUAL.properties.J = 0;
  assert.throws(
    () => new ConcretePropertyResolver().resolve([member], config),
    /Invalid section/,
  );
});
test("SAP2000 uses native SDShape.SetPolygon and verifies reversed/closed vertex readback", async () => {
  const calls = [];
  let xs = [],
    ys = [];
  const client = {
    propFrame: {
      setSDSection: async (...args) => calls.push(args),
      getSectProps: async () => ({
        area: section.properties.A,
        as2: 0.3,
        as3: 0.2,
        i22: section.properties.I22,
        i33: section.properties.I33,
        torsion: 0.01,
      }),
    },
    requestApi: async (api, method, p) => {
      calls.push({ api, method, p });
      if (method === "SetPolygon") {
        xs = p.X;
        ys = p.Y;
        return { shapeName: "CAD" };
      }
      return {
        x: [...xs].reverse().concat(xs.at(-1)),
        y: [...ys].reverse().concat(ys.at(-1)),
      };
    },
  };
  const report = await new CsiPolygonSectionWriter(client, "sap2000").write([
    { name: "L1", material: "C", section },
  ]);
  assert.equal(report[0].properties.J, 0.01);
  assert.deepEqual(calls[0], ["L1", "C", 0]);
  const polygon = calls.find((c) => c.method === "SetPolygon");
  assert.equal(polygon.p.NumberPoints, section.contour.length);
  assert.deepEqual(
    polygon.p.X,
    section.contour.map((p) => -p.y),
  );
  assert.deepEqual(
    polygon.p.Y,
    section.contour.map((p) => p.x),
  );
  assert.ok(polygon.p.Radius.every((r) => r === 0));
});
