import {csiUnitSelection} from './csi/CsiUnitSelection.js';
import type {StructuralUnitSelection} from '@app-alba/structural-core/units/StructuralModelUnits';
import {LegacyCsiWorkflowClient} from './csi/LegacyCsiWorkflowClient.js';
import { ConcreteResultChecks } from "@app-alba/structural-core/concrete/ConcreteResultChecks";
import {
  eMatType,
  eLoadPatternType,
  eDiaphragmOption,
  eConstraintAxis,
  eItemType,
  eItemTypeElm,
  type EtabsClient,
  ConnectedSap2000Client,
} from "csi-ts";
import type { ConcreteAnalysisModel } from "@app-alba/structural-core/concrete/ConcreteAnalysisModel";
import type { CsiRequestClient } from "./sap2000/Sap2000ModelAdapter.js";
import {
  CsiPolygonSectionWriter,
  type CsiPolygonSectionDefinition,
} from "./csi/CsiPolygonSectionWriter.js";
import { CsiSectionOrientationVerifier } from "./csi/CsiSectionOrientationVerifier.js";
import {
  CsiConcreteSectionRegistry,
  type CsiSectionAssignment,
} from "./csi/CsiConcreteSectionRegistry.js";
export interface CsiConcreteModelOptions {
  units:StructuralUnitSelection;
  sectionDefinition?: "general" | "section-designer";
}
/** Concrete elastic frames; independent of the masonry strategy and naming. */
export class CsiConcreteStrategy {
  private readonly client:EtabsClient;
  constructor(
    client: EtabsClient|ConnectedSap2000Client,
    private engine: "etabs" | "sap2000",
    private savePath: string,
    private options: CsiConcreteModelOptions,
  ) {csiUnitSelection(options?.units);this.client=client instanceof ConnectedSap2000Client?new LegacyCsiWorkflowClient(client):client;}
  private async ensureEtabsRigidDiaphragm(name: string): Promise<string> {
    // NewBlank may already define D1. SetDiaphragm creates a definition and
    // returns a nonzero code if that name already exists in ETABS 21.
    const existing = await this.client.diaphragm.getNameList();
    const definedName = (existing.myName ?? []).find(
      (value) => value.toLowerCase() === name.toLowerCase(),
    );
    if (!definedName) await this.client.diaphragm.setDiaphragm(name, false);
    const resolved = definedName ?? name;
    const definition = await this.client.diaphragm.getDiaphragm(resolved);
    if (definition.semiRigid !== false)
      throw new Error(
        `ETABS diaphragm "${resolved}" must be rigid; the existing definition is semi-rigid or could not be verified.`,
      );
    return resolved;
  }
  async createModel(model: ConcreteAnalysisModel) {
    const c = this.client;
    const sectionDefinition = this.options.sectionDefinition ?? "general";
    if (!["general", "section-designer"].includes(sectionDefinition))
      throw new Error(`Invalid sectionDefinition: ${sectionDefinition}`);
    const compatibility = c as EtabsClient & {
      supports?: (api: string, method: string) => boolean;
    };
    if (
      sectionDefinition === "section-designer" &&
      model.frames.some((f) => f.physical.section.type === "polygon") &&
      typeof compatibility.supports === "function"
    ) {
      const required =
        this.engine === "sap2000"
          ? [
              ["cPropFrame", "SetSDSection"],
              ["cPropFrameSDShape", "SetPolygon"],
              ["cPropFrameSDShape", "GetPolygon"],
            ]
          : [
              ["cDatabaseTables", "GetAllFieldsInTable"],
              ["cDatabaseTables", "GetTableForEditingArray"],
              ["cDatabaseTables", "SetTableForEditingArray"],
              ["cDatabaseTables", "ApplyEditedTables"],
            ];
      for (const [api, method] of required)
        if (!compatibility.supports(api!, method!))
          throw new Error(
            `${this.engine} does not expose ${api}.${method}, required for section-designer. Select general explicitly or use a compatible version.`,
          );
    }
    if (!this.savePath.trim()) throw new Error("A model save path is required");
    await c.sapModel.initializeNewModel(csiUnitSelection(this.options.units));
    await c.file.newBlank();
    await c.sapModel.setPresentUnits(csiUnitSelection(this.options.units));
    if (this.engine === "etabs") {
      const zs = [...new Set(model.nodes.map((n) => n.position.z))].sort(
        (a, b) => a - b,
      );
      const base = zs.shift()!;
      let last = base;
      const hs = zs.map((z) => {
        const h = z - last;
        last = z;
        return h;
      });
      if (zs.length)
        await c.story.setStories_2(
          base,
          zs.length,
          zs.map((_, i) => `Level${i + 1}`),
          hs,
          zs.map(() => false),
          zs.map(() => ""),
          zs.map(() => false),
          zs.map(() => 0),
          zs.map(() => -1),
        );
    }
    const materials = new Map<string, string>(),
      sections = new Map<string, string>(),
      points = new Map<string, string>(),
      frames = new Map<string, string>();
    const nativePolygons: CsiPolygonSectionDefinition[] = [];
    const registry = new CsiConcreteSectionRegistry(sectionDefinition);
    const sectionAssignments = new Map<string, CsiSectionAssignment>();
    const reversedFrames = new Set<string>();
    for (const f of model.frames) {
      const m = f.physical.material,
        mkey = JSON.stringify([
          m.fc,
          m.elasticModulus,
          m.poissonRatio,
          m.unitWeight,
        ]);
      if (!materials.has(mkey)) {
        const name = `Concrete${materials.size + 1}`;
        await c.propMaterial.setMaterial(name, eMatType.Concrete);
        await c.propMaterial.setMPIsotropic(
          name,
          m.elasticModulus,
          m.poissonRatio,
          0,
        );
        await c.propMaterial.setOConcrete(
          name,
          m.fc,
          false,
          1,
          1,
          0,
          0.002,
          0.0035,
        );
        await c.propMaterial.setWeightAndMass(name, 1, m.unitWeight);
        materials.set(mkey, name);
      }
      const assignment = registry.assign(f.physical.section, m);
      sectionAssignments.set(f.id, assignment);
      const s = assignment.section,
        key = assignment.name;
      if (!sections.has(key)) {
        const name = assignment.name;
        if (s.type === "polygon" && sectionDefinition === "section-designer")
          nativePolygons.push({
            name,
            material: materials.get(mkey)!,
            section: s,
          });
        else if (s.type === "polygon" || s.type === "general") {
          const p = s.properties!;
          const y = s.contour
              ? Math.max(...s.contour.map((v) => Math.abs(v.y)))
              : s.width / 2,
            x = s.contour
              ? Math.max(...s.contour.map((v) => Math.abs(v.x)))
              : s.depth / 2;
          await c.propFrame.setGeneral(
            name,
            materials.get(mkey)!,
            s.depth,
            s.width,
            p.A,
            p.AS2,
            p.AS3,
            p.J,
            p.I22,
            p.I33,
            p.I22 / y,
            p.I33 / x,
            0,
            0,
            Math.sqrt(p.I22 / p.A),
            Math.sqrt(p.I33 / p.A),
            -1,
            "CAD polygon, principal axes; elastic analysis only",
          );
        } else
          await c.propFrame.setRectangle(
            name,
            materials.get(mkey)!,
            s.depth,
            s.width,
          );
        sections.set(key, name);
      }
    }
    const sectionProperties = await new CsiPolygonSectionWriter(
      c,
      this.engine,
    ).write(nativePolygons);
    const masters = new Set(model.diaphragms.map((d) => d.master));
    // CSI creates its own diaphragm reference. Exporting our solver's auxiliary
    // master can auto-mesh a coincident beam and introduce false restraints.
    for (const lc of model.cases)
      if (lc.loads.some((load) => masters.has(load.nodeId)))
        throw new Error(
          `Case ${lc.id}: assign diaphragm loads to physical nodes, not an auxiliary master.`,
        );
    for (const n of model.nodes) {
      if (masters.has(n.id)) continue;
      const r = await c.pointObj.addCartesian(
        n.position.x,
        n.position.y,
        n.position.z,
        n.id,
        "Global",
        true,
      );
      points.set(n.id, r.name);
      const s = model.supports.find((s) => s.nodeId === n.id);
      await c.pointObj.setRestraint(
        r.name,
        s ? s.restraint : [false, false, false, false, false, false],
      );
    }
    for (const f of model.frames) {
      const assignment = sectionAssignments.get(f.id)!;
      const p = f.physical,
        r = await c.frameObj.addByPoint(
          points.get(f.nodeI)!,
          points.get(f.nodeJ)!,
          assignment.name,
          f.id,
        );
      frames.set(f.id, r.name);
      if (f.jointOffsets || assignment.mirror2) {
        // ETABS may reverse I/J to enforce its default frame orientation.
        // Offsets must follow the native joint order, not AddByPoint input order.
        const ends = await c.frameObj.getPoints(r.name);
        const inputI = points.get(f.nodeI)!,
          inputJ = points.get(f.nodeJ)!;
        const reverse = ends.point1 === inputJ && ends.point2 === inputI;
        if (!reverse && (ends.point1 !== inputI || ends.point2 !== inputJ))
          throw new Error(
            `Native frame connectivity changed unexpectedly for ${f.id}`,
          );
        if (reverse) reversedFrames.add(f.id);
        const offsets = f.jointOffsets ?? {
          i: { x: 0, y: 0, z: 0 },
          j: { x: 0, y: 0, z: 0 },
        };
        const i = reverse ? offsets.j : offsets.i,
          j = reverse ? offsets.i : offsets.j;
        await c.frameObj.setInsertionPoint(
          r.name,
          10,
          assignment.mirror2,
          true,
          [i.x, i.y, i.z],
          [j.x, j.y, j.z],
          "Global",
        );
        const actual = await c.frameObj.getInsertionPoint(r.name);
        if (
          actual.cardinalPoint !== 10 ||
          actual.mirror2 !== assignment.mirror2 ||
          !actual.stiffTransform ||
          actual.cSys.toLowerCase() !== "global" ||
          actual.offset1.length !== 3 ||
          actual.offset2.length !== 3 ||
          !actual.offset1.every(
            (v, index) => Math.abs(v - [i.x, i.y, i.z][index]!) < 1e-7,
          ) ||
          !actual.offset2.every(
            (v, index) => Math.abs(v - [j.x, j.y, j.z][index]!) < 1e-7,
          )
        )
          throw new Error(
            `Native joint-offset assignment was not preserved for ${f.id}`,
          );
      }
      await c.frameObj.setLocalAxes(
        r.name,
        p.rotationDegrees + assignment.rotationAdjustment,
      );
      if (
        sectionDefinition === "section-designer" &&
        p.section.type === "polygon" &&
        p.role === "column" &&
        p.sectionContour
      ) {
        const report = sectionProperties.find(
          (s) => s.name === assignment.name,
        );
        if (!report)
          throw new Error(
            `Missing native Section Designer definition for ${f.id}`,
          );
        const joint = model.nodes.find((n) => n.id === f.nodeI)!.position;
        const center = {
          x: joint.x + (f.jointOffsets?.i.x ?? 0),
          y: joint.y + (f.jointOffsets?.i.y ?? 0),
        };
        await new CsiSectionOrientationVerifier(c).verifyColumn(
          r.name,
          center,
          p.sectionContour,
          report.sectionDesignerContour,
          assignment.mirror2,
        );
      }
      await c.frameObj.setEndLengthOffset(r.name, false, 0, 0, 0);
      const k = p.modifiers;
      await c.frameObj.setModifiers(r.name, [
        k.A!,
        assignment.swapAxes ? k.AS3! : k.AS2!,
        assignment.swapAxes ? k.AS2! : k.AS3!,
        k.J!,
        assignment.swapAxes ? k.I33! : k.I22!,
        assignment.swapAxes ? k.I22! : k.I33!,
        1,
        1,
      ]);
    }
    for (const d of model.diaphragms) {
      if (this.engine === "sap2000") {
        await c.constraint.setDiaphragm(d.id, eConstraintAxis.Z, "Global");
        for (const id of d.nodes)
          await (c as CsiRequestClient).requestApi(
            "cPointObj",
            "SetConstraint",
            {
              Name: points.get(id)!,
              ConstraintName: d.id,
              ItemType: eItemType.Objects,
              Replace: false,
            },
          );
      } else {
        const diaphragmName = await this.ensureEtabsRigidDiaphragm(d.id);
        for (const id of d.nodes)
          await c.pointObj.setDiaphragm(
            points.get(id)!,
            eDiaphragmOption.DefinedDiaphragm,
            diaphragmName,
          );
      }
    }
    for (const loadCase of model.cases) {
      await c.loadPatterns.add(loadCase.id, eLoadPatternType.Other, 0, false);
      await c.loadCases.staticLinear.setCase(loadCase.id);
      await c.loadCases.staticLinear.setLoads(
        loadCase.id,
        1,
        ["Load"],
        [loadCase.id],
        [1],
      );
      for (const l of loadCase.loads)
        await c.pointObj.setLoadForce(
          points.get(l.nodeId)!,
          loadCase.id,
          l.values,
          false,
          "Global",
        );
      for (const l of loadCase.uniform)
        for (let i = 0; i < 3; i++)
          if (l.global[i] !== 0)
            await c.frameObj.setLoadDistributed(
              frames.get(l.frameId)!,
              loadCase.id,
              1,
              i + 4,
              0,
              1,
              l.global[i]!,
              l.global[i]!,
              "Global",
              true,
              false,
            );
    }
    await c.file.save(this.savePath);
    await c.view.refreshView(0, true);
    return {
      points,
      frames,
      sectionDefinition,
      sectionProperties,
      sectionAssignments: model.frames.map((f) => ({
        frame: f.id,
        section: sectionAssignments.get(f.id)!.name,
        rotationDegrees:
          f.physical.rotationDegrees +
          sectionAssignments.get(f.id)!.rotationAdjustment,
        mirror2: sectionAssignments.get(f.id)!.mirror2,
        jointOffsets: f.jointOffsets,
        nativeReversed: reversedFrames.has(f.id),
      })),
    };
  }
  async analyze(model: ConcreteAnalysisModel) {
    if (!model.cases.length) throw new Error("At least one case required");
    const names = await this.createModel(model),
      c = this.client;
    await c.analyze.setRunCaseFlag("", false, true);
    for (const lc of model.cases) await c.analyze.setRunCaseFlag(lc.id, true);
    await c.analyze.runAnalysis();
    const status = await c.analyze.getCaseStatus();
    for (const lc of model.cases) {
      const i = status.caseName.indexOf(lc.id);
      if (i < 0 || status.status[i] !== 4)
        throw new Error(`Case did not finish: ${lc.id}`);
    }
    await c.sapModel.setPresentUnits(csiUnitSelection(this.options.units));
    const cases = [];
    for (const lc of model.cases) {
      await c.analysisResultsSetup.deselectAllCasesAndCombosForOutput();
      await c.analysisResultsSetup.setCaseSelectedForOutput(lc.id, true);
      const frames = [];
      for (const f of model.frames) {
        const r = await c.analysisResults.frameForce(
          names.frames.get(f.id)!,
          eItemTypeElm.ObjectElm,
        );
        const stations = r.loadCase.flatMap((id, i) =>
          id === lc.id
            ? [
                {
                  station: r.objSta[i],
                  P: r.p[i],
                  V2: r.v2[i],
                  V3: r.v3[i],
                  T: r.t[i],
                  M2: r.m2[i],
                  M3: r.m3[i],
                },
              ]
            : [],
        );
        if (
          !stations.length ||
          stations.some((s) =>
            Object.values(s).some((v) => !Number.isFinite(v)),
          )
        )
          throw new Error(`Missing frame results ${f.id}/${lc.id}`);
        frames.push({ id: f.id, physicalId: f.physical.id, stations });
      }
      const nodes: { id: string; displacements: number[] }[] = [];
      for (const n of model.nodes) {
        if (!names.points.has(n.id)) continue;
        const r = await c.analysisResults.jointDispl(
            names.points.get(n.id)!,
            eItemTypeElm.ObjectElm,
          ),
          i = r.loadCase.indexOf(lc.id);
        const displacements = [
          r.u1[i]!,
          r.u2[i]!,
          r.u3[i]!,
          r.r1[i]!,
          r.r2[i]!,
          r.r3[i]!,
        ];
        if (i < 0 || !displacements.every(Number.isFinite))
          throw new Error(`Missing displacements ${n.id}`);
        nodes.push({ id: n.id, displacements });
      }
      for (const d of model.diaphragms) {
        const actual = nodes.find((n) => n.id === d.nodes[0]);
        if (!actual)
          throw new Error(`Missing physical diaphragm node for ${d.id}`);
        const p = model.nodes.find((n) => n.id === actual.id)!.position;
        const master = model.nodes.find((n) => n.id === d.master)!.position;
        const u = actual.displacements;
        nodes.push({
          id: d.master,
          displacements: [
            u[0]! - (master.y - p.y) * u[5]!,
            u[1]! + (master.x - p.x) * u[5]!,
            0,
            0,
            0,
            u[5]!,
          ],
        });
      }
      const reactions = [];
      for (const support of model.supports) {
        const r = await c.analysisResults.jointReact(
            names.points.get(support.nodeId)!,
            eItemTypeElm.ObjectElm,
          ),
          i = r.loadCase.indexOf(lc.id);
        if (i < 0) throw new Error(`Missing reactions ${support.nodeId}`);
        reactions.push({
          nodeId: support.nodeId,
          values: [r.f1[i]!, r.f2[i]!, r.f3[i]!, r.m1[i]!, r.m2[i]!, r.m3[i]!],
        });
      }
      const equilibrium = new ConcreteResultChecks().equilibrium(
        model,
        lc.id,
        reactions,
      );
      cases.push({ id: lc.id, equilibrium, frames, nodes, reactions });
    }
    return {
      engine: this.engine,
      
      sectionDefinition: names.sectionDefinition,
      sectionProperties: names.sectionProperties,
      sectionAssignments: names.sectionAssignments,
      cases,
    };
  }
}
