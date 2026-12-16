import test from "node:test";
import assert from "node:assert/strict";
import { concreteFixture } from "./concrete-fixture.mjs";
import { CsiConcreteStrategy } from "@app-alba/csi-engine";
const model = concreteFixture();
test("ETABS rejects an existing semi-rigid diaphragm instead of silently changing it", async () => {
  const calls = [];
  const group = (name) =>
    new Proxy(
      {},
      {
        get:
          (_, method) =>
          async (...args) => {
            calls.push({ name, method, args });
            if (method === "addCartesian" || method === "addByPoint")
              return { name: args[3] };
            if (name === "diaphragm" && method === "getNameList")
              return { myName: ["D1"] };
            if (name === "diaphragm" && method === "getDiaphragm")
              return { semiRigid: true };
          },
      },
    );
  const client = new Proxy({}, { get: (_, name) => group(name) });
  await assert.rejects(
    new CsiConcreteStrategy(
      client,
      "etabs",
      "C:/temporary/concrete.edb",
      { units: { force: "tf", length: "m" } },
    ).createModel(model),
    /ETABS diaphragm "D1" must be rigid/,
  );
  assert.equal(
    calls.filter((c) => c.name === "diaphragm" && c.method === "setDiaphragm")
      .length,
    0,
  );
  assert.equal(
    calls.filter((c) => c.name === "pointObj" && c.method === "setDiaphragm")
      .length,
    0,
  );
});
for (const engine of ["etabs", "sap2000"])
  test(`concrete ${engine} writes frames, supports and loads without masonry arms`, async () => {
    const calls = [];
    const group = (name) =>
      new Proxy(
        {},
        {
          get:
            (_, method) =>
            async (...args) => {
              calls.push({ name, method, args });
              if (name === "diaphragm" && method === "getNameList")
                return { numberNames: 1, myName: ["D1"] };
              if (name === "diaphragm" && method === "getDiaphragm")
                return { semiRigid: false };
              if (method === "addCartesian") return { name: args[3] };
              if (method === "addByPoint") return { name: args[3] };
              return undefined;
            },
        },
      );
    const client = new Proxy(
      {},
      {
        get: (_, name) =>
          name === "loadCases"
            ? { staticLinear: group("staticLinear") }
            : name === "requestApi"
              ? async (...args) => {
                  calls.push({ name: "requestApi", method: args[1], args });
                }
              : group(name),
      },
    );
    await new CsiConcreteStrategy(
      client,
      engine,
      "C:/temporary/concrete.edb",
      { units: { force: "tf", length: "m" } },
    ).createModel(model);
    assert.equal(calls.filter((c) => c.method === "addByPoint").length, 16);
    const masters = new Set(model.diaphragms.map((d) => d.master));
    assert.ok(
      calls
        .filter((c) => c.method === "addCartesian")
        .every((c) => !masters.has(c.args[3])),
      "auxiliary diaphragm masters must never become physical joints or artificial supports in CSI",
    );
    assert.equal(
      calls.filter((c) => c.method === "addCartesian").length,
      model.nodes.length - masters.size,
    );
    assert.equal(calls.filter((c) => c.method === "setMaterial").length, 1);
    assert.equal(calls.filter((c) => c.method === "setRectangle").length, 2);
    if (engine === "etabs") {
      const definitions = calls.filter(
        (c) => c.name === "diaphragm" && c.method === "setDiaphragm",
      );
      assert.deepEqual(
        definitions.map((c) => c.args),
        [["D2", false]],
      );
      const assignments = calls.filter(
        (c) => c.name === "pointObj" && c.method === "setDiaphragm",
      );
      assert.ok(assignments.some((c) => c.args[2] === "D1"));
      assert.ok(assignments.some((c) => c.args[2] === "D2"));
    }
    assert.ok(
      calls
        .filter((c) => c.method === "setEndLengthOffset")
        .every(
          (c) =>
            JSON.stringify(c.args.slice(1)) ===
            JSON.stringify([false, 0, 0, 0]),
        ),
    );
    assert.ok(
      calls
        .filter((c) => c.method === "setModifiers")
        .every((c) => c.args[1].every((v) => v <= 1)),
    );
    assert.ok(calls.some((c) => c.method === "setLoadDistributed"));
    assert.equal(
      calls.filter((c) => c.method === "add" && c.name === "loadPatterns")
        .length,
      2,
    );
    assert.ok(
      calls
        .filter((c) => c.method === "add" && c.name === "loadPatterns")
        .every((c) => c.args[2] === 0),
    );
    const sx = calls.filter(
      (c) => c.method === "setLoadForce" && c.args[1] === "SX",
    );
    assert.equal(
      sx.reduce((sum, c) => sum + c.args[2][0], 0),
      15,
    );
    assert.ok(sx.every((c) => !String(c.args[0]).startsWith("D:")));
  });


test('CSI units are selected explicitly at the boundary, never inferred from the concrete numerical model',async()=>{
 const {csiUnitSelection}=await import('../../csi-engine/dist/strategies/csi/CsiUnitSelection.js');
 const {eUnits}=await import('csi-ts');
 assert.equal(csiUnitSelection({force:'N',length:'mm'}),eUnits.N_mm_C);
 assert.equal(csiUnitSelection({force:'kN',length:'m'}),eUnits.kN_m_C);
 assert.equal(csiUnitSelection({force:'tf',length:'m'}),eUnits.Ton_m_C);
 assert.throws(()=>new CsiConcreteStrategy({},'etabs','unused.edb',{}),/explicit units/);
 assert.equal('units' in model,false);
});
