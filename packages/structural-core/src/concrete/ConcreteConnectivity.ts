import type {
  FramePoint,
  ResolvedConcreteMember,
} from "./ConcreteFrameModel.js";
export const sub = (a: FramePoint, b: FramePoint): FramePoint => ({
  x: a.x - b.x,
  y: a.y - b.y,
  z: a.z - b.z,
});
export const dot = (a: FramePoint, b: FramePoint) =>
  a.x * b.x + a.y * b.y + a.z * b.z;
export const cross = (a: FramePoint, b: FramePoint): FramePoint => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});
export const norm = (a: FramePoint) => Math.hypot(a.x, a.y, a.z);
export const scale = (a: FramePoint, t: number): FramePoint => ({
  x: a.x * t,
  y: a.y * t,
  z: a.z * t,
});
export const add = (a: FramePoint, b: FramePoint): FramePoint => ({
  x: a.x + b.x,
  y: a.y + b.y,
  z: a.z + b.z,
});
export class ConcreteConnectivity {
  split(members: readonly ResolvedConcreteMember[], tol: number) {
    const cuts = members.map(() => [0, 1]);
    const directions = members.map((m) => {
      const d = sub(m.end, m.start);
      if (
        ![...Object.values(m.start), ...Object.values(m.end)].every(
          Number.isFinite,
        ) ||
        norm(d) <= tol
      )
        throw new Error(`Invalid axis ${m.id}`);
      return d;
    });
    for (let i = 0; i < members.length; i++)
      for (let j = i + 1; j < members.length; j++) {
        const a = members[i]!,
          b = members[j]!,
          u = directions[i]!,
          v = directions[j]!,
          w = sub(a.start, b.start);
        const aa = dot(u, u),
          bb = dot(u, v),
          cc = dot(v, v),
          dd = dot(u, w),
          ee = dot(v, w),
          den = aa * cc - bb * bb;
        if (Math.abs(den) <= 1e-12 * aa * cc) {
          if (norm(cross(w, u)) / Math.sqrt(aa) > tol) continue;
          const t0 = dot(sub(b.start, a.start), u) / aa,
            t1 = dot(sub(b.end, a.start), u) / aa;
          if (
            (Math.min(1, Math.max(t0, t1)) - Math.max(0, Math.min(t0, t1))) *
              Math.sqrt(aa) >
            tol
          )
            throw new Error(`Overlapping axes ${a.id}, ${b.id}`);
          continue;
        }
        const t = (bb * ee - cc * dd) / den,
          s = (aa * ee - bb * dd) / den;
        if (
          t < -tol / Math.sqrt(aa) ||
          t > 1 + tol / Math.sqrt(aa) ||
          s < -tol / Math.sqrt(cc) ||
          s > 1 + tol / Math.sqrt(cc)
        )
          continue;
        const tc = Math.max(0, Math.min(1, t)),
          sc = Math.max(0, Math.min(1, s));
        if (
          norm(sub(add(a.start, scale(u, tc)), add(b.start, scale(v, sc)))) <=
          tol
        ) {
          cuts[i]!.push(tc);
          cuts[j]!.push(sc);
        }
      }
    return members.flatMap((m, i) => {
      const length = norm(directions[i]!);
      const ts = cuts[i]!.sort((a, b) => a - b).filter(
        (t, k, all) => k === 0 || (t - all[k - 1]!) * length > tol,
      );
      return ts
        .slice(1)
        .map((t, k) => ({
          id: ts.length === 2 ? m.id : `${m.id}#${k + 1}`,
          member: m,
          start: add(m.start, scale(directions[i]!, ts[k]!)),
          end: add(m.start, scale(directions[i]!, t)),
        }));
    });
  }
}
