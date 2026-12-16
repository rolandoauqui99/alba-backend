import type {
  ConcreteFrameModel,
  FramePoint,
  ResolvedConcreteMember,
} from "./ConcreteFrameModel.js";
import { add, sub, scale, dot, cross, norm } from "./ConcreteConnectivity.js";
import type { ModelPlacementRecord } from "../geometry/ModelCoordinatePlacement.js";
export type Six = [number, number, number, number, number, number];
export type Restraint = [boolean, boolean, boolean, boolean, boolean, boolean];
export interface ConcreteNodeSelector {
  elevation?: number;
  position?: FramePoint;
  tags?: readonly string[];
}
export interface ConcreteAnalysisOptions {
  supports: readonly { select: ConcreteNodeSelector; restraint: Restraint }[];
  diaphragms?: readonly { id: string; elevation: number }[];
  cases: readonly {
    id: string;
    nodal?: readonly {
      select: ConcreteNodeSelector;
      values: Six;
      distribution: "each" | "total";
    }[];
    uniform?: readonly {
      tags: readonly string[];
      global: [number, number, number];
    }[];
    selfWeight?: boolean;
  }[];
}
export interface ConcreteAnalysisModel extends ConcreteFrameModel {
  placement?: ModelPlacementRecord;
  supports: { nodeId: string; restraint: Restraint }[];
  diaphragms: { id: string; master: string; nodes: string[] }[];
  cases: {
    id: string;
    loads: { nodeId: string; values: Six }[];
    uniform: { frameId: string; global: [number, number, number] }[];
  }[];
}
/** Actual flexible span, including eccentric joint offsets. Offsets carry no distributed load. */
export function concreteFrameEnds(
  model: ConcreteFrameModel,
  frame: ConcreteFrameModel["frames"][number],
) {
  const zero = { x: 0, y: 0, z: 0 };
  return {
    start: add(
      model.nodes.find((n) => n.id === frame.nodeI)!.position,
      frame.jointOffsets?.i ?? zero,
    ),
    end: add(
      model.nodes.find((n) => n.id === frame.nodeJ)!.position,
      frame.jointOffsets?.j ?? zero,
    ),
  };
}
export function frameProperties(m: ResolvedConcreteMember) {
  const b = m.section.width,
    h = m.section.depth,
    k = m.modifiers,
    small = Math.min(b, h),
    large = Math.max(b, h);
  if (m.section.properties) {
    const p = m.section.properties;
    return {
      A: p.A * k.A!,
      AS2: p.AS2 * k.AS2!,
      AS3: p.AS3 * k.AS3!,
      I22: p.I22 * k.I22!,
      I33: p.I33 * k.I33!,
      J: p.J * k.J!,
    };
  }
  return {
    A: b * h * k.A!,
    AS2: (5 / 6) * b * h * k.AS2!,
    AS3: (5 / 6) * b * h * k.AS3!,
    I22: ((h * b ** 3) / 12) * k.I22!,
    I33: ((b * h ** 3) / 12) * k.I33!,
    J:
      large *
      small ** 3 *
      (1 / 3 -
        ((0.21 * small) / large) * (1 - small ** 4 / (12 * large ** 4))) *
      k.J!,
  };
}
/** CSI default axes: local 2 projected global Z; vertical members use global X. */
export function concreteAxes(a: FramePoint, b: FramePoint, angle: number) {
  const x = scale(sub(b, a), 1 / norm(sub(b, a)));
  const ref =
    Math.abs(x.z) > 1 - 1e-8 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 0, z: 1 };
  const temp = sub(ref, scale(x, dot(ref, x))),
    y0 = scale(temp, 1 / norm(temp)),
    z0 = cross(x, y0),
    r = (angle * Math.PI) / 180;
  const y = add(scale(y0, Math.cos(r)), scale(z0, Math.sin(r)));
  return { x, y, z: cross(x, y) };
}
export class ConcreteBoundaryAssembler {
  assemble(
    input: ConcreteFrameModel,
    options: ConcreteAnalysisOptions,
    tol = 1e-6,
  ): ConcreteAnalysisModel {
    if (!input.nodes.length || !input.frames.length)
      throw new Error(
        "Concrete model has no nodes or frames. Check the CAD drawing and the configured geometry selectors before assigning supports or loads.",
      );
    const model: ConcreteAnalysisModel = {
      ...input,
      nodes: input.nodes.map((n) => ({ ...n })),
      supports: [],
      diaphragms: [],
      cases: [],
    };
    const select = (s: ConcreteNodeSelector, context: string) => {
      if (s.elevation !== undefined && !Number.isFinite(s.elevation))
        throw new Error("Invalid elevation");
      if (s.position && !Object.values(s.position).every(Number.isFinite))
        throw new Error("Invalid node position");
      if (s.elevation === undefined && !s.position && !s.tags)
        throw new Error("Empty node selector");
      const found = input.nodes.filter(
        (n) =>
          (s.elevation === undefined ||
            Math.abs(n.position.z - s.elevation) <= tol) &&
          (!s.position || norm(sub(n.position, s.position)) <= tol) &&
          (!s.tags ||
            model.frames.some(
              (f) =>
                (f.nodeI === n.id || f.nodeJ === n.id) &&
                s.tags!.includes(f.physical.tag),
            )),
      );
      if (!found.length) {
        const elevations = [
          ...new Set(input.nodes.map((n) => n.position.z)),
        ].sort((a, b) => a - b);
        const tags = [...new Set(model.frames.map((f) => f.physical.tag))];
        throw new Error(
          `${context}: node selector ${JSON.stringify(s)} matched no nodes. ` +
            `Model: ${input.nodes.length} nodes, ${model.frames.length} frames; ` +
            `available elevations (m): ${elevations.slice(0, 20).join(", ")}${elevations.length > 20 ? ", …" : ""}; ` +
            `member tags: ${tags.slice(0, 20).join(", ")}${tags.length > 20 ? ", …" : ""}. ` +
            `Selection tolerance: ${tol} m. Check level bottom/top, selectors and CAD layers.`,
        );
      }
      return found;
    };
    const supported = new Set<string>();
    for (const [index, rule] of options.supports.entries()) {
      if (
        rule.restraint.length !== 6 ||
        rule.restraint.some((v) => typeof v !== "boolean")
      )
        throw new Error("Six boolean restraints required");
      for (const n of select(rule.select, `Support rule ${index + 1}`)) {
        if (supported.has(n.id)) throw new Error(`Duplicate support ${n.id}`);
        supported.add(n.id);
        model.supports.push({ nodeId: n.id, restraint: rule.restraint });
      }
    }
    const constrained = new Set<string>(),
      names = new Set<string>();
    for (const d of options.diaphragms ?? []) {
      if (!d.id.trim() || names.has(d.id))
        throw new Error("Duplicate diaphragm");
      names.add(d.id);
      const nodes = select({ elevation: d.elevation }, `Diaphragm "${d.id}"`);
      if (nodes.length < 2)
        throw new Error("Diaphragm requires at least two nodes");
      for (const n of nodes) {
        if (constrained.has(n.id) || supported.has(n.id))
          throw new Error("Conflicting diaphragm/support");
        constrained.add(n.id);
      }
      const p = scale(
        nodes.reduce((sum, n) => add(sum, n.position), { x: 0, y: 0, z: 0 }),
        1 / nodes.length,
      );
      const id = `D:${d.id}`;
      if (model.nodes.some((n) => n.id === id))
        throw new Error("Master node ID collision");
      model.nodes.push({ id, position: p });
      model.diaphragms.push({
        id: d.id,
        master: id,
        nodes: nodes.map((n) => n.id),
      });
    }
    const cases = new Set<string>();
    for (const c of options.cases) {
      if (!c.id.trim() || cases.has(c.id))
        throw new Error("Duplicate load case");
      cases.add(c.id);
      const map = new Map<string, Six>();
      const put = (id: string, v: Six) => {
        const old = map.get(id) ?? [0, 0, 0, 0, 0, 0];
        map.set(id, old.map((x, i) => x + v[i]!) as Six);
      };
      for (const [index, l] of (c.nodal ?? []).entries()) {
        if (
          l.values.length !== 6 ||
          !l.values.every(Number.isFinite) ||
          !["each", "total"].includes(l.distribution)
        )
          throw new Error("Invalid nodal load");
        const ns = select(
          l.select,
          `Load case "${c.id}", nodal load ${index + 1}`,
        );
        for (const n of ns)
          put(
            n.id,
            l.values.map(
              (v) => v / (l.distribution === "total" ? ns.length : 1),
            ) as Six,
          );
      }
      const uniform: { frameId: string; global: [number, number, number] }[] =
        [];
      for (const f of model.frames) {
        const q: [number, number, number] = [0, 0, 0];
        if (c.selfWeight)
          q[2] -=
            (f.physical.section.properties?.A ??
              f.physical.section.width * f.physical.section.depth) *
            f.physical.material.unitWeight;
        for (const rule of c.uniform ?? []) {
          if (rule.global.length !== 3 || !rule.global.every(Number.isFinite))
            throw new Error("Invalid uniform load");
          if (rule.tags.includes(f.physical.tag))
            for (let i = 0; i < 3; i++) q[i] = q[i]! + rule.global[i]!;
        }
        if (q.some((v) => v !== 0)) uniform.push({ frameId: f.id, global: q });
      }
      for (const rule of c.uniform ?? [])
        for (const tag of rule.tags)
          if (!model.frames.some((f) => f.physical.tag === tag))
            throw new Error(`Unknown loaded tag ${tag}`);
      model.cases.push({
        id: c.id,
        loads: [...map].map(([nodeId, values]) => ({ nodeId, values })),
        uniform,
      });
    }

    // Check each connected component has a restraint; mechanisms are still checked by solver.
    const visited = new Set<string>();
    for (const first of input.nodes) {
      if (visited.has(first.id)) continue;
      const queue = [first.id];
      let anchored = false;
      while (queue.length) {
        const id = queue.pop()!;
        if (visited.has(id)) continue;
        visited.add(id);
        anchored ||= model.supports.some(
          (s) => s.nodeId === id && s.restraint.some(Boolean),
        );
        for (const f of model.frames) {
          if (f.nodeI === id) queue.push(f.nodeJ);
          if (f.nodeJ === id) queue.push(f.nodeI);
        }
        for (const d of model.diaphragms)
          if (d.nodes.includes(id)) queue.push(...d.nodes);
      }
      if (!anchored) throw new Error(`Unrestrained component at ${first.id}`);
    }
    return model;
  }
}
