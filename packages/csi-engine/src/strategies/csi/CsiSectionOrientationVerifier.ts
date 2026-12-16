import type { EtabsClient } from "csi-ts";
type Point2 = { x: number; y: number };

/** Checks the resulting native extrusion, not only local section properties. */
export class CsiSectionOrientationVerifier {
  constructor(private readonly client: EtabsClient) {}
  async verifyColumn(
    name: string,
    center: Point2,
    expected: readonly Point2[],
    sectionDesigner: readonly Point2[],
    mirror2 = false,
  ) {
    const { value: m } = await this.client.frameObj
      .getTransformationMatrix(name)
      .catch((cause: unknown) => {
        throw new Error(
          `Section orientation ${name}: unable to read the native transformation matrix.`,
          { cause },
        );
      });
    if (m.length !== 9 || !m.every(Number.isFinite))
      throw new Error(
        `Section orientation ${name}: incomplete native transformation matrix.`,
      );
    // CSI returns the local-to-global 3x3 matrix in column-major order.
    // SD +Y follows local +2, while SD +X follows local -3.
    const global = sectionDesigner.map((p) => ({
      x: center.x + m[1]! * p.y * (mirror2 ? -1 : 1) - m[2]! * p.x,
      y: center.y + m[4]! * p.y * (mirror2 ? -1 : 1) - m[5]! * p.x,
    }));
    const error = global.reduce(
      (maximum, p) =>
        Math.max(
          maximum,
          expected.reduce(
            (minimum, q) => Math.min(minimum, Math.hypot(p.x - q.x, p.y - q.y)),
            Infinity,
          ),
        ),
      0,
    );
    if (!expected.length || !global.length || error > 1e-6)
      throw new Error(
        `Section orientation ${name}: native contour does not match CAD in global coordinates (error ${error} m).`,
      );
    return error;
  }
}
