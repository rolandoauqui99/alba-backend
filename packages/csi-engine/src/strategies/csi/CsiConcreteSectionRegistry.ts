import type {
  ConcreteMaterial,
  ConcreteSection,
} from "@app-alba/structural-core/concrete/ConcreteFrameModel";
type Point = { x: number; y: number };
export interface CsiSectionAssignment {
  name: string;
  section: ConcreteSection;
  rotationAdjustment: number;
  mirror2: boolean;
  swapAxes: boolean;
}
/** Reuses congruent shapes, separating per-member orientation from section identity. */
export class CsiConcreteSectionRegistry {
  private readonly definitions = new Map<
    string,
    { name: string; section: ConcreteSection }
  >();
  constructor(private readonly mode: "general" | "section-designer") {}
  assign(
    section: ConcreteSection,
    material: ConcreteMaterial,
  ): CsiSectionAssignment {
    const fold =
      section.type === "rectangle" ||
      (section.type === "polygon" && this.mode === "section-designer");
    const contour = section.contour ?? [
      { x: -section.depth / 2, y: -section.width / 2 },
      { x: section.depth / 2, y: -section.width / 2 },
      { x: section.depth / 2, y: section.width / 2 },
      { x: -section.depth / 2, y: section.width / 2 },
    ];
    const transforms = [0, 90, 180, 270].flatMap((rotation) =>
      [false, true].map((mirror2) => ({ rotation, mirror2 })),
    );
    const geometry = fold
      ? transforms
          .map((t) =>
            this.ring(
              contour.map((p) => this.transform(p, t.rotation, t.mirror2)),
            ),
          )
          .sort()[0]
      : JSON.stringify([
          this.ring(contour),
          section.properties &&
            ["A", "AS2", "AS3", "I22", "I33", "J"].map((k) =>
              Number(
                section.properties![
                  k as keyof NonNullable<ConcreteSection["properties"]>
                ].toPrecision(11),
              ),
            ),
          Number(section.width.toPrecision(11)),
          Number(section.depth.toPrecision(11)),
        ]);
    const key = JSON.stringify([
      section.type,
      geometry,
      [
        material.fc,
        material.elasticModulus,
        material.poissonRatio,
        material.unitWeight,
      ],
    ]);
    let definition = this.definitions.get(key);
    if (!definition) {
      definition = { name: `Section${this.definitions.size + 1}`, section };
      this.definitions.set(key, definition);
    }
    let rotationAdjustment = 0,
      mirror2 = false;
    if (fold) {
      const original = definition.section;
      const reference = original.contour ?? [
        { x: -original.depth / 2, y: -original.width / 2 },
        { x: original.depth / 2, y: -original.width / 2 },
        { x: original.depth / 2, y: original.width / 2 },
        { x: -original.depth / 2, y: original.width / 2 },
      ];
      const target = this.ring(contour);
      const found = transforms.find(
        (t) =>
          this.ring(
            reference.map((p) => this.transform(p, t.rotation, t.mirror2)),
          ) === target,
      );
      if (!found)
        throw new Error(
          "Section equivalence could not recover its orientation.",
        );
      rotationAdjustment = found.rotation;
      mirror2 = found.mirror2;
    }
    return {
      ...definition,
      rotationAdjustment,
      mirror2,
      swapAxes: rotationAdjustment % 180 !== 0,
    };
  }
  private transform(p: Point, rotation: number, mirror2: boolean): Point {
    // CSI's native Mirror2 reflects the section's local-2 coordinate.
    // Confirmed against the rendered asymmetric Section Designer contour.
    const x = mirror2 ? -p.x : p.x,
      y = p.y;
    if (rotation === 90) return { x: -y, y: x };
    if (rotation === 180) return { x: -x, y: -y };
    if (rotation === 270) return { x: y, y: -x };
    return { x, y };
  }
  private ring(input: readonly Point[]): string {
    // Ignore redundant collinear vertices, start vertex and winding direction.
    const points = input
      .filter((p, i) => {
        const a = input[(i + input.length - 1) % input.length]!,
          b = input[(i + 1) % input.length]!;
        return (
          Math.abs((p.x - a.x) * (b.y - p.y) - (p.y - a.y) * (b.x - p.x)) >
          1e-12
        );
      })
      .map((p) => [Math.round(p.x * 1e8), Math.round(p.y * 1e8)]);
    const candidates: string[] = [];
    for (const vertices of [points, [...points].reverse()])
      for (let i = 0; i < vertices.length; i++)
        candidates.push(
          JSON.stringify([...vertices.slice(i), ...vertices.slice(0, i)]),
        );
    return candidates.sort()[0] ?? "";
  }
}
