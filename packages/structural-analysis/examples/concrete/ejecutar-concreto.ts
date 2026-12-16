import { AutoCadAnalysisGeometry } from '@app-alba/autocad-client/analysis';
import { resolve } from "node:path";
import { AutoCad } from '@app-alba/autocad-client';
import { ByLayer } from '@app-alba/analysis-core';
import {
  ConcreteProjectWorkflow,
  type ConcreteProjectOptions,
} from "../../dist/concrete/ConcreteProjectWorkflow.js";

// Reads geometry exclusively from the active AutoCAD/Civil 3D drawing.
// --engine=etabs / --engine=sap2000 creates a NEW model in the connected application.
const argument = (name: string, fallback: string) =>
  process.argv.find((x) => x.startsWith(`--${name}=`))?.split("=")[1] ??
  fallback;
const engine = argument("engine", "opensees");
const mode = argument("mode", "analyze");
// Edit these source layers for your drawing.
const columnLayer = "COLUMN";
const beamLayers = ["BEAMX", "BEAMY"];
if (
  !["opensees", "etabs", "sap2000"].includes(engine) ||
  !["prepare", "model", "analyze"].includes(mode)
)
  throw new Error("Invalid engine/mode");

const project: ConcreteProjectOptions = {
  unitContext:{force:"tf",length:"m"},
  engine: engine as ConcreteProjectOptions["engine"],
  mode: mode as ConcreteProjectOptions["mode"],
  placement: { origin: { x: 0, y: 0, z: 0 } },
  csi: { sectionDefinition: "section-designer" },
  outputDirectory: argument(
    "output",
    resolve(
      process.env.INIT_CWD ?? process.cwd(),
      "artifacts/concrete-example",
    ),
  ),
  properties: {
    materials: {
      C210: {
        type: "concrete",
        fc: 2100,
        elasticModulus: 2_000_000,
        poissonRatio: 0.2,
        unitWeight: 2.4,
      },
    },
    assignments: [
      {
        id: "columns",
        priority: 0,
        select: { role: "column" },
        sectionSource: "cad",
        material: "C210",
      },
      {
        id: "beams",
        priority: 0,
        select: { role: "beam" },
        sectionSource: "cad",
        material: "C210",
        depth: 0.5,
      },
      {
        id: "upper-beams",
        priority: 10,
        select: { role: "beam", levels: ["N2"] },
        modifiers: { I22: 0.7, I33: 0.7 },
      },
    ],
    tolerance: 1e-6,
  },
  levels: [
    {
      id: "N1",
      bottom: 0,
      top: 3,
      columns: { selector: new ByLayer(columnLayer), layer: columnLayer },
      beams: beamLayers.map((layer) => ({
        selector: new ByLayer(layer),
        layer,
      })),
      missingTagPolicy: "handle",
      beamEndSnapDistance: 0.3,
      beamConnection: "rigid-offsets",
    },
    {
      id: "N2",
      bottom: 3,
      top: 6,
      columns: { selector: new ByLayer(columnLayer), layer: columnLayer },
      beams: beamLayers.map((layer) => ({
        selector: new ByLayer(layer),
        layer,
      })),
      missingTagPolicy: "handle",
      beamEndSnapDistance: 0.3,
      beamConnection: "rigid-offsets",
    },
  ],
  analysis: {
    supports: [
      {
        select: { elevation: 0 },
        restraint: [true, true, true, true, true, true],
      },
    ],
    diaphragms: [
      { id: "D1", elevation: 3 },
      { id: "D2", elevation: 6 },
    ],
    cases: [
      {
        id: "G",
        selfWeight: true,
        // Define project loads using actual tags or BEAM:<handle>.
        uniform: [],
      },
      {
        id: "SX",
        nodal: [
          {
            select: { elevation: 3 },
            values: [5, 0, 0, 0, 0, 0],
            distribution: "total",
          },
          {
            select: { elevation: 6 },
            values: [10, 0, 0, 0, 0, 0],
            distribution: "total",
          },
        ],
      },
    ],
  },
};

const workflow = new ConcreteProjectWorkflow();
const cad = new AutoCad();
try {
  await cad.connect();
  const session = await cad.currentDocument();
  console.log(`CAD: ${(await session.documents.current()).name}`);
  const output = await workflow.run(new AutoCadAnalysisGeometry(session), project);
  console.log(
    `Concrete: ${output.model.frames.length} frames. ${project.outputDirectory}`,
  );
} finally {
  await cad.close();
}
