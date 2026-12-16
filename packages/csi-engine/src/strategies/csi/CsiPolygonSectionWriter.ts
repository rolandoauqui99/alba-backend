import type { EtabsClient } from "csi-ts";
import type { ConcreteSection } from "@app-alba/structural-core/concrete/ConcreteFrameModel";
import type { CsiRequestClient } from "../sap2000/Sap2000ModelAdapter.js";

export interface CsiPolygonSectionDefinition {
  name: string;
  material: string;
  section: ConcreteSection;
}
export interface CsiPolygonSectionReport {
  name: string;
  source: "section-designer";
  /** Coordinates read back from the native Section Designer definition. */
  sectionDesignerContour: { x: number; y: number }[];
  properties: {
    A: number;
    AS2: number;
    AS3: number;
    I22: number;
    I33: number;
    J: number;
  };
}

/** Native geometry import: CSI computes all properties from the supplied solid contour. */
export class CsiPolygonSectionWriter {
  constructor(
    private readonly client: EtabsClient,
    private readonly engine: "etabs" | "sap2000" = "etabs",
  ) {}
  async write(
    definitions: readonly CsiPolygonSectionDefinition[],
  ): Promise<CsiPolygonSectionReport[]> {
    if (!definitions.length) return [];
    if (this.engine === "sap2000") return this.writeSapPolygons(definitions);
    const definitionKey =
      "Frame Section Property Definitions - Section Designer";
    const shapeKey = "Section Designer Shapes - Concrete Polygon";
    const keys = new Set(definitions.map((d) => d.name));
    const shapeName = "CAD";
    const definitionRows = definitions.map((d) => ({
      Name: d.name,
      Material: d.material,
      DesignType: "No Check/Design",
      IsDesigned: "No",
      NotSizeType: "None",
      AMod: "1",
      A2Mod: "1",
      A3Mod: "1",
      JMod: "1",
      I2Mod: "1",
      I3Mod: "1",
      MMod: "1",
      WMod: "1",
      Notes: "CAD solid polygon; properties calculated by CSI",
    }));
    const shapeRows = definitions.flatMap((d) => {
      if (!d.section.contour || d.section.contour.length < 3)
        throw new Error(
          `Section Designer ${d.name}: a closed solid CAD contour is required.`,
        );
      return d.section.contour.map((p) => ({
        SectionType: "Frame",
        SectionName: d.name,
        ShapeName: shapeName,
        Material: d.material,
        // Viewed along the frame section: +Y_SD = +local 2,
        // +X_SD = -local 3 (a right-handed section basis).
        X: String(-p.y),
        Y: String(p.x),
        Reinforcing: "No",
        ZOrder: "1",
      }));
    });
    await this.stage(definitionKey, "Name", keys, definitionRows, [
      "Name",
      "Material",
      "DesignType",
    ]);
    await this.stage(shapeKey, "SectionName", keys, shapeRows, [
      "SectionType",
      "SectionName",
      "ShapeName",
      "Material",
      "X",
      "Y",
      "Reinforcing",
    ]);
    const imported = await this.client.databaseTables.applyEditedTables(true);
    if (imported.numFatalErrors || imported.numErrorMsgs)
      throw new Error(
        `Section Designer polygon import failed: ${imported.importLog}`,
      );

    const actual = await this.client.databaseTables.getTableForEditingArray(
      shapeKey,
      "",
    );
    const fields = actual.fieldsKeysIncluded;
    const ix = fields.indexOf("X"),
      iy = fields.indexOf("Y"),
      sectionIndex = fields.indexOf("SectionName");
    if (ix < 0 || iy < 0 || sectionIndex < 0)
      throw new Error(
        "Section Designer polygon readback does not expose vertex coordinates.",
      );
    const reports: CsiPolygonSectionReport[] = [];
    for (const d of definitions) {
      const vertices: { x: number; y: number }[] = [];
      for (let i = 0; i < actual.numberRecords; i++) {
        const row = actual.tableData.slice(
          i * fields.length,
          (i + 1) * fields.length,
        );
        if (row[sectionIndex] === d.name)
          vertices.push({ x: Number(row[iy]), y: -Number(row[ix]) });
      }
      this.verifyContour(d, vertices);
      reports.push(
        await this.report(
          d,
          vertices.map((p) => ({ x: -p.y, y: p.x })),
        ),
      );
    }
    return reports;
  }
  private async writeSapPolygons(
    definitions: readonly CsiPolygonSectionDefinition[],
  ): Promise<CsiPolygonSectionReport[]> {
    // SAP2000 exposes native SDShape setters, unlike the ETABS API.
    const rpc = this.client as CsiRequestClient;
    const reports: CsiPolygonSectionReport[] = [];
    for (const d of definitions) {
      const contour = d.section.contour;
      if (!contour || contour.length < 3)
        throw new Error(
          `Section Designer ${d.name}: a closed solid CAD contour is required.`,
        );
      await this.client.propFrame.setSDSection(d.name, d.material, 0);
      const created = await rpc.requestApi<{ shapeName: string }>(
        "cPropFrameSDShape",
        "SetPolygon",
        {
          Name: d.name,
          ShapeName: "CAD",
          MatProp: d.material,
          SSOverwrite: "",
          NumberPoints: contour.length,
          X: contour.map((p) => -p.y),
          Y: contour.map((p) => p.x),
          Radius: contour.map(() => 0),
          Reinf: false,
        },
      );
      const read = await rpc.requestApi<{ x: number[]; y: number[] }>(
        "cPropFrameSDShape",
        "GetPolygon",
        {
          Name: d.name,
          ShapeName: created.shapeName || "CAD",
        },
      );
      if (!read.x || !read.y || read.x.length !== read.y.length)
        throw new Error(
          `Section Designer ${d.name}: incomplete SAP2000 polygon readback.`,
        );
      this.verifyContour(
        d,
        read.x.map((x, i) => ({ x: read.y[i]!, y: -x })),
      );
      reports.push(
        await this.report(
          d,
          read.x.map((x, i) => ({ x, y: read.y[i]! })),
        ),
      );
    }
    return reports;
  }
  private verifyContour(
    d: CsiPolygonSectionDefinition,
    vertices: { x: number; y: number }[],
  ) {
    const expected = d.section.contour!;
    const near = (a: { x: number; y: number }, b: { x: number; y: number }) =>
      Math.hypot(a.x - b.x, a.y - b.y) <= 1e-7;
    if (
      vertices.length === expected.length + 1 &&
      near(vertices[0]!, vertices.at(-1)!)
    )
      vertices.pop();
    const n = vertices.length;
    const matches =
      n === expected.length &&
      vertices.some((_, start) =>
        [1, -1].some((direction) =>
          expected.every((p, i) =>
            near(p, vertices[(start + direction * i + n) % n]!),
          ),
        ),
      );
    if (!matches)
      throw new Error(
        `Section Designer ${d.name}: imported contour differs from CAD.`,
      );
  }
  private async report(
    d: CsiPolygonSectionDefinition,
    sectionDesignerContour: { x: number; y: number }[],
  ): Promise<CsiPolygonSectionReport> {
    const p = await this.client.propFrame.getSectProps(d.name);
    const properties = {
      A: p.area,
      AS2: p.as2,
      AS3: p.as3,
      I22: p.i22,
      I33: p.i33,
      J: p.torsion,
    };
    if (!Object.values(properties).every((v) => Number.isFinite(v) && v > 0))
      throw new Error(
        `Section Designer ${d.name}: CSI returned invalid geometric properties.`,
      );
    // A and bending inertias must correspond to the very same centroidal axes.
    // Shear areas and J deliberately remain the values calculated by CSI.
    if (d.section.properties)
      for (const k of ["A", "I22", "I33"] as const)
        if (
          Math.abs(properties[k] - d.section.properties[k]) >
          1e-6 * d.section.properties[k]
        )
          throw new Error(
            `Section Designer ${d.name}: ${k} does not match the CAD contour/axes.`,
          );
    return {
      name: d.name,
      source: "section-designer",
      sectionDesignerContour,
      properties,
    };
  }
  private async stage(
    key: string,
    nameField: string,
    replaced: ReadonlySet<string>,
    rows: readonly Record<string, string>[],
    required: readonly string[],
  ) {
    const schema = await this.client.databaseTables.getAllFieldsInTable(key);
    for (const field of required) {
      const i = schema.fieldKey.indexOf(field);
      if (i < 0 || !schema.isImportable[i])
        throw new Error(
          `CSI cannot import Section Designer field ${field} in ${key}.`,
        );
    }
    const table = await this.client.databaseTables.getTableForEditingArray(
      key,
      "",
    );
    const fields = table.fieldsKeysIncluded,
      nameIndex = fields.indexOf(nameField);
    if (required.some((f) => !fields.includes(f)))
      throw new Error(`Incompatible Section Designer editing table: ${key}`);
    const records: string[][] = [];
    for (let i = 0; i < table.numberRecords; i++) {
      const row = table.tableData.slice(
        i * fields.length,
        (i + 1) * fields.length,
      );
      if (!replaced.has(row[nameIndex]!)) records.push(row);
    }
    records.push(...rows.map((row) => fields.map((field) => row[field] ?? "")));
    await this.client.databaseTables.setTableForEditingArray(
      key,
      table.tableVersion,
      fields,
      records.length,
      records.flat(),
    );
  }
}
