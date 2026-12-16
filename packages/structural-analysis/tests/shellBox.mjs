/**
 * A box 4 × 4 m of walls 15 cm thick between columns 25 × 25 cm at its corners, two storeys of 2.60 m; the wall at y = 0
 * in two with an opening of 1 m between them under a lintel. kN, m.
 */
export const masonry = { elasticModulus: 325000, shearModulus: 130000, poissonRatio: 0.25 }, concrete = { elasticModulus: 2.17e7, shearModulus: 9.4e6, poissonRatio: 0.15 };
const rect = (x0, y0, x1, y1) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
const wall = (id, direction, polygon) => ({ id, direction, sectionPolygon: polygon, physicalPolygon: polygon, material: masonry });
export const shellBoxInput = {
  id: 'CAJA', baseElevation: 0,
  walls: [wall('M1Xa', 'x', rect(0.25, 0, 1.5, 0.15)), wall('M1Xb', 'x', rect(2.5, 0, 3.75, 0.15)), wall('M2X', 'x', rect(0.25, 3.85, 3.75, 4)),
    wall('M1Y', 'y', rect(0, 0.25, 0.15, 3.75)), wall('M2Y', 'y', rect(3.85, 0.25, 4, 3.75))],
  lintels: [{ id: 'D1', levelId: 'N1', wallAId: 'M1Xa', wallBId: 'M1Xb', width: 0.15, depth: 0.3, material: concrete, direction: 'x' }],
  levels: [{ id: 'N1', elevation: 2.6, centerOfMass: { x: 2, y: 2 } }, { id: 'N2', elevation: 5.2, centerOfMass: { x: 2, y: 2 } }],
  loadCases: [{ id: 'SX', levelLoads: [{ levelId: 'N1', fx: 10, fy: 0 }, { levelId: 'N2', fx: 20, fy: 0 }] }],
};
const section = { area: 0.0625, as2: 0.052, as3: 0.052, i22: 3.26e-4, i33: 3.26e-4, torsion: 5.5e-4 };
export const shellBoxColumns = [[0.125, 0.125], [3.875, 0.125], [3.875, 3.875], [0.125, 3.875]].map(([x, y], n) => ({ id: `C${n + 1}`, at: { x, y }, size: { x: 0.25, y: 0.25 }, section, material: concrete }));
