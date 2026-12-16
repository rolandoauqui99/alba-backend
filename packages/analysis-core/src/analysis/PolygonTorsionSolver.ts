import { sectionMesh, subdividedMesh, type TriangleMesh } from './PolygonMesh.js';
import type { SectionPoint } from './PolygonSectionGeometry.js';

/** Largest estimated relative error for J to be accepted. */
const TOLERANCE = 1e-3;
/** A change this small, relative to J, is rounding: nothing is left to extrapolate. */
const SETTLED = 1e-7;
const MAX_SUBDIVISIONS = 4;
const LINEAR_TOLERANCE = 1e-10;

/**
 * Free Saint-Venant torsion of a simply connected polygon: the Prandtl function, -∇²φ = 2 with φ = 0 on the contour
 * and J = 2∫φ dA, by quadratic triangles. The mesh conforms to the contour and follows its local size, and each
 * subdivision contains the previous mesh, so that J only grows towards its exact value. Re-entrant corners slow that
 * growth by a steady ratio, so three successive values give the limit and how far the last one still was from it (Aitken).
 * Polar inertia is never substituted for J.
 */
export class PolygonTorsionSolver {
  calculate(points: readonly SectionPoint[]): { value: number; relativeChange: number; resolution: number } {
    let mesh = sectionMesh(points), solved = solve(mesh);
    const values = [solved.value];
    let error = Infinity;
    for (let level = 0; level < MAX_SUBDIVISIONS; level++) {
      mesh = subdividedMesh(mesh);
      // Each mesh starts from the one it refines: that solution is exact on it, only the correction remains to solve.
      solved = solve(mesh, solved.elementValues);
      const { value, unknowns } = solved;
      values.push(value);
      const estimate = limitOf(values);
      if (estimate) {
        error = Math.abs(estimate - value) / estimate;
        if (error < TOLERANCE) return { value: estimate, relativeChange: error, resolution: unknowns };
      }
    }
    throw new Error(`The torsion constant did not converge (estimated error ${(error * 100).toFixed(2)} %); provide a verified value for this section.`);
  }
}

/** The limit of a sequence that converges by a steady ratio; undefined until the last three values show one. */
function limitOf(values: readonly number[]): number | undefined {
  if (values.length < 3) return undefined;
  const [first, second, third] = values.slice(-3) as [number, number, number];
  const earlier = second - first, last = third - second;
  if (Math.abs(last) <= SETTLED * third) return third;
  const ratio = last / earlier;
  return ratio > 0 && ratio < 1 ? third + (last * ratio) / (1 - ratio) : undefined;
}

/** Barycentric places of the four triangles a subdivision makes of one, in the order subdividedMesh lists them. */
const A = [1, 0, 0], B = [0, 1, 0], C = [0, 0, 1], AB = [.5, .5, 0], BC = [0, .5, .5], CA = [.5, 0, .5];
const CHILDREN = [[A, AB, CA], [AB, B, BC], [CA, BC, C], [AB, BC, CA]] as const;
/** A quadratic triangle's value at a barycentric place, from its values at the vertices and the middle of its sides. */
const quadratic = (values: Float64Array, at: number, [l0, l1, l2]: readonly number[]) =>
  values[at]! * l0! * (2 * l0! - 1) + values[at + 1]! * l1! * (2 * l1! - 1) + values[at + 2]! * l2! * (2 * l2! - 1)
  + 4 * (values[at + 3]! * l0! * l1! + values[at + 4]! * l1! * l2! + values[at + 5]! * l2! * l0!);

/**
 * The Prandtl function on one mesh and J from it; with the solution on the mesh it subdivides, that solution as the
 * start: a quadratic is the same on the four triangles it is split into.
 */
function solve({ points, triangles }: TriangleMesh, coarse?: Float64Array): { value: number; unknowns: number; elementValues: Float64Array } {
  // Quadratic nodes: the vertices, then one in the middle of each edge.
  const middle = new Map<string, number>(), uses = new Map<number, number>();
  let nodes = points.length;
  const elements = triangles.map(([a, b, c]) => {
    const on = (u: number, v: number) => {
      const key = u < v ? `${u},${v}` : `${v},${u}`;
      let node = middle.get(key);
      if (node === undefined) { node = nodes++; middle.set(key, node); }
      uses.set(node, (uses.get(node) ?? 0) + 1);
      return node;
    };
    return [a, b, c, on(a, b), on(b, c), on(c, a)] as const;
  });
  // Only what some element uses is an unknown.
  const fixed = new Uint8Array(nodes).fill(1);
  for (const element of elements) for (const node of element) fixed[node] = 0;
  for (const [key, node] of middle) if (uses.get(node) === 1) {
    fixed[node] = 1;
    for (const end of key.split(',')) fixed[Number(end)] = 1;
  }
  const rows = Array.from({ length: nodes }, () => new Map<number, number>());
  const load = new Float64Array(nodes);
  for (const element of elements) {
    const [a, b, c] = element, p = points[a]!, q = points[b]!, r = points[c]!;
    const doubled = (q[0] - p[0]) * (r[1] - p[1]) - (r[0] - p[0]) * (q[1] - p[1]), area = Math.abs(doubled) / 2;
    const gradients = [[q[1] - r[1], r[0] - q[0]], [r[1] - p[1], p[0] - r[0]], [p[1] - q[1], q[0] - p[0]]].map(([x, y]) => [x! / doubled, y! / doubled] as const);
    // At the middle of each side: the rule exact for the product of two linear gradients.
    for (const l of [[0.5, 0.5, 0], [0, 0.5, 0.5], [0.5, 0, 0.5]] as const) {
      const shape = (axis: 0 | 1): number[] => {
        const [g0, g1, g2] = [gradients[0]![axis], gradients[1]![axis], gradients[2]![axis]];
        return [(4 * l[0] - 1) * g0, (4 * l[1] - 1) * g1, (4 * l[2] - 1) * g2, 4 * (l[0] * g1 + l[1] * g0), 4 * (l[1] * g2 + l[2] * g1), 4 * (l[2] * g0 + l[0] * g2)];
      };
      const dx = shape(0), dy = shape(1);
      for (let i = 0; i < 6; i++) {
        if (fixed[element[i]!]) continue;
        const row = rows[element[i]!]!;
        for (let j = 0; j < 6; j++) if (!fixed[element[j]!])
          row.set(element[j]!, (row.get(element[j]!) ?? 0) + (area / 3) * (dx[i]! * dx[j]! + dy[i]! * dy[j]!));
      }
    }
    // ∫N dA is zero at the vertices of a quadratic triangle and A/3 at the middle of its sides.
    for (let i = 3; i < 6; i++) load[element[i]!] = load[element[i]!]! + (2 * area) / 3;
  }
  const start = new Float64Array(nodes);
  if (coarse) elements.forEach((element, e) => {
    const parent = (e >> 2) * 6, [p, q, r] = CHILDREN[e & 3]!;
    const places = [p, q, r, p.map((v, k) => (v + q[k]!) / 2), q.map((v, k) => (v + r[k]!) / 2), r.map((v, k) => (v + p[k]!) / 2)];
    element.forEach((node, i) => { if (!fixed[node]) start[node] = quadratic(coarse, parent, places[i]!); });
  });
  const phi = conjugateGradient(rows, load, fixed, start);
  let value = 0, unknowns = 0;
  for (let i = 0; i < nodes; i++) if (!fixed[i]) { value += phi[i]! * load[i]!; unknowns++; }
  const elementValues = new Float64Array(elements.length * 6);
  elements.forEach((element, e) => element.forEach((node, i) => { elementValues[e * 6 + i] = phi[node]!; }));
  return { value, unknowns, elementValues };
}

/**
 * Diagonally preconditioned conjugate gradients on the unknowns that are not fixed, from the start given. The matrix
 * is read in compressed rows: flat arrays walked in order, many times faster than maps.
 */
function conjugateGradient(rows: readonly Map<number, number>[], load: Float64Array, fixed: Uint8Array, start: Float64Array): Float64Array {
  const n = rows.length, x = Float64Array.from(start), r = new Float64Array(n), z = new Float64Array(n), d = new Float64Array(n), ad = new Float64Array(n);
  const offset = new Int32Array(n + 1);
  for (let i = 0; i < n; i++) offset[i + 1] = offset[i]! + (fixed[i] ? 0 : rows[i]!.size);
  const column = new Int32Array(offset[n]!), entry = new Float64Array(offset[n]!), inverse = new Float64Array(n);
  for (let i = 0; i < n; i++) if (!fixed[i]) {
    let k = offset[i]!;
    for (const [j, value] of rows[i]!) { column[k] = j; entry[k++] = value; }
    inverse[i] = 1 / (rows[i]!.get(i) ?? 1);
  }
  const product = (v: Float64Array, i: number) => { let sum = 0; for (let k = offset[i]!, end = offset[i + 1]!; k < end; k++) sum += entry[k]! * v[column[k]!]!; return sum; };
  let rz = 0, norm = 0;
  for (let i = 0; i < n; i++) if (!fixed[i]) { r[i] = load[i]! - product(x, i); z[i] = inverse[i]! * r[i]!; d[i] = z[i]!; rz += r[i]! * z[i]!; norm += load[i]! * load[i]!; }
  // As tight as from nothing: relative to the load, whatever the start.
  const target = norm * LINEAR_TOLERANCE ** 2;
  if (rz === 0 || r.reduce((sum, value) => sum + value * value, 0) <= target) return x;
  for (let iteration = 0; iteration < 20 * n; iteration++) {
    let dad = 0;
    for (let i = 0; i < n; i++) {
      if (fixed[i]) continue;
      const sum = product(d, i);
      ad[i] = sum; dad += d[i]! * sum;
    }
    if (!(dad > 0)) throw new Error('Invalid torsion system');
    const alpha = rz / dad;
    let residual = 0, next = 0;
    for (let i = 0; i < n; i++) if (!fixed[i]) {
      x[i] = x[i]! + alpha * d[i]!; r[i] = r[i]! - alpha * ad[i]!;
      z[i] = inverse[i]! * r[i]!; residual += r[i]! * r[i]!; next += r[i]! * z[i]!;
    }
    if (residual <= target) return x;
    const beta = next / rz;
    rz = next;
    for (let i = 0; i < n; i++) if (!fixed[i]) d[i] = z[i]! + beta * d[i]!;
  }
  throw new Error('Torsion linear solver failed');
}
