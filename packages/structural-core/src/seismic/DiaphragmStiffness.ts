/**
 * Stiffness of the rigid diaphragms from their flexibility: what unit loads at the masters measure. Pure algebra:
 * no model, no engine. kN, m and rad, as the model.
 */
export type DiaphragmDof = 'ux' | 'uy' | 'rz';
export const DIAPHRAGM_DOFS: readonly DiaphragmDof[] = ['ux', 'uy', 'rz'];

/**
 * Displacements of every master under a unit load at each: entry [3i + a][3j + b] is DOF a of floor i under a unit
 * load in DOF b of floor j. Floors bottom to top.
 */
export interface DiaphragmFlexibility {
  levelIds: readonly string[];
  matrix: readonly (readonly number[])[];
}

/** One direction condensed: the other DOFs of every floor left free, as when the load acts only in it. */
export interface CondensedStiffness {
  levelIds: readonly string[];
  dof: DiaphragmDof;
  matrix: readonly (readonly number[])[];
}

/**
 * The inverse of a flexibility matrix. Scaled by its diagonal first, so that translations and rotations are compared
 * with one dimensionless threshold; it must be reciprocal (Maxwell–Betti) and positive.
 */
export function invertFlexibility(flexibility: readonly (readonly number[])[]): number[][] {
  const n = flexibility.length;
  if (!n || flexibility.some((row) => row.length !== n)) throw new Error('La matriz de flexibilidad debe ser cuadrada.');
  const scale = flexibility.map((row, i) => Math.sqrt(row[i]!));
  if (scale.some((value) => !Number.isFinite(value) || value <= 0)) throw new Error('Flexibilidad no positiva; revisa la estabilidad del modelo.');
  const a = flexibility.map((row, i) => [...row.map((value, j) => value / scale[i]! / scale[j]!), ...flexibility.map((_, j) => i === j ? 1 : 0)]);
  for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) {
    if (Math.abs(a[i]![j]! - a[j]![i]!) > 1e-5) throw new Error('La respuesta unitaria incumple reciprocidad.');
  }
  for (let i = 0; i < n; i++) {
    // Partial pivoting keeps the elimination stable for the larger, coupled matrices of several floors.
    let pivotRow = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(a[r]![i]!) > Math.abs(a[pivotRow]![i]!)) pivotRow = r;
    if (pivotRow !== i) [a[i], a[pivotRow]] = [a[pivotRow]!, a[i]!];
    const pivot = a[i]![i]!;
    if (Math.abs(pivot) <= 1e-12) throw new Error('Matriz de flexibilidad singular o mal condicionada.');
    for (let k = 0; k < 2 * n; k++) a[i]![k]! /= pivot;
    for (let j = 0; j < n; j++) {
      if (j === i) continue;
      const factor = a[j]![i]!;
      if (factor) for (let k = 0; k < 2 * n; k++) a[j]![k]! -= factor * a[i]![k]!;
    }
  }
  return a.map((row, i) => row.slice(n).map((value, j) => value / scale[i]! / scale[j]!));
}

/** The flexibility matrix, once it is known to hold three DOFs for each diaphragm. */
function threeDofs(flexibility: DiaphragmFlexibility): readonly (readonly number[])[] {
  if (flexibility.matrix.length !== 3 * flexibility.levelIds.length) throw new Error('La flexibilidad no corresponde a tres grados de libertad por diafragma.');
  return flexibility.matrix;
}

/** The stiffness of the diaphragms, 3n by 3n in the order of the flexibility: ux, uy, rz of each floor, bottom to top. */
export function diaphragmStiffness(flexibility: DiaphragmFlexibility): number[][] {
  return invertFlexibility(threeDofs(flexibility));
}

/** The block of one DOF of every floor. */
function block(flexibility: DiaphragmFlexibility, dof: DiaphragmDof): number[][] {
  const offset = DIAPHRAGM_DOFS.indexOf(dof), matrix = threeDofs(flexibility);
  return flexibility.levelIds.map((_, i) => flexibility.levelIds.map((__, j) => matrix[3 * i + offset]![3 * j + offset]!));
}

/**
 * Condensed stiffness of one DOF: loads only in it, the other DOFs free. Statically condensing the 3n stiffness
 * K_aa − K_ab K_bb⁻¹ K_ba is the inverse of the flexibility block of that DOF, which is what is computed.
 */
export function condensedDiaphragmStiffness(flexibility: DiaphragmFlexibility, dof: DiaphragmDof): CondensedStiffness {
  return { levelIds: flexibility.levelIds, dof, matrix: invertFlexibility(block(flexibility, dof)) };
}
