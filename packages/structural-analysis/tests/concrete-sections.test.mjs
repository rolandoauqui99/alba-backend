import test from "node:test";
import assert from "node:assert/strict";
import { units } from "@app-alba/engineering-units";
import { EtabsClient } from "csi-ts";
import {
  Etabs3DStaticStrategy,
  SpatialWideColumnModelAssembler,
} from "../dist/index.js";
import { EtabsConcreteSectionWriter } from "../dist/strategies/etabs/EtabsConcreteSectionWriter.js";
import { spatialSampleInput } from "./fixture.mjs";

test("175 kgf/cm2 converts to the exact ETABS kN/m2 strength", () => {
  assert.equal(units.convert(175, "kgf/cm2", "kPa"), 17161.6375);
});

test("missing f_c or conflicting concrete properties abort before modifying ETABS", async () => {
  for (const invalid of ["missing-fc", "different-material"]) {
    const input = spatialSampleInput();
    if (invalid === "missing-fc")
      input.lintels = input.lintels.map((lintel) => ({
        ...lintel,
        material: { ...lintel.material, compressiveStrength: undefined },
      }));
    else
      input.solera = {
        width: 0.13,
        depth: 0.2,
        material: { ...input.lintels[0].material, compressiveStrength: 21000 },
      };
    const model = new SpatialWideColumnModelAssembler().assemble(input);
    const calls = [];
    const client = new EtabsClient({
      request: async (message) => {
        calls.push(message);
      },
    });
    await assert.rejects(
      new Etabs3DStaticStrategy(client).analyze(model),
      /compressiveStrength|same concrete/,
    );
    assert.deepEqual(calls, []);
  }
});

test("native rectangles get Beam for soleras and Column for dinteles and verify the type", async () => {
  const calls = [];
  const client = {
    propMaterial: {
      getNameList: async () => ({ myName: ["ACERO_EXISTENTE"] }),
    },
    propRebar: { getNameList: async () => ({ myName: ["#3", "#4"] }) },
    propFrame: {
      setRectangle: async (...args) => {
        calls.push(["rectangle", ...args]);
      },
      setRebarBeam: async (...args) => {
        calls.push(["beam", ...args]);
      },
      setRebarColumn: async (...args) => {
        calls.push(["column", ...args]);
      },
      getTypeRebar: async (name) => ({ myType: name === "SOLERA" ? 2 : 1 }),
    },
  };
  const writer = new EtabsConcreteSectionWriter(client);
  await writer.define("SOLERA", "CONCRETO", 0.13, 0.2, 3, "", "beam");
  await writer.define("DINTEL", "CONCRETO", 0.13, 0.3, 4, "", "column");
  assert.deepEqual(
    calls
      .filter((call) => call[0] === "rectangle")
      .map((call) => call.slice(1, 5)),
    [
      ["SOLERA", "CONCRETO", 0.2, 0.13],
      ["DINTEL", "CONCRETO", 0.3, 0.13],
    ],
  );
  assert.equal(calls.filter((call) => call[0] === "beam").length, 1);
  assert.equal(calls.filter((call) => call[0] === "column").length, 1);
  client.propFrame.getTypeRebar = async () => ({ myType: 0 });
  await assert.rejects(
    writer.define("SOLERA", "CONCRETO", 0.13, 0.2, 3, "", "beam"),
    /did not assign beam/,
  );
});
