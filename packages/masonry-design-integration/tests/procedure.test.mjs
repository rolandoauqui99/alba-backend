import test from "node:test";
import assert from "node:assert/strict";
import { createMasonryDesignInUnits, defaultDesignConfiguration, rneDesignParameters, RneE070RulesAdapter } from "../dist/index.js";

const UNITS = { force: "kN", length: "mm" };
const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${a} != ${b}`);
const context = { story: 1, position: "edge", wallLength: 4000, largestPanel: 2500, columnCount: 3, vmCurrent: 120, vmFirst: 120, cracked: true,
  gravity: { direct: 0, leftPanel: 20, rightPanel: 40, transverseTributary: 5 } };

test("a column's procedure is worked with the values its design was verified with", async () => {
  const configuration = defaultDesignConfiguration(UNITS), result = await createMasonryDesignInUnits(UNITS).design(configuration);
  const solution = result.alternatives[0];
  assert.ok(solution, "a design to work out");
  const rules = new RneE070RulesAdapter(rneDesignParameters(UNITS));
  const point = configuration.demands.points[0];
  const procedure = rules.procedure(configuration, solution.section, solution.reinforcement,
    [{ caseId: point.caseId, wallGravity: 60, ultimateShear: 150, ultimateMoment: 600000, context }]);
  assert.equal(procedure.kind, "column");
  assert.equal(procedure.caseId, point.caseId);
  const v = procedure.values;
  // T, C and Vc are those the design took; Table 11's M and F, from Mu, Vm, h and L.
  close(v.T, point.tension);
  close(v.C, point.compression);
  if (procedure.regime === "cracked") {
    close(v.Vc, Math.abs(point.shear));
    close(v.M, 600000 - 0.5 * 120 * configuration.demands.element.length);
    close(v.F, v.M / 4000);
  } else close(v.F, 600000 / 4000);
  close(v.Pc, 30);
  close(v.Pt, 5);
  // As required and As placed are those of the design's check of the vertical steel: required as its demand, placed as its capacity.
  const steel = solution.verification.checks.find((check) => check.id === `column.steel.${point.caseId}`);
  assert.ok(steel, "the check of the vertical steel");
  close(v.AsReq, steel.demand);
  close(v.As, steel.capacity);
  assert.ok(v.Ac > v.An && v.An > 0);
});

test("no procedure without the bases of the design's cases", async () => {
  const configuration = defaultDesignConfiguration(UNITS), result = await createMasonryDesignInUnits(UNITS).design(configuration);
  const solution = result.alternatives[0];
  const rules = new RneE070RulesAdapter(rneDesignParameters(UNITS));
  assert.equal(rules.procedure(configuration, solution.section, solution.reinforcement, []), undefined);
});
