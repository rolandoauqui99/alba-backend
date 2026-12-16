import type { ConsistentDimension } from '@app-alba/engineering-units';
import type { DiaphragmStiffnessResult } from '../../shared/contracts.js';

/** What converts and names a stored value in the units shown. */
export interface SheetUnits { toDisplay(value: number, dimension: ConsistentDimension): number; unit(dimension: ConsistentDimension): string }

export type StiffnessMatrixId = 'lateralX' | 'lateralY' | 'torsional' | 'full';
export const STIFFNESS_MATRICES: readonly { id: StiffnessMatrixId; label: string }[] = [
  { id: 'lateralX', label: 'Rigidez lateral condensada en X' },
  { id: 'lateralY', label: 'Rigidez lateral condensada en Y' },
  { id: 'torsional', label: 'Rigidez torsional condensada' },
  { id: 'full', label: 'Rigidez de los diafragmas (3n × 3n)' },
];

const DOFS = ['ux', 'uy', 'rz'] as const;
/** The dimension of a term of the 3n matrix: translation with translation, rotation with rotation, or mixed (force per radian). */
const termDimension = (row: number, column: number): ConsistentDimension => {
  const rotations = Number(row % 3 === 2) + Number(column % 3 === 2);
  return rotations === 0 ? 'translationalStiffness' : rotations === 2 ? 'rotationalStiffness' : 'force';
};

/**
 * The chosen matrices in one sheet, a block each: its name, its column labels, its rows; nothing else. In the units of
 * the project, rotations in radians: force over length between translations, force per radian between a translation
 * and a rotation, force by length per radian between rotations.
 */
export function diaphragmStiffnessSheet(result: DiaphragmStiffnessResult, units: SheetUnits, chosen: readonly StiffnessMatrixId[]): { name: string; headers: string[]; rows: (string | number | null)[][] } {
  if (!chosen.length) throw new Error('Elige al menos una matriz.');
  const condensed = (id: Exclude<StiffnessMatrixId, 'full'>, dimension: ConsistentDimension): (string | number)[][] => [
    [STIFFNESS_MATRICES.find((item) => item.id === id)!.label],
    ['Nivel', ...result.levelIds],
    ...result.levelIds.map((levelId, i) => [levelId, ...result[id][i]!.map((value) => units.toDisplay(value, dimension))]),
  ];
  const labels = result.levelIds.flatMap((levelId) => DOFS.map((dof) => `${levelId} ${dof}`));
  const full = (): (string | number)[][] => [
    [STIFFNESS_MATRICES.find((item) => item.id === 'full')!.label],
    ['GDL', ...labels],
    ...labels.map((label, i) => [label, ...result.full[i]!.map((value, j) => units.toDisplay(value, termDimension(i, j)))]),
  ];
  const blocks = STIFFNESS_MATRICES.filter((item) => chosen.includes(item.id)).map((item) =>
    item.id === 'full' ? full() : condensed(item.id, item.id === 'torsional' ? 'rotationalStiffness' : 'translationalStiffness'));
  // The first title heads the sheet; each other block keeps its own above it.
  const [[first, ...firstRows], ...others] = blocks as [(string | number)[][], ...(string | number)[][][]];
  const rows = [...firstRows, ...others.flatMap((block) => [[], ...block])];
  return { name: 'Matrices de rigidez', headers: [String(first![0])], rows: rows.map((row) => row.map((value) => value ?? null)) };
}

type Matrix = readonly (readonly number[])[];
type Cell = string | number | null | { value: number; formula?: string };
interface Section { title: string; headers: string[]; rows: Cell[][]; decimals: (number | null)[] }

/** The inverse of a square matrix, by Gauss–Jordan with partial pivoting. */
function inverse(matrix: Matrix): number[][] {
  const n = matrix.length, a = matrix.map((row, i) => [...row, ...matrix.map((_, j) => Number(i === j))]);
  for (let i = 0; i < n; i++) {
    let pivot = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(a[r]![i]!) > Math.abs(a[pivot]![i]!)) pivot = r;
    [a[i], a[pivot]] = [a[pivot]!, a[i]!];
    const p = a[i]![i]!;
    if (Math.abs(p) <= 1e-300) throw new Error('Matriz singular.');
    for (let k = 0; k < 2 * n; k++) a[i]![k]! /= p;
    for (let r = 0; r < n; r++) if (r !== i) { const f = a[r]![i]!; if (f) for (let k = 0; k < 2 * n; k++) a[r]![k]! -= f * a[i]![k]!; }
  }
  return a.map((row) => row.slice(n));
}
const product = (a: Matrix, b: Matrix): number[][] => a.map((row) => b[0]!.map((_, j) => row.reduce((sum, value, k) => sum + value * b[k]![j]!, 0)));

/**
 * The condensation worked step by step, for a sheet to check it again: the flexibility the unit loads at the masters
 * measured, its inverse the stiffness of the diaphragms, and for each direction chosen its partition into the DOFs
 * loaded (a) and those left free (b), K* = Kaa − Kab·Kbb⁻¹·Kba. Every matrix worked from another as Excel formulas
 * (MINVERSE, MMULT through INDEX), in the units of the project; the stiffness of every term in its own dimension.
 */
export function condensationProcedureSheet(result: DiaphragmStiffnessResult, units: SheetUnits, dofs: readonly ('ux' | 'uy' | 'rz')[]): {
  name: string; headers: string[]; rows: Cell[][]; sections: Section[] } {
  if (!result.flexibility) throw new Error('El resultado no trae la matriz de flexibilidad: vuelve a calcular la rigidez.');
  const n = result.levelIds.length, size = 3 * n, labels = result.levelIds.flatMap((levelId) => DOFS.map((dof) => `${levelId} ${dof}`));
  // Stiffness to the units shown by the dimension of its term; flexibility, by the inverse of it.
  const stiff = (value: number, i: number, j: number) => units.toDisplay(value, termDimension(i, j));
  const flex = (value: number, i: number, j: number) => value / units.toDisplay(1, termDimension(i, j));
  const sections: Section[] = [];
  let row = 0;
  /** Places a block and gives the range of its numbers, fixed. */
  const place = (title: string, rowLabels: readonly string[], columnLabels: readonly string[], cells: Cell[][], decimals: number | null = 3): string => {
    row += (sections.length ? 1 : 0) + 2;
    const first = row + 1, range = `$B$${first}:$${letter(columnLabels.length + 1)}$${first + rowLabels.length - 1}`;
    sections.push({ title, headers: ['', ...columnLabels], rows: rowLabels.map((label, i) => [label, ...cells[i]!]), decimals: [null, ...columnLabels.map(() => decimals)] });
    row += rowLabels.length;
    return range;
  };
  const fRange = place('1) [F]: desplazamientos de los diafragmas por carga unitaria en cada grado de libertad', labels, labels,
    // Of the order of 10⁻⁶: as Excel shows it, not rounded to nothing.
    result.flexibility.map((line, i) => line.map((value, j) => flex(value, i, j))), null);
  const k = result.full;
  const kRange = place('2) [K] = [F]⁻¹: rigidez de los diafragmas', labels, labels,
    k.map((line, i) => line.map((value, j) => ({ value: stiff(value, i, j), formula: `INDEX(MINVERSE(${fRange}),${i + 1},${j + 1})` }))));
  const kFirst = Number(/\$(\d+):/.exec(kRange)![1]);
  const name = { ux: 'X', uy: 'Y', rz: 'θ' } as const;
  dofs.forEach((dof, step) => {
    const offset = DOFS.indexOf(dof), a = result.levelIds.map((_, i) => 3 * i + offset), b = Array.from({ length: size }, (_, i) => i).filter((i) => i % 3 !== offset);
    const pick = (rows: number[], columns: number[]): Cell[][] => rows.map((i) => columns.map((j) => ({ value: stiff(k[i]![j]!, i, j), formula: `${letter(j + 2)}${kFirst + i}` })));
    const label = (indices: number[]) => indices.map((i) => labels[i]!), d = name[dof], s = step * 5 + 3;
    const aa = place(`${s}) [Kaa] - dirección ${d}: grados de libertad cargados`, label(a), label(a), pick(a, a));
    const ab = place(`${s + 1}) [Kab] - dirección ${d}`, label(a), label(b), pick(a, b));
    const bb = place(`${s + 2}) [Kbb] - dirección ${d}: grados de libertad libres`, label(b), label(b), pick(b, b));
    const ba = place(`${s + 3}) [Kba] - dirección ${d}`, label(b), label(a), pick(b, a));
    const model = (rows: number[], columns: number[]) => rows.map((i) => columns.map((j) => k[i]![j]!));
    const coupling = product(product(model(a, b), inverse(model(b, b))), model(b, a));
    const aaFirst = Number(/\$(\d+):/.exec(aa)![1]);
    place(`${s + 4}) [K*] = [Kaa] − [Kab]·[Kbb]⁻¹·[Kba]: ${dof === 'rz' ? 'rigidez torsional condensada' : `rigidez lateral condensada en ${d}`}`, label(a), label(a),
      a.map((i, r) => a.map((j, c) => ({ value: stiff(k[i]![j]! - coupling[r]![c]!, i, j),
        formula: `${letter(c + 2)}${aaFirst + r}-INDEX(MMULT(MMULT(${ab},MINVERSE(${bb})),${ba}),${r + 1},${c + 1})` }))));
  });
  return { name: 'Condensación', headers: [], rows: [], sections };
}

/** The letters of a column of a sheet, from 1: A, …, Z, AA. */
function letter(column: number): string { return column <= 0 ? '' : letter(Math.floor((column - 1) / 26)) + String.fromCharCode(65 + (column - 1) % 26); }
