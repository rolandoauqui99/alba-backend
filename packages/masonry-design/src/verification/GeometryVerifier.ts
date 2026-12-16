import type {
  DesignInput,
  SectionCandidate,
  ReinforcementLayout,
  VerificationCheck,
} from "../contracts/models.js";
import {
  hoopCenterline,
  minimumClearSpacing,
  physicalDiameter,
} from "../reinforcement/constructability/geometry.js";
import { faceDistance, sectionParts } from "../sections/sectionGeometry.js";
import { minimum, check } from "./checks.js";
const ref = {
  code: "Geometry",
  edition: "1",
  clause: "physical cage",
} as const;
/**
 * Does not trust proposal quantities, coordinates, coverage or station metadata. A section of several rectangles is
 * checked hoop by hoop: each closed around its rectangle, every bar inside one of them and clear of their bends.
 */
export class GeometryVerifier {
  verify(
    i: DesignInput,
    s: SectionCandidate,
    l: ReinforcementLayout,
  ): VerificationCheck[] {
    const checks: VerificationCheck[] = [],
      t = l.stirrup,
      c = i.context.cover,
      tie = physicalDiameter(t),
      eps = 1e-8 * Math.max(s.width, s.depth);
    checks.push(
      minimum(
        "geometry.barCount",
        "At least four longitudinal bars",
        l.bars.length,
        4,
        ref,
      ),
    );
    const cover = Math.min(
      ...l.bars.map(
        (b) => faceDistance(s, b.x, b.y) - physicalDiameter(b) / 2 - tie,
      ),
    );
    checks.push(
      minimum(
        "geometry.cover",
        "Longitudinal bars enclosed by hoop and cover",
        cover,
        c,
        ref,
      ),
    );
    checks.push(
      minimum(
        "geometry.spacing",
        "No overlapping longitudinal bars",
        minimumClearSpacing(l.bars),
        0,
        ref,
      ),
    );
    // Each rectangle's hoop by its centre and the half sizes of its centreline.
    const parts = sectionParts(s),
      hoops = parts.map((p) => ({
        cx: p.x,
        cy: p.y,
        x: p.width / 2 - c - tie / 2,
        y: p.depth / 2 - c - tie / 2,
      })),
      drawn = [t.centerline, ...(t.joined ?? [])];
    const shape =
      drawn.length === parts.length &&
      parts.every((p, n) => {
        const expected = hoopCenterline(p, c, tie),
          line = drawn[n]!;
        return (
          line.length === 4 &&
          expected.every((q, k) => Math.hypot(line[k]!.x - q.x, line[k]!.y - q.y) <= eps) &&
          hoops[n]!.x > 0 &&
          hoops[n]!.y > 0
        );
      });
    checks.push(
      check(
        "geometry.hoop",
        "Closed rectangular hoop enclosing the cage",
        null,
        null,
        shape ? "PASS" : "FAIL",
        ref,
      ),
    );
    const pos = t.positions;
    const stations =
      pos.length >= 2 &&
      pos.every(
        (v, n) =>
          v >= 0 &&
          v <= i.demands.element.length &&
          (n === 0 || v - pos[n - 1]! >= tie - eps),
      );
    checks.push(
      check(
        "geometry.stations",
        "Ordered physical hoop stations inside member",
        null,
        null,
        stations ? "PASS" : "FAIL",
        ref,
      ),
    );
    const encloses = (h: (typeof hoops)[number], b: (typeof l.bars)[number]) =>
      Math.abs(b.x - h.cx) + physicalDiameter(b) / 2 <= h.x - tie / 2 + eps &&
      Math.abs(b.y - h.cy) + physicalDiameter(b) / 2 <= h.y - tie / 2 + eps;
    const inside = l.bars.every((b) => hoops.some((h) => encloses(h, b)));
    checks.push(
      check(
        "geometry.enclosure",
        "Every longitudinal bar lies inside hoop",
        null,
        null,
        inside ? "PASS" : "FAIL",
        ref,
      ),
    );
    // Both ends close at one corner: each wraps the bend by the hook angle, then runs straight into the core.
    // A tail may reach the opposite leg, as on site; one that would cross it, and leave the hoop, cannot be bent.
    const bend = (t.bendInsideDiameter + tie) / 2;
    const hooked = hoops.every(({ x, y }) => {
      const cx = -x + bend,
        cy = y - bend;
      return [
        { angle: 90 + t.hookDegrees, turn: 1 },
        { angle: 180 - t.hookDegrees, turn: -1 },
      ].every(({ angle, turn }) => {
        const a = (angle * Math.PI) / 180,
          px = cx + bend * Math.cos(a) - turn * Math.sin(a) * t.hookTail,
          py = cy + bend * Math.sin(a) + turn * Math.cos(a) * t.hookTail;
        return Math.abs(px) <= x + eps && Math.abs(py) <= y + eps;
      });
    });
    checks.push(
      check(
        "geometry.hookTails",
        "Hook tails stay inside the hoop they close",
        null,
        null,
        hooked ? "PASS" : "FAIL",
        ref,
      ),
    );
    const faces = l.bars.every((b) => {
      const h = hoops[b.part ?? 0];
      if (!h) return false;
      const x = b.x - h.cx,
        y = b.y - h.cy;
      return b.face === "top"
        ? y > 0
        : b.face === "bottom"
          ? y < 0
          : b.face === "left"
            ? x < 0
            : x > 0;
    });
    checks.push(
      check(
        "geometry.faces",
        "Face labels agree with actual bar coordinates",
        null,
        null,
        faces ? "PASS" : "FAIL",
        ref,
      ),
    );
    const areas =
      l.bars.every(
        (b) =>
          Math.abs(b.area / ((Math.PI * b.diameter ** 2) / 4) - 1) <= 0.02,
      ) &&
      Math.abs(t.area / ((Math.PI * t.diameter ** 2) / 4) - 1) <= 0.02;
    checks.push(
      check(
        "geometry.nominalArea",
        "Nominal areas consistent with nominal diameters within 2%",
        null,
        null,
        areas ? "PASS" : "FAIL",
        ref,
      ),
    );
    const radii = l.bars.every((b) =>
      hoops
        .filter((h) => encloses(h, b))
        .every((h) => {
          const bx = Math.abs(b.x - h.cx),
            by = Math.abs(b.y - h.cy),
            innerX = h.x - tie / 2,
            innerY = h.y - tie / 2,
            r = t.bendInsideDiameter / 2;
          const dx = Math.max(0, bx - (innerX - r)),
            dy = Math.max(0, by - (innerY - r));
          return (
            dx === 0 ||
            dy === 0 ||
            Math.hypot(dx, dy) + physicalDiameter(b) / 2 <= r + eps
          );
        }),
    );
    checks.push(
      check(
        "geometry.bends",
        "Longitudinal bars clear rounded hoop corners",
        null,
        null,
        radii ? "PASS" : "FAIL",
        ref,
      ),
    );
    return checks;
  }
}
