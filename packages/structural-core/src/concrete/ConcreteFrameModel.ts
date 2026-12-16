import { ConcreteCadSectionFactory } from "./ConcreteCadSectionFactory.js";
import { ConcreteConnectivity } from "./ConcreteConnectivity.js";
export interface ConcreteMaterial {
  type: "concrete";
  fc: number;
  elasticModulus: number;
  poissonRatio: number;
  unitWeight: number;
}
export interface ConcreteSection {
  type: "rectangle" | "polygon" | "general";
  contour?: readonly { x: number; y: number }[];
  rotationDegrees?: number;
  properties?: {
    A: number;
    AS2: number;
    AS3: number;
    I22: number;
    I33: number;
    J: number;
  };
  torsionMethod?: string;
  torsionRelativeChange?: number;
  width: number;
  depth: number;
  material: string;
}
export interface FramePoint {
  x: number;
  y: number;
  z: number;
}
export interface PhysicalConcreteMember {
  id: string;
  tag: string;
  layer: string;
  level: string;
  role: "beam" | "column";
  start: FramePoint;
  end: FramePoint;
  /** Analytical joint locations; the physical beam axis remains start/end. */
  jointStart?: FramePoint;
  jointEnd?: FramePoint;
  sourceHandle: string;
  sectionContour?: readonly { x: number; y: number }[];
  cadWidth?: number;
}
export interface ConcreteAssignment {
  id: string;
  priority: number;
  select: {
    layer?: string;
    tags?: readonly string[];
    levels?: readonly string[];
    role?: "beam" | "column";
  };
  section?: string;
  sectionSource?: "cad" | "catalog";
  material?: string;
  depth?: number;
  torsion?: number;
  rotationDegrees?: number;
  modifiers?: {
    A?: number;
    I22?: number;
    I33?: number;
    J?: number;
    AS2?: number;
    AS3?: number;
  };
}
export interface ConcreteConfiguration {
  materials: Record<string, ConcreteMaterial>;
  sections?: Record<string, ConcreteSection>;
  assignments: readonly ConcreteAssignment[];
  tolerance?: number;
}
export interface ResolvedConcreteMember extends PhysicalConcreteMember {
  sectionId: string;
  section: ConcreteSection;
  material: ConcreteMaterial;
  rotationDegrees: number;
  modifiers: NonNullable<ConcreteAssignment["modifiers"]>;
  appliedRules: readonly string[];
}
/** Resolves each property independently; equal-priority contradictions are errors. */
export class ConcretePropertyResolver {
  private readonly cadSections = new ConcreteCadSectionFactory();
  resolve(
    members: readonly PhysicalConcreteMember[],
    config: ConcreteConfiguration,
  ): ResolvedConcreteMember[] {
    const positive = (v: number) => Number.isFinite(v) && v > 0;
    for (const [id, m] of Object.entries(config.materials))
      if (
        m.type !== "concrete" ||
        ![m.fc, m.elasticModulus, m.unitWeight].every(positive) ||
        !Number.isFinite(m.poissonRatio) ||
        m.poissonRatio <= -1 ||
        m.poissonRatio >= 0.5
      )
        throw new Error(`Invalid material ${id}`);
    for (const [id, s] of Object.entries(config.sections ?? {}))
      if (
        !["rectangle", "general"].includes(s.type) ||
        !positive(s.width) ||
        !positive(s.depth) ||
        !config.materials[s.material] ||
        (s.type === "general" &&
          (!s.properties ||
            !["A", "AS2", "AS3", "I22", "I33", "J"].every((k) =>
              positive(
                s.properties![
                  k as keyof NonNullable<ConcreteSection["properties"]>
                ],
              ),
            )))
      )
        throw new Error(`Invalid section ${id}`);
    const ids = new Set<string>();
    for (const r of config.assignments) {
      if (!r.id.trim() || ids.has(r.id) || !Number.isFinite(r.priority))
        throw new Error(`Invalid assignment ${r.id}`);
      ids.add(r.id);
      if (r.section && !config.sections?.[r.section])
        throw new Error(`Unknown section ${r.section}`);
    }
    const memberIds = new Set<string>();
    return members.map((m) => {
      if (memberIds.has(m.id)) throw new Error(`Duplicate member ${m.id}`);
      memberIds.add(m.id);
      const rules = config.assignments
        .filter(
          (r) =>
            (!r.select.layer || r.select.layer === m.layer) &&
            (!r.select.role || r.select.role === m.role) &&
            (!r.select.tags || r.select.tags.includes(m.tag)) &&
            (!r.select.levels || r.select.levels.includes(m.level)),
        )
        .sort((a, b) => a.priority - b.priority);
      const values = new Map<
        string,
        { value: string | number; priority: number; rule: string }
      >();
      for (const r of rules) {
        const entries: [string, string | number][] = [];
        if (r.sectionSource !== undefined)
          entries.push(["source", r.sectionSource]);
        if (r.material !== undefined) entries.push(["material", r.material]);
        if (r.depth !== undefined) entries.push(["depth", r.depth]);
        if (r.torsion !== undefined) entries.push(["torsion", r.torsion]);
        if (r.section !== undefined) entries.push(["section", r.section]);
        if (r.rotationDegrees !== undefined)
          entries.push(["rotation", r.rotationDegrees]);
        for (const [k, v] of Object.entries(r.modifiers ?? {}))
          entries.push([k, v]);
        for (const [k, v] of entries) {
          if (
            typeof v === "number" &&
            (!Number.isFinite(v) || (k !== "rotation" && v <= 0))
          )
            throw new Error(`Invalid ${k} in ${r.id}`);
          const old = values.get(k);
          if (old && old.priority === r.priority && old.value !== v)
            throw new Error(
              `Conflicting ${k} for ${m.id}: ${old.rule}, ${r.id}`,
            );
          values.set(k, { value: v, priority: r.priority, rule: r.id });
        }
      }
      let sectionId = values.get("section")?.value as string | undefined;
      let section: ConcreteSection | undefined;
      const source = values.get("source")?.value ?? "catalog";
      if (source === "cad") {
        const material = values.get("material")?.value as string | undefined;
        if (!material || !config.materials[material])
          throw new Error(`Missing CAD material for ${m.id}`);
        if (m.role === "column") {
          if (!m.sectionContour)
            throw new Error(`Missing CAD contour for ${m.id}`);
          if (values.has("rotation"))
            throw new Error(
              `CAD column ${m.id}: orientation comes from its polygon principal axes`,
            );
          section = this.cadSections.create(
            m.sectionContour,
            material,
            values.get("torsion")?.value as number | undefined,
          );
        } else {
          const depth = values.get("depth")?.value as number | undefined;
          if (!m.cadWidth || !depth)
            throw new Error(
              `CAD beam ${m.id}: requires a footprint width and configured depth`,
            );
          section = { type: "rectangle", width: m.cadWidth, depth, material };
        }
        sectionId = `CAD:${m.id}`;
      } else if (source === "catalog")
        section = sectionId ? config.sections?.[sectionId] : undefined;
      else throw new Error(`Unknown section source ${source}`);
      if (!sectionId || !section)
        throw new Error(`Missing section for ${m.id}`);
      const modifiers: NonNullable<ConcreteAssignment["modifiers"]> = {};
      for (const k of ["A", "I22", "I33", "J", "AS2", "AS3"] as const)
        modifiers[k] = (values.get(k)?.value as number | undefined) ?? 1;
      return {
        ...m,
        sectionId,
        section,
        material: config.materials[section.material]!,
        rotationDegrees:
          (values.get("rotation")?.value as number | undefined) ??
          section.rotationDegrees ??
          0,
        modifiers,
        appliedRules: [...new Set([...values.values()].map((v) => v.rule))],
      };
    });
  }
}
export interface ConcreteFrameModel {
  nodes: { id: string; position: FramePoint }[];
  frames: {
    id: string;
    nodeI: string;
    nodeJ: string;
    physical: ResolvedConcreteMember;
    jointOffsets?: { i: FramePoint; j: FramePoint };
  }[];
}
/** Geometric connectivity only; supports and diaphragms must be assigned explicitly. */
export class ConcreteFrameAssembler {
  assemble(
    members: readonly ResolvedConcreteMember[],
    tolerance = 1e-6,
  ): ConcreteFrameModel {
    if (!Number.isFinite(tolerance) || tolerance <= 0)
      throw new Error("Invalid connectivity tolerance");
    const model: ConcreteFrameModel = {
      nodes: [],
      frames: [],
    };
    const dist = (a: FramePoint, b: FramePoint) =>
      Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
    const node = (p: FramePoint) => {
      const matches = model.nodes.filter(
        (n) => dist(n.position, p) <= tolerance,
      );
      if (matches.length > 1) throw new Error("Ambiguous node merge");
      if (matches[0]) return matches[0].id;
      const id = `N${model.nodes.length + 1}`;
      model.nodes.push({ id, position: { ...p } });
      return id;
    };
    const pieces = new ConcreteConnectivity().split(members, tolerance);
    for (const piece of pieces) {
      const jointI =
        dist(piece.start, piece.member.start) <= tolerance
          ? (piece.member.jointStart ?? piece.start)
          : piece.start;
      const jointJ =
        dist(piece.end, piece.member.end) <= tolerance
          ? (piece.member.jointEnd ?? piece.end)
          : piece.end;
      const i = {
        x: piece.start.x - jointI.x,
        y: piece.start.y - jointI.y,
        z: piece.start.z - jointI.z,
      };
      const j = {
        x: piece.end.x - jointJ.x,
        y: piece.end.y - jointJ.y,
        z: piece.end.z - jointJ.z,
      };
      model.frames.push({
        id: piece.id,
        nodeI: node(jointI),
        nodeJ: node(jointJ),
        physical: piece.member,
        ...(Math.hypot(i.x, i.y, i.z) > tolerance ||
        Math.hypot(j.x, j.y, j.z) > tolerance
          ? { jointOffsets: { i, j } }
          : {}),
      });
    }
    const edges = new Set<string>();
    const frameIds = new Set<string>();
    for (const f of model.frames) {
      if (frameIds.has(f.id))
        throw new Error(`Duplicate analytical frame ${f.id}`);
      frameIds.add(f.id);
      if (f.nodeI === f.nodeJ)
        throw new Error(`Collapsed frame ${f.id}: reduce tolerance`);
      const key =
        [f.nodeI, f.nodeJ].sort().join("|") +
        JSON.stringify(f.jointOffsets ?? "");
      if (edges.has(key)) throw new Error(`Overlapping frame ${f.id}`);
      edges.add(key);
    }
    return model;
  }
}
