import {
  ConcretePropertyResolver,
  ConcreteFrameAssembler,
  ConcreteBoundaryAssembler,
} from "@app-alba/structural-core";
export const concreteConfig = {
  materials: {
    C: {
      type: "concrete",
      fc: 2100,
      elasticModulus: 2e6,
      poissonRatio: 0.2,
      unitWeight: 2.4,
    },
  },
  sections: {
    C: { type: "rectangle", width: 0.3, depth: 0.5, material: "C" },
    B: { type: "rectangle", width: 0.25, depth: 0.5, material: "C" },
  },
  assignments: [
    { id: "cols", priority: 0, select: { role: "column" }, section: "C" },
    { id: "beams", priority: 0, select: { role: "beam" }, section: "B" },
  ],
};
export function concreteFixture() {
  const xy = [
      [0, 0],
      [4, 0],
      [4, 4],
      [0, 4],
    ],
    members = [];
  for (let l = 1; l <= 2; l++)
    for (let i = 0; i < 4; i++) {
      const [x, y] = xy[i],
        [x2, y2] = xy[(i + 1) % 4],
        level = `N${l}`;
      members.push({
        id: `C${i + 1}:${level}`,
        tag: `C${i + 1}`,
        layer: "C",
        level,
        role: "column",
        sourceHandle: `C${i}`,
        start: { x, y, z: (l - 1) * 3 },
        end: { x, y, z: l * 3 },
      });
      members.push({
        id: `V${i + 1}:${level}`,
        tag: `V${i + 1}`,
        layer: "B",
        level,
        role: "beam",
        sourceHandle: `B${i}`,
        start: { x, y, z: l * 3 },
        end: { x: x2, y: y2, z: l * 3 },
      });
    }
  const geometry = new ConcreteFrameAssembler().assemble(
    new ConcretePropertyResolver().resolve(members, concreteConfig),
  );
  return new ConcreteBoundaryAssembler().assemble(geometry, {
    supports: [
      {
        select: { elevation: 0 },
        restraint: [true, true, true, true, true, true],
      },
    ],
    diaphragms: [
      { id: "D1", elevation: 3 },
      { id: "D2", elevation: 6 },
    ],
    cases: [
      { id: "G", selfWeight: true },
      {
        id: "SX",
        nodal: [
          {
            select: { elevation: 3 },
            values: [5, 0, 0, 0, 0, 0],
            distribution: "total",
          },
          {
            select: { elevation: 6 },
            values: [10, 0, 0, 0, 0, 0],
            distribution: "total",
          },
        ],
      },
    ],
  });
}
