import type { ConcreteAnalysisModel, Six } from "./ConcreteAnalysisModel.js";
import { add, cross, norm, scale, sub } from "./ConcreteConnectivity.js";
import { concreteFrameEnds } from "./ConcreteAnalysisModel.js";
export class ConcreteResultChecks {
  equilibrium(
    model: ConcreteAnalysisModel,
    caseId: string,
    reactions: readonly {
      nodeId: string;
      values: readonly number[] | undefined;
    }[],
  ) {
    const loadCase = model.cases.find((c) => c.id === caseId);
    if (!loadCase) throw new Error("Unknown load case");
    const applied: Six = [0, 0, 0, 0, 0, 0],
      reaction: Six = [0, 0, 0, 0, 0, 0];
    const sum = (
      dest: Six,
      p: { x: number; y: number; z: number },
      values: readonly number[],
    ) => {
      if (values.length !== 6 || !values.every(Number.isFinite))
        throw new Error("Incomplete nodal result");
      const moment = cross(p, { x: values[0]!, y: values[1]!, z: values[2]! });
      for (let i = 0; i < 6; i++) dest[i] = dest[i]! + values[i]!;
      dest[3] += moment.x;
      dest[4] += moment.y;
      dest[5] += moment.z;
    };
    for (const l of loadCase.loads)
      sum(
        applied,
        model.nodes.find((n) => n.id === l.nodeId)!.position,
        l.values,
      );
    for (const l of loadCase.uniform) {
      const f = model.frames.find((f) => f.id === l.frameId)!,
        { start: a, end: b } = concreteFrameEnds(model, f),
        L = norm(sub(b, a));
      sum(applied, scale(add(a, b), 0.5), [
        ...l.global.map((x) => x * L),
        0,
        0,
        0,
      ]);
    }
    for (const r of reactions) {
      if (!r.values) throw new Error(`Missing reaction ${r.nodeId}`);
      sum(
        reaction,
        model.nodes.find((n) => n.id === r.nodeId)!.position,
        r.values,
      );
    }
    const error = Math.max(
      ...applied.map(
        (v, i) =>
          Math.abs(v + reaction[i]!) /
          Math.max(1, Math.abs(v), Math.abs(reaction[i]!)),
      ),
    );
    if (error > 1e-5)
      throw new Error(`Equilibrium failure ${caseId}: ${error}`);
    return { applied, reaction, error };
  }
}
