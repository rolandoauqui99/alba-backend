import {
  AutoCad, APoint,
  type AutoCadObject, type CadSession, type LayerDefinition,
} from "@app-alba/autocad-client";

// CADRUN -> select this file. Drawing units are interpreted as metres for this
// demo; existing drawing units are not changed. Reruns add another copy.
const configuration = {
  origin: { x: 40, y: 0 },
  axesX: [0, 4, 8, 12], axesY: [0, 5, 10],
  columnSide: 0.40, beamWidth: 0.25,
};

// Reuse the same layer objects across drawing, hatches and selection services.
const layers = {
  axes: { name: "CADRUN_DEMO_EJES", color: "#8996A8" },
  columns: { name: "CADRUN_DEMO_COLUMNAS", color: "#FFBD59" },
  beams: { name: "CADRUN_DEMO_VIGAS", color: "#4CB8F5" },
  slab: { name: "CADRUN_DEMO_LOSA", color: "#60758A" },
  opening: { name: "CADRUN_DEMO_HUECO", color: "#FF6680" },
  dimensions: { name: "CADRUN_DEMO_COTAS", color: "#65E0B0" },
  labels: { name: "CADRUN_DEMO_TEXTOS", color: "#E7EDF6" },
} satisfies Record<string, LayerDefinition>;

interface MemberRecord {
  handle: string;
  tag: string;
  role: "column" | "beam";
  length?: number;
}

class StructuralPlanDemo {
  private readonly members: MemberRecord[] = [];
  private readonly runId = new Date().toISOString();
  private slabHandle = "";
  private openingHandle = "";

  private readonly session: CadSession;
  private readonly options: typeof configuration;

  constructor(session: CadSession, options: typeof configuration) {
    this.session = session;
    this.options = options;
  }

  private point(x: number, y: number): APoint {
    return new APoint(this.options.origin.x + x, this.options.origin.y + y, 0);
  }

  private async rectangle(x: number, y: number, width: number, height: number, layer: LayerDefinition): Promise<string> {
    const entity = await this.session.model.addPolyline([
      this.point(x, y), this.point(x + width, y),
      this.point(x + width, y + height), this.point(x, y + height),
    ], true);
    await entity.setLayer(layer);
    return entity.get<string>("Handle");
  }

  private async text(content: string, x: number, y: number, height = 0.18): Promise<void> {
    await this.session.drawing.text(this.point(x, y), height, content, {
      layer: layers.labels, alignment: "middle-center",
    });
  }

  private async record(member: MemberRecord, dimensions: Record<string, number>): Promise<void> {
    this.members.push(member);
    await this.session.metadata.setRecord(member.handle, "CADRUN_DEMO", {
      runId: this.runId, tag: member.tag, role: member.role, units: "m", dimensions,
    });
  }

  async draw(): Promise<void> {
    await this.session.doc.call("Activate");
    await this.session.doc.set({ ActiveSpace: 1 }); // acModelSpace
    const collection = await this.session.doc.get<AutoCadObject>("Layers");
    for (const layer of Object.values(layers)) {
      await this.session.layers.create(layer);
      const item = await collection.call<AutoCadObject>("Item", layer.name);
      await item.set({ Freeze: false, LayerOn: true });
    }

    console.log("1/5 - Losa, contorno interior y hatch con hueco.");
    this.slabHandle = await this.rectangle(0, 0, 12, 10, layers.slab);
    this.openingHandle = await this.rectangle(5, 1.5, 2, 2, layers.opening);
    await this.session.entities.create({
      kind: "hatch", layer: layers.slab, pattern: "ANSI31",
      scale: 0.08, angle: Math.PI / 4, associative: true,
      loops: [
        { kind: "outer", handles: [this.slabHandle] },
        { kind: "hole", handles: [this.openingHandle] },
      ],
    });
    await this.session.metadata.setRecord(this.slabHandle, "CADRUN_DEMO", {
      runId: this.runId, role: "slab", openings: [this.openingHandle], units: "m",
    });
    await this.text("HUECO", 6, 2.65, 0.21);
    await this.text("2.00 x 2.00", 6, 2.25);

    console.log("2/5 - Vigas y columnas con etiquetas y metadata.");
    await this.drawMembers();
    console.log("3/5 - Ejes y cotas reales de AutoCAD.");
    await this.drawAxesAndDimensions();
    console.log("4/5 - Lectura geometrica y cuadro de resultados.");
    await this.drawReport();
    await this.text("PLANTA ESTRUCTURAL - DEMOSTRACION CADRUN", 6, 12.3, 0.30);
    await this.text("API: geometria + capas + hatch + cotas + metadata + consultas", 6, 11.7, 0.16);
    await this.text("ESQUEMA ILUSTRATIVO / SIN ANALISIS ESTRUCTURAL", 6, -3.0, 0.17);
    console.log("5/5 - Regeneracion. El resultado queda visible en Model.");
    await this.session.doc.call("Regen", 1);
  }

  private async drawMembers(): Promise<void> {
    const { axesX, axesY, columnSide: side, beamWidth: width } = this.options;
    let beamNumber = 0;
    for (const y of axesY) {
      for (let i = 0; i < axesX.length - 1; i++) {
        const start = axesX[i]! + side / 2;
        const length = axesX[i + 1]! - axesX[i]! - side;
        const handle = await this.rectangle(start, y - width / 2, length, width, layers.beams);
        const tag = "VX" + (++beamNumber);
        await this.record({ handle, tag, role: "beam", length }, { width, length });
        await this.text(tag, start + length / 2, y + 0.28, 0.14);
      }
    }
    beamNumber = 0;
    for (const x of axesX) {
      for (let i = 0; i < axesY.length - 1; i++) {
        const start = axesY[i]! + side / 2;
        const length = axesY[i + 1]! - axesY[i]! - side;
        const handle = await this.rectangle(x - width / 2, start, width, length, layers.beams);
        const tag = "VY" + (++beamNumber);
        await this.record({ handle, tag, role: "beam", length }, { width, length });
        await this.text(tag, x + 0.4, start + length / 2, 0.14);
      }
    }
    let columnNumber = 0;
    for (const y of axesY) {
      for (const x of axesX) {
        const tag = "C" + String(++columnNumber).padStart(2, "0");
        const handle = await this.rectangle(x - side / 2, y - side / 2, side, side, layers.columns);
        await this.session.entities.create({
          kind: "hatch", layer: layers.columns, pattern: "SOLID", associative: true,
          loops: [{ kind: "outer", handles: [handle] }],
        });
        await this.record({ handle, tag, role: "column" }, { width: side, depth: side });
        await this.text(tag, x + 0.45, y - 0.35, 0.14);
      }
    }
  }

  private async drawAxesAndDimensions(): Promise<void> {
    for (const [i, x] of this.options.axesX.entries()) {
      const line = await this.session.model.addLine(this.point(x, -1), this.point(x, 10.8));
      await line.setLayer(layers.axes);
      const circle = await this.session.model.addCircle(this.point(x, 10.9), 0.25);
      await circle.setLayer(layers.axes);
      await this.text(String(i + 1), x, 10.9, 0.22);
      if (i > 0) await this.dimension(this.options.axesX[i - 1]!, 0, x, 0, x - 2, -1.05);
    }
    for (const [i, y] of this.options.axesY.entries()) {
      const line = await this.session.model.addLine(this.point(-1, y), this.point(12.8, y));
      await line.setLayer(layers.axes);
      const circle = await this.session.model.addCircle(this.point(-1, y), 0.25);
      await circle.setLayer(layers.axes);
      await this.text(String.fromCharCode(65 + i), -1, y, 0.22);
      if (i > 0) await this.dimension(0, this.options.axesY[i - 1]!, 0, y, -1.8, y - 2.5);
    }
    await this.dimension(0, 0, 12, 0, 6, -2.0);
    await this.dimension(0, 0, 0, 10, -2.7, 5);
  }

  private async dimension(x1: number, y1: number, x2: number, y2: number, dx: number, dy: number): Promise<void> {
    const result = await this.session.entities.create({
      kind: "aligned-dimension", layer: layers.dimensions,
      first: this.point(x1, y1), second: this.point(x2, y2), dimensionLine: this.point(dx, dy),
    });
    const entity = await this.session.fromHandle(result.handles[0]!);
    await entity.set({ TextHeight: 0.18, ArrowheadSize: 0.12, TextGap: 0.06, PrimaryUnitsPrecision: 2 });
  }

  private async drawReport(): Promise<void> {
    const columns = this.members.filter(m => m.role === "column");
    const beams = this.members.filter(m => m.role === "beam");
    const geometry = await this.session.entities.read([this.slabHandle, this.openingHandle, ...columns.map(c => c.handle)]);
    const area = (handle: string) => {
      const value = geometry.find(g => g.handle === handle)?.geometry.area;
      if (typeof value !== "number") throw new Error("No se pudo leer el area: " + handle);
      return value;
    };
    const gross = area(this.slabHandle);
    const opening = area(this.openingHandle);
    const net = gross - opening;
    const columnArea = columns.reduce((sum, c) => sum + area(c.handle), 0);
    const beamLength = beams.reduce((sum, b) => sum + b.length!, 0);
    if (Math.abs(net - 116) > 1e-8) throw new Error("El area neta no coincide con 116 m2.");
    const rows = [
      ["RESUMEN DE LA DEMOSTRACION", "", ""],
      ["Elemento", "Valor", "Unidad"],
      ["Columnas", String(columns.length), "und"],
      ["Vigas", String(beams.length), "und"],
      ["Long. libre vigas", beamLength.toFixed(2), "m"],
      ["Losa bruta", gross.toFixed(2), "m2"],
      ["Hueco", opening.toFixed(2), "m2"],
      ["Losa neta", net.toFixed(2), "m2"],
      ["Area columnas", columnArea.toFixed(2), "m2"],
    ];
    const table = await this.session.model.addTable(this.point(15, 10.7), rows.length, 3, 0.6, 2.8);
    await table.setLayer(layers.labels);
    await table.call("SetTextHeight", 1, 0.23); // acTitleRow
    await table.call("SetTextHeight", 6, 0.18); // acHeaderRow | acDataRow
    await table.callMany("SetText", rows.flatMap((row, r) => row.map((value, c) => [r, c, value]).filter((_, c) => r !== 0 || c === 0)));
    const stored = await this.session.metadata.getRecord(columns[0]!.handle, "CADRUN_DEMO");
    const selected = await this.session.selection.select({ layers: [layers.columns], types: ["LWPOLYLINE"] });
    console.table(rows.slice(2).map(([elemento, valor, unidad]) => ({ elemento, valor, unidad })));
    console.log("Metadata leida de la primera columna:", JSON.stringify(stored, null, 2));
    console.log("Consulta por capa (incluye ejecuciones anteriores):", selected.entities.length, "columnas");
    console.log("Dibujo:", await this.session.documents.current());
    console.log("Origen de la demostracion:", this.options.origin);
  }
}

const cad = new AutoCad();
try {
  await cad.connect();
  const session = await cad.currentDocument();
  await new StructuralPlanDemo(session, configuration).draw();
  await session.doc.call("Activate");
  await cad.app.call("ZoomWindow",
    new APoint(configuration.origin.x - 4, configuration.origin.y - 4, 0),
    new APoint(configuration.origin.x + 26, configuration.origin.y + 14, 0),
  );
  console.log("DEMOSTRACION COMPLETA. Plano y resumen visibles en Model.");
} finally {
  await cad.close();
}
