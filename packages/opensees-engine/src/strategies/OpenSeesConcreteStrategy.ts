import { ConcreteResultChecks } from "@app-alba/structural-core/concrete/ConcreteResultChecks";
import { OpenSeesNativeSession } from "opensees-ts";
import {
  frameProperties,
  concreteAxes,
  concreteFrameEnds,
  type ConcreteAnalysisModel,
} from "@app-alba/structural-core/concrete/ConcreteAnalysisModel";
export class OpenSeesConcreteStrategy {
  async analyze(model: ConcreteAnalysisModel) {
    if (!model.cases.length) throw new Error("At least one load case required");
    const cases = [];
    for (const c of model.cases) {
      const session = new OpenSeesNativeSession();
      try {
        const ops = session.ops,
          nodes = new Map(model.nodes.map((n, i) => [n.id, i + 1]));
        ops.wipe();
        ops.model("basic", "-ndm", 3, "-ndf", 6);
        ops.nodes(
          model.nodes.map((n) => [
            nodes.get(n.id)!,
            n.position.x,
            n.position.y,
            n.position.z,
          ]),
        );
        const elementNodes = new Map<string, [number, number]>();
        const rigidLinks: {
          joint: number;
          face: number;
          offset: { x: number; y: number; z: number };
        }[] = [];
        let nextTag = model.nodes.length + 1;
        for (const f of model.frames) {
          const ends = concreteFrameEnds(model, f);
          const tags: [number, number] = [
            nodes.get(f.nodeI)!,
            nodes.get(f.nodeJ)!,
          ];
          for (const [index, offset, point] of [
            [0, f.jointOffsets?.i, ends.start],
            [1, f.jointOffsets?.j, ends.end],
          ] as const) {
            if (offset && Math.hypot(offset.x, offset.y, offset.z) > 1e-12) {
              const tag = nextTag++;
              ops.nodes([[tag, point.x, point.y, point.z]]);
              rigidLinks.push({ joint: tags[index], face: tag, offset });
              tags[index] = tag;
            }
          }
          elementNodes.set(f.id, tags);
        }
        for (const s of model.supports)
          ops.fix(
            nodes.get(s.nodeId)!,
            ...(s.restraint.map((v) => (v ? 1 : 0)) as [
              0 | 1,
              0 | 1,
              0 | 1,
              0 | 1,
              0 | 1,
              0 | 1,
            ]),
          );
        for (const d of model.diaphragms) {
          ops.fix(nodes.get(d.master)!, 0, 0, 1, 1, 1, 0);
          ops.rigidDiaphragm(
            3,
            nodes.get(d.master)!,
            d.nodes.map((n) => nodes.get(n)!),
          );
        }
        for (const link of rigidLinks)
          ops.rigidLink("beam", link.joint, link.face);
        for (const [i, f] of model.frames.entries()) {
          const { start: a, end: b } = concreteFrameEnds(model, f),
            axes = concreteAxes(a, b, f.physical.rotationDegrees),
            p = frameProperties(f.physical),
            m = f.physical.material;
          ops.geomTransf("Linear", i + 1, [axes.z.x, axes.z.y, axes.z.z]);
          ops.element(
            "ElasticTimoshenkoBeam",
            i + 1,
            elementNodes.get(f.id)!,
            m.elasticModulus,
            m.elasticModulus / (2 * (1 + m.poissonRatio)),
            p.A,
            p.J,
            p.I22,
            p.I33,
            p.AS2,
            p.AS3,
            i + 1,
          );
        }
        ops.timeSeries("Linear", 1);
        ops.pattern("Plain", 1, 1);
        for (const l of c.loads) ops.load(nodes.get(l.nodeId)!, ...l.values);
        for (const l of c.uniform) {
          const i = model.frames.findIndex((f) => f.id === l.frameId),
            f = model.frames[i]!,
            { start: a, end: b } = concreteFrameEnds(model, f),
            axes = concreteAxes(a, b, f.physical.rotationDegrees);
          const project = (v: { x: number; y: number; z: number }) =>
            v.x * l.global[0] + v.y * l.global[1] + v.z * l.global[2];
          ops.eleLoad("-ele", [i + 1], "-type", "-beamUniform", [
            project(axes.y),
            project(axes.z),
            project(axes.x),
          ]);
        }
        // Lagrange handles joints that belong to both a diaphragm and a rigid
        // beam-end connection, without chained Transformation constraints.
        if (rigidLinks.length) ops.system("FullGeneral");
        else ops.system("BandGen");
        ops.numberer("RCM");
        if (rigidLinks.length) ops.constraints("Lagrange", 1, 1);
        else ops.constraints("Transformation");
        ops.integrator("LoadControl", 1);
        ops.algorithm("Linear");
        ops.analysis("Static");
        const status = session.query.analyze(1);
        ops.reactions();
        if (status !== 0)
          throw new Error(`Concrete analysis failed ${c.id}: ${status}`);
        const displacements = session.query.nodeDisplacements([
          ...nodes.values(),
        ]);
        const reactions: Record<number, readonly number[]> = {
          ...session.query.nodeReactions([
            ...model.supports.map((s) => nodes.get(s.nodeId)!),
            ...rigidLinks.map((link) => link.face),
          ]),
        };
        // OpenSees reports MP-constraint residuals at the constrained face node.
        // Transfer them to a supported retained joint, including r x F.
        for (const support of model.supports) {
          const tag = nodes.get(support.nodeId)!;
          const total = [...reactions[tag]!];
          for (const link of rigidLinks.filter((link) => link.joint === tag)) {
            const v = reactions[link.face]!;
            const r = link.offset;
            for (let i = 0; i < 6; i++) total[i] = total[i]! + v[i]!;
            total[3] = total[3]! + r.y * v[2]! - r.z * v[1]!;
            total[4] = total[4]! + r.z * v[0]! - r.x * v[2]!;
            total[5] = total[5]! + r.x * v[1]! - r.y * v[0]!;
          }
          reactions[tag] = total;
        }
        const frames = model.frames.map((f, i) => ({
          id: f.id,
          physicalId: f.physical.id,
          localForces: session.query.eleResponse(i + 1, ["localForce"]),
        }));
        if (
          Object.values(displacements).some((v) =>
            v.some((x) => !Number.isFinite(x)),
          ) ||
          frames.some(
            (f) =>
              f.localForces.length !== 12 ||
              f.localForces.some((x) => !Number.isFinite(x)),
          )
        )
          throw new Error(`Incomplete results ${c.id}`);
        const equilibrium = new ConcreteResultChecks().equilibrium(
          model,
          c.id,
          model.supports.map((s) => ({
            nodeId: s.nodeId,
            values: reactions[nodes.get(s.nodeId)!],
          })),
        );
        cases.push({
          equilibrium,
          id: c.id,
          nodes: model.nodes.map((n) => ({
            id: n.id,
            displacements: displacements[nodes.get(n.id)!],
          })),
          reactions: model.supports.map((s) => ({
            nodeId: s.nodeId,
            values: reactions[nodes.get(s.nodeId)!],
          })),
          frames,
        });
      } finally {
        session.close();
      }
    }
    return { engine: "opensees" as const,  cases };
  }
}
