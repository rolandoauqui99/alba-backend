import type { SpatialStaticAnalysisResult, SpatialStaticCaseResult, SpatialStructuralModel, SpatialWallPierElement, WallStoryAction } from '../domain/types.js';
import { assertPierWalls } from '../validation/WallRepresentationSupport.js';
import { resultantError } from '../validation/ResultantError.js';
import type { SpatialStructuralAnalysisStrategy } from './SpatialStructuralAnalysisStrategy.js';

type Matrix = number[][];
const zeros = (rows: number, columns = rows): Matrix => Array.from({ length: rows }, () => new Array<number>(columns).fill(0));

/** A × X = B by Gaussian elimination with partial pivoting; B of one or more columns. */
function solve(a: Matrix, b: Matrix): Matrix {
  const n = a.length, m = b[0]?.length ?? 0, A = a.map((row) => [...row]), B = b.map((row) => [...row]);
  for (let k = 0; k < n; k++) {
    let pivot = k;
    for (let r = k + 1; r < n; r++) if (Math.abs(A[r]![k]!) > Math.abs(A[pivot]![k]!)) pivot = r;
    if (!(Math.abs(A[pivot]![k]!) > 1e-12 * Math.max(1, ...A.map((row) => Math.abs(row[k]!))))) throw new Error('El edificio no tiene rigidez lateral suficiente en las tres direcciones de algún diafragma.');
    [A[k], A[pivot]] = [A[pivot]!, A[k]!]; [B[k], B[pivot]] = [B[pivot]!, B[k]!];
    for (let r = k + 1; r < n; r++) {
      const factor = A[r]![k]! / A[k]![k]!;
      if (factor === 0) continue;
      for (let c = k; c < n; c++) A[r]![c] = A[r]![c]! - factor * A[k]![c]!;
      for (let c = 0; c < m; c++) B[r]![c] = B[r]![c]! - factor * B[k]![c]!;
    }
  }
  const X = zeros(n, m);
  for (let k = n - 1; k >= 0; k--) for (let c = 0; c < m; c++) {
    let sum = B[k]![c]!;
    for (let j = k + 1; j < n; j++) sum -= A[k]![j]! * X[j]![c]!;
    X[k]![c] = sum / A[k]![k]!;
  }
  return X;
}

/** The lateral stiffness of a wall standing on its base: its storeys as Timoshenko beams, its turns condensed out. */
function lateralStiffness(segments: readonly { length: number; ei: number; ga: number }[]): Matrix {
  const nodes = segments.length, full = zeros(2 * nodes); // u and φ at the top of each segment; the base held.
  segments.forEach(({ length: l, ei, ga }, s) => {
    const phi = 12 * ei / (ga * l * l), c = ei / ((1 + phi) * l ** 3);
    const k = [[12, 6 * l, -12, 6 * l], [6 * l, (4 + phi) * l * l, -6 * l, (2 - phi) * l * l], [-12, -6 * l, 12, -6 * l], [6 * l, (2 - phi) * l * l, -6 * l, (4 + phi) * l * l]];
    // The bottom of segment s is the top of s - 1, or the base.
    const dofs = [s > 0 ? 2 * (s - 1) : -1, s > 0 ? 2 * (s - 1) + 1 : -1, 2 * s, 2 * s + 1];
    dofs.forEach((i, a) => { if (i >= 0) dofs.forEach((j, b) => { if (j >= 0) full[i]![j] = full[i]![j]! + c * k[a]![b]!; }); });
  });
  const u = Array.from({ length: nodes }, (_, n) => 2 * n), phi = Array.from({ length: nodes }, (_, n) => 2 * n + 1);
  const pick = (rows: number[], columns: number[]) => rows.map((r) => columns.map((c) => full[r]![c]!));
  const kuu = pick(u, u), kup = pick(u, phi), kpu = pick(phi, u), kpp = pick(phi, phi);
  const reduced = solve(kpp, kpu); // Kφφ⁻¹ Kφu
  return kuu.map((row, i) => row.map((value, j) => value - kup[i]!.reduce((sum, term, k) => sum + term * reduced[k]![j]!, 0)));
}

/**
 * The simplified method of the E.070 (24.5): each wall a cantilever from its base to the top of the building, of the
 * stiffness of its transformed section in each storey (24.6), bending and shear, held by a rigid diaphragm at each level;
 * no lintel couples them. The walls' lateral stiffnesses, their turns condensed out, assembled on the three movements of
 * each diaphragm and solved for the forces of each case (24.5: the torsions there are and those the code adds, already in
 * the loads). A wall's shear in a storey is what the levels above give it, its moment at the foot of the storey that by
 * the heights. Static cases only; it gives no axial force of the earthquake, as walls that are not coupled.
 */
export class SimplifiedMasonryStrategy implements SpatialStructuralAnalysisStrategy {
  readonly engine = 'simplified' as const;

  async analyze(model: SpatialStructuralModel): Promise<SpatialStaticAnalysisResult> {
    assertPierWalls(model, 'El método simplificado');
    if (model.frames?.length) throw new Error('El método simplificado es de muros de albañilería: no incluye pórticos.');
    if (model.modalSpectral) throw new Error('El método simplificado usa el análisis estático de la E.030: elige el método estático en Análisis sísmico, o usa otro motor para el modal espectral.');
    if (model.sillFrames?.length) throw new Error('El método simplificado no puede considerar los alféizares integrados, como pide la E.070 24.4: aíslalos o usa otro motor.');
    const diagnostics = model.lintels.length ? [`El método simplificado no considera el acoplamiento de ${model.lintels.length} dinteles (E.070 24.5): sus muros trabajan en voladizo y los dinteles no reciben fuerzas de sismo.`] : [];
    const nodes = new Map(model.nodes.map((node) => [node.id, node]));
    const floors = [...model.floorConstraints].sort((a, b) => nodes.get(a.masterNodeId)!.z - nodes.get(b.masterNodeId)!.z);
    const index = new Map(floors.map((floor, k) => [floor.levelId, k]));
    const elevation = (k: number) => k < 0 ? model.baseElevation : nodes.get(floors[k]!.masterNodeId)!.z;
    const n = floors.length;

    // Each wall: its storeys from the lowest it stands in, where it is, and its lateral stiffness.
    const byWall = new Map<string, SpatialWallPierElement[]>();
    for (const pier of model.wallPiers) byWall.set(pier.wallId, [...(byWall.get(pier.wallId) ?? []), pier]);
    const walls = [...byWall.entries()].map(([wallId, piers]) => {
      const own = [...piers].sort((a, b) => index.get(a.levelId)! - index.get(b.levelId)!);
      const levels = own.map((pier) => index.get(pier.levelId)!);
      if (levels.some((level, k) => k > 0 && level !== levels[k - 1]! + 1)) throw new Error(`El muro ${wallId} no es continuo en altura: el método simplificado necesita cada muro de su base hacia arriba sin interrupciones.`);
      const segments = own.map((pier, k) => {
        const { elasticModulus: e, shearModulus: g } = pier.section.material, shearArea = pier.section.analysisShearArea ?? pier.section.effectiveShearArea;
        const length = elevation(levels[k]!) - elevation(levels[k]! - 1);
        if (![length, e, g, pier.section.bendingInertia, shearArea].every((value) => Number.isFinite(value) && value > 0)) throw new Error(`Rigidez inválida para ${wallId}/${pier.levelId}.`);
        return { length, ei: e * pier.section.bendingInertia, ga: g * shearArea };
      });
      const where = own.map((pier) => nodes.get(pier.endNodeId)!);
      return { wallId, piers: own, levels, where, direction: own[0]!.direction, stiffness: lateralStiffness(segments) };
    });

    // How each wall's level moves with its diaphragm: along X, ux − θ·y; along Y, uy + θ·x. Global dofs 3k, 3k+1, 3k+2.
    const coupling = (wall: (typeof walls)[number], j: number): [number, number][] => {
      const k = wall.levels[j]!, at = wall.where[j]!;
      return wall.direction === 'x' ? [[3 * k, 1], [3 * k + 2, -at.y]] : [[3 * k + 1, 1], [3 * k + 2, at.x]];
    };
    const global = zeros(3 * n);
    for (const wall of walls) wall.stiffness.forEach((row, i) => row.forEach((value, j) => {
      for (const [p, a] of coupling(wall, i)) for (const [q, b] of coupling(wall, j)) global[p]![q] = global[p]![q]! + a * value * b;
    }));

    // Every case at once: the forces at each level about the origin.
    const loadsOf = (caseId: string) => floors.map((floor) => model.loads.filter((load) => load.caseId === caseId && load.levelId === floor.levelId).reduce((sum, load) => {
      const node = nodes.get(load.nodeId)!;
      return { fx: sum.fx + load.fx, fy: sum.fy + load.fy, mz: sum.mz + load.mz + node.x * load.fy - node.y * load.fx };
    }, { fx: 0, fy: 0, mz: 0 }));
    const loads = model.loadCaseIds.map(loadsOf);
    const rhs = zeros(3 * n, model.loadCaseIds.length);
    loads.forEach((levels, c) => levels.forEach((load, k) => { rhs[3 * k]![c] = load.fx; rhs[3 * k + 1]![c] = load.fy; rhs[3 * k + 2]![c] = load.mz; }));
    const displacement = n ? solve(global, rhs) : [];

    const cases = model.loadCaseIds.map((caseId, c): SpatialStaticCaseResult => {
      const u = (dof: number) => displacement[dof]![c]!;
      const wallActions: WallStoryAction[] = [];
      let baseReaction = { fx: 0, fy: 0, mz: 0 };
      for (const wall of walls) {
        // Its displacement at each level, the forces the diaphragms put on it there, and from them its shear and moment.
        const own = wall.levels.map((_, j) => coupling(wall, j).reduce((sum, [dof, factor]) => sum + factor * u(dof), 0));
        const forces = wall.stiffness.map((row) => row.reduce((sum, value, j) => sum + value * own[j]!, 0));
        wall.piers.forEach((pier, j) => {
          const shear = forces.slice(j).reduce((sum, force) => sum + force, 0);
          const foot = elevation(wall.levels[j]! - 1), moment = forces.reduce((sum, force, i) => i >= j ? sum + force * (elevation(wall.levels[i]!) - foot) : sum, 0);
          wallActions.push({ wallId: wall.wallId, levelId: pier.levelId, direction: pier.direction, shear: Math.abs(shear), moment: Math.abs(moment), signedShear: shear, signedMoment: moment,
            axial: 0, signedAxial: 0, station: 'bottom' });
          if (j === 0) {
            const at = wall.where[0]!;
            baseReaction = wall.direction === 'x' ? { fx: baseReaction.fx + shear, fy: baseReaction.fy, mz: baseReaction.mz - at.y * shear }
              : { fx: baseReaction.fx, fy: baseReaction.fy + shear, mz: baseReaction.mz + at.x * shear };
          }
        });
      }
      const levels = floors.map((floor, k) => {
        const master = nodes.get(floor.masterNodeId)!, [ux, uy, rz] = [u(3 * k), u(3 * k + 1), u(3 * k + 2)];
        return { levelId: floor.levelId, ux: ux - rz * master.y, uy: uy + rz * master.x, rz };
      });
      const appliedResultant = loads[c]!.reduce((sum, load) => ({ fx: sum.fx + load.fx, fy: sum.fy + load.fy, mz: sum.mz + load.mz }), { fx: 0, fy: 0, mz: 0 });
      const equilibriumError = resultantError(model.nodes, appliedResultant, baseReaction);
      const converged = levels.every((level) => [level.ux, level.uy, level.rz].every(Number.isFinite)) && wallActions.every((action) => Number.isFinite(action.shear) && Number.isFinite(action.moment));
      return { caseId, appliedResultant, baseReaction, equilibriumError, converged, levels, wallActions };
    });
    return { engine: this.engine, modelId: model.id, cases, diagnostics };
  }
}
