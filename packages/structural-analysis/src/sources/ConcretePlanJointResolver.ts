import type {
  FramePoint,
  PhysicalConcreteMember,
} from "@app-alba/structural-core/concrete/ConcreteFrameModel";

type Axis = { a: FramePoint; dx: number; dy: number };

/** Chooses a common beam-axis reference without moving any physical member. */
export class ConcretePlanJointResolver {
  resolve(members: PhysicalConcreteMember[], tolerance: number): void {
    const distance = (a: FramePoint, b: FramePoint) =>
      Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
    const beams = members.filter(
      (m) => m.role === "beam" && m.jointStart && m.jointEnd,
    );
    const references: { original: FramePoint; reference: FramePoint }[] = [];
    const find = (p: FramePoint) =>
      references.find((r) => distance(r.original, p) <= tolerance);
    for (const column of members.filter((m) => m.role === "column")) {
      const center = column.end;
      if (find(center)) continue;
      const axes: Axis[] = beams
        .filter(
          (b) =>
            distance(b.jointStart!, center) <= tolerance ||
            distance(b.jointEnd!, center) <= tolerance,
        )
        .map((b) => {
          const length = Math.hypot(b.end.x - b.start.x, b.end.y - b.start.y);
          return {
            a: b.start,
            dx: (b.end.x - b.start.x) / length,
            dy: (b.end.y - b.start.y) / length,
          };
        });
      if (!axes.length) continue;
      const first = axes[0]!;
      const other = axes.find(
        (axis) => Math.abs(first.dx * axis.dy - first.dy * axis.dx) > 1e-6,
      );
      let candidate: FramePoint;
      if (other) {
        const cross = first.dx * other.dy - first.dy * other.dx;
        const t =
          ((other.a.x - first.a.x) * other.dy -
            (other.a.y - first.a.y) * other.dx) /
          cross;
        candidate = {
          x: first.a.x + t * first.dx,
          y: first.a.y + t * first.dy,
          z: center.z,
        };
      } else {
        const t =
          (center.x - first.a.x) * first.dx + (center.y - first.a.y) * first.dy;
        candidate = {
          x: first.a.x + t * first.dx,
          y: first.a.y + t * first.dy,
          z: center.z,
        };
      }
      // Nonconcurrent axes retain their centroid reference and explicit eccentric offsets.
      const concurrent = axes.every(
        (axis) =>
          Math.abs(
            (candidate.x - axis.a.x) * axis.dy -
              (candidate.y - axis.a.y) * axis.dx,
          ) <= tolerance,
      );
      if (
        concurrent &&
        this.inside(candidate, column.sectionContour ?? [], tolerance)
      )
        references.push({ original: { ...center }, reference: candidate });
    }
    for (const member of members) {
      if (member.role === "column") {
        const top = find(member.end);
        const bottom = find(member.start);
        if (top) member.jointEnd = { ...top.reference };
        if (bottom) member.jointStart = { ...bottom.reference };
        else if (top)
          member.jointStart = { ...top.reference, z: member.start.z };
      } else {
        if (member.jointStart)
          member.jointStart = {
            ...(find(member.jointStart)?.reference ?? member.jointStart),
          };
        if (member.jointEnd)
          member.jointEnd = {
            ...(find(member.jointEnd)?.reference ?? member.jointEnd),
          };
      }
    }
  }

  private inside(
    p: FramePoint,
    ring: readonly { x: number; y: number }[],
    tolerance: number,
  ): boolean {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[j]!,
        b = ring[i]!;
      const dx = b.x - a.x,
        dy = b.y - a.y;
      const square = dx * dx + dy * dy;
      const t = square
        ? Math.max(
            0,
            Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / square),
          )
        : 0;
      if (Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy) <= tolerance)
        return true;
      if (
        a.y > p.y !== b.y > p.y &&
        p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x
      )
        inside = !inside;
    }
    return inside;
  }
}
