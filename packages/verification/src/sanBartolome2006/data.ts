import type { VerificationSource } from '../types.js';

/**
 * Á. San Bartolomé, "Ejemplo de aplicación de la Norma E.070 en el diseño de un edificio de albañilería confinada",
 * PUCP, Lima, agosto de 2006: a building of 4 storeys on gravel in Lima. Every number here is the document's own,
 * as printed, in its units: tonnes-force and metres; the columns in tonnes-force and centimetres.
 */
export const SOURCE: VerificationSource = {
  id: 'san-bartolome-2006',
  author: 'Ángel San Bartolomé',
  title: 'Ejemplo de aplicación de la Norma E.070 en el diseño de un edificio de albañilería confinada',
  institution: 'Pontificia Universidad Católica del Perú',
  year: 2006,
  standards: ['E.070 (2006)', 'E.030 (2003)', 'E.060'],
};

/** §2 and §9.1: the materials and the storey. */
export const MATERIALS = {
  fm: 650, vm: 81, thickness: 0.13, clearHeight: 2.4, storyHeight: 2.52,
  fc: 0.175, fy: 4.2, friction: 1, cover: 2, hoopLeg: 0.32,
} as const;

/** §5.2 and §7.1: the factors of the E.030 (2003) the document uses, and the plan. */
export const SEISMIC = { zoneFactor: 0.4, useFactor: 1, soilFactor: 1, amplification: 2.5, moderateR: 6, stories: 4, planArea: 136.51, planX: 16.75, planY: 8.15, height: 10.08 } as const;

export type Direction = 'x' | 'y';
/** A wall: Table 1 (length, how many alike) and Table 7 (Pg = PD + 0.25 PL accumulated, storeys 1 to 4). */
export interface Wall { id: string; direction: Direction; length: number; count: number; concrete?: true; gravity: readonly [number, number, number, number] }
export const WALLS: readonly Wall[] = [
  { id: 'X1', direction: 'x', length: 3.13, count: 2, gravity: [14.20, 10.28, 6.36, 2.44] },
  { id: 'X2', direction: 'x', length: 1.50, count: 2, concrete: true, gravity: [17.72, 12.67, 7.62, 2.57] },
  { id: 'X3', direction: 'x', length: 3.13, count: 2, gravity: [19.89, 14.52, 9.15, 3.78] },
  { id: 'X4', direction: 'x', length: 3.10, count: 2, gravity: [19.93, 14.65, 9.37, 4.09] },
  { id: 'X5', direction: 'x', length: 3.13, count: 2, gravity: [12.62, 9.14, 5.66, 2.18] },
  { id: 'X6', direction: 'x', length: 2.60, count: 2, gravity: [14.28, 10.35, 6.42, 2.49] },
  { id: 'X7', direction: 'x', length: 2.73, count: 1, gravity: [17.18, 12.12, 7.06, 2.00] },
  { id: 'Y1', direction: 'y', length: 2.60, count: 2, gravity: [12.91, 9.40, 5.89, 2.38] },
  { id: 'Y2', direction: 'y', length: 2.60, count: 2, gravity: [12.90, 9.39, 5.88, 2.37] },
  { id: 'Y3', direction: 'y', length: 3.10, count: 2, gravity: [21.69, 15.96, 10.23, 4.50] },
  { id: 'Y4', direction: 'y', length: 3.10, count: 2, gravity: [17.36, 12.73, 8.10, 3.47] },
  { id: 'Y5', direction: 'y', length: 3.10, count: 2, gravity: [19.02, 14.30, 9.58, 4.86] },
  { id: 'Y6', direction: 'y', length: 3.10, count: 2, gravity: [15.15, 11.08, 7.01, 2.94] },
  { id: 'Y7', direction: 'y', length: 4.13, count: 1, gravity: [19.59, 14.18, 8.77, 3.36] },
];
/** §6.1 and Fig. 3: the stair of the typical floor, a strip of a landing, a flight and a landing between A and X7; t/m². */
export const STAIR = { landing: 1.0, flight: 2.0, riser: 0.16, tread: 0.25, waist: 0.12, unitWeight: 2.4, finishes: 0.1, live: 0.2,
  /** §6.1, X2 of the typical floor: the central beam of axis A, between the two X2, that the landings rest on. */
  beamSpan: 2.47,
  published: { flightSelfWeight: 0.53, flightDead: 0.63, landingDead: 0.39, reactionDead: 1.02, reactionLive: 0.40,
    /** "½ (2.47)(1.02 + 0.25x0.4)", of the 3.71 t of X2: what the beam gives each X2 of the stair, with 25 % of its live load. */
    onX2: 0.5 * 2.47 * (1.02 + 0.25 * 0.4) } } as const;

/** §5.2: of the concrete wall X2, the thickness of its section transformed into masonry, t·Ec/Em. */
export const X2_TRANSFORMED_THICKNESS = 0.80;

/** Tables 14 and 15: Ve (t) and Me (t·m) of the moderate earthquake, storeys 1 to 4; Y1 and Y2 share a row. */
export const ELASTIC: Readonly<Record<string, readonly (readonly [number, number])[]>> = {
  X1: [[6.29, 34.22], [6.11, 20.65], [4.16, 8.31], [1.47, 2.80]],
  X2: [[5.46, 15.10], [2.89, 5.28], [2.65, 3.85], [1.80, 3.79]],
  X3: [[5.72, 22.51], [5.53, 13.28], [4.23, 5.94], [2.29, 4.53]],
  X4: [[5.75, 25.68], [5.27, 14.58], [3.73, 5.74], [1.55, 3.46]],
  X5: [[6.38, 28.96], [6.03, 16.92], [4.35, 7.00], [1.91, 3.92]],
  X6: [[5.04, 17.46], [4.94, 10.18], [4.12, 5.46], [2.82, 5.72]],
  X7: [[4.78, 25.78], [3.81, 13.91], [2.04, 4.42], [0.24, 0.62]],
  Y1: [[4.91, 21.30], [3.73, 10.64], [2.50, 3.63], [0.79, 2.25]],
  Y2: [[4.91, 21.30], [3.73, 10.64], [2.50, 3.63], [0.79, 2.25]],
  Y3: [[5.99, 28.04], [4.72, 14.62], [3.10, 5.10], [0.89, 2.45]],
  Y4: [[6.57, 31.57], [5.81, 17.98], [4.12, 7.33], [1.68, 3.40]],
  Y5: [[6.60, 20.82], [7.08, 13.91], [6.25, 8.26], [4.59, 8.07]],
  Y6: [[6.29, 22.02], [6.21, 14.07], [4.91, 7.55], [2.76, 4.47]],
  Y7: [[8.30, 42.36], [7.72, 25.44], [5.51, 11.17], [2.29, 3.76]],
};

/** Table 8: per level, its height, weight and the moderate earthquake's force and storey shear; Wi·hi summed. */
export const LEVELS = [
  { level: 1, height: 2.52, weight: 116.87, force: 8.20, shear: 72.00, severe: 144.00 },
  { level: 2, height: 5.04, weight: 116.87, force: 16.38, shear: 63.80, severe: 127.60 },
  { level: 3, height: 7.56, weight: 116.87, force: 24.57, shear: 47.42, severe: 94.84 },
  { level: 4, height: 10.08, weight: 81.50, force: 22.85, shear: 22.85, severe: 45.70 },
] as const;
/** Tables 11 to 13: the displacements of the centre of mass (m), storeys 1 to 4; the largest drifts and periods. */
export const DISPLACEMENTS = { x: [0.00051, 0.00130, 0.00212, 0.00281], y: [0.000476, 0.00117, 0.00187, 0.00248] } as const;

/** One row of Tables 16 to 20: the wall's design by the moderate earthquake and its forces of the severe one. */
export interface DesignRow { wall: string; story: number; alpha: number; vm: number; allowable: number; factor: number; vu: number; mu: number }
export const DESIGN_ROWS: readonly (DesignRow & { table: string; page: number })[] = [
  ...([['X1', .58, 12.82, 7.05, 2.04, 12.82, 69.81], ['X3', .80, 17.76, 9.76, 3.00, 17.16, 67.53], ['X4', .69, 15.85, 8.72, 2.76, 15.85, 70.88],
    ['X5', .69, 14.27, 7.85, 2.24, 14.27, 64.87], ['X6', .75, 13.55, 7.45, 2.69, 13.55, 46.97], ['X7', .51, 11.28, 6.21, 2.36, 11.28, 60.84]] as const)
    .map(([wall, alpha, vm, allowable, factor, vu, mu]) => ({ wall, story: 1, alpha, vm, allowable, factor, vu, mu, table: '16', page: 21 })),
  ...([['Y1', .60, 11.18, 6.15, 2.28, 11.18, 48.56], ['Y3', .66, 15.76, 8.67, 2.63, 15.76, 73.74], ['Y4', .65, 14.60, 8.03, 2.22, 14.60, 70.08],
    ['Y5', .98, 20.37, 11.20, 3.00, 19.80, 62.46], ['Y6', .88, 17.85, 9.82, 2.84, 17.85, 62.54], ['Y7', .81, 22.12, 12.16, 2.66, 22.12, 112.68]] as const)
    .map(([wall, alpha, vm, allowable, factor, vu, mu]) => ({ wall, story: 1, alpha, vm, allowable, factor, vu, mu, table: '17', page: 21 })),
  ...([['X1', .93, 17.69, 9.73, 2.04, 12.46, 42.13], ['X3', 1, 19.82, 10.90, 3.00, 16.59, 39.84], ['X4', 1, 19.69, 10.83, 2.76, 14.54, 40.24],
    ['X5', 1, 18.58, 10.22, 2.24, 13.51, 37.90], ['X6', 1, 16.07, 8.84, 2.69, 13.29, 27.38], ['X7', .75, 13.57, 7.46, 2.36, 8.99, 32.83]] as const)
    .map(([wall, alpha, vm, allowable, factor, vu, mu]) => ({ wall, story: 2, alpha, vm, allowable, factor, vu, mu, table: '18', page: 22 })),
  ...([['Y1', .91, 14.62, 8.04, 2.28, 8.50, 24.26], ['Y3', 1, 19.99, 11.00, 2.63, 12.41, 38.45], ['Y4', 1, 19.25, 10.59, 2.22, 12.90, 39.92],
    ['Y5', 1, 19.61, 10.79, 3.00, 21.21, 41.73], ['Y6', 1, 18.87, 10.38, 2.84, 17.64, 39.96], ['Y7', 1, 25.00, 13.75, 2.66, 20.53, 67.67]] as const)
    .map(([wall, alpha, vm, allowable, factor, vu, mu]) => ({ wall, story: 2, alpha, vm, allowable, factor, vu, mu, table: '19', page: 22 })),
  ...([['Y1', 1, 15.04, 8.27, 2.28, 5.70, 8.28], ['Y3', 1, 18.67, 10.27, 2.63, 8.15, 13.41], ['Y4', 1, 18.18, 10.00, 2.22, 9.15, 16.27],
    ['Y5', 1, 18.52, 10.19, 3.00, 18.75, 24.78], ['Y6', 1, 17.93, 9.86, 2.84, 13.94, 21.44], ['Y7', 1, 23.76, 13.05, 2.66, 14.66, 29.71]] as const)
    .map(([wall, alpha, vm, allowable, factor, vu, mu]) => ({ wall, story: 3, alpha, vm, allowable, factor, vu, mu, table: '20', page: 23 })),
];
/** Tables 16 to 20: the global shear strength, ΣVm of every wall of the storey, the placas X2 among them. */
export const GLOBAL_STRENGTH = [
  { direction: 'x', story: 1, sum: 181.66, table: '16', page: 21 }, { direction: 'y', story: 1, sum: 204.00, table: '17', page: 21 },
  { direction: 'x', story: 2, sum: 219.15, table: '18', page: 22 }, { direction: 'y', story: 2, sum: 238.92, table: '19', page: 22 },
  { direction: 'y', story: 3, sum: 230.52, table: '20', page: 23 },
] as const;
/** Table 16, note: Vm of the placa X2, by E.060, Vc = 0.53 √f'c t d. */
export const X2_SHEAR_STRENGTH = 10.94;

/** A wall of Tables 21 and 22, its first storey cracked: its data (steps 1 to 6) and its solera (steps 29 and 30). */
export interface CrackedWall {
  wall: string; table: '21' | '22'; page: number; pg: number; vm: number; mu: number; length: number; panel: number; columns: number;
  moment: number; force: number; pc: number; solera: { tension: number; steel: number };
}
/** A column of Tables 21 and 22: what it is, what it carries and the section the document gives it. */
export interface Column {
  wall: string; id: string; position: 'edge' | 'interior'; pt: number;
  tension: number; compression: number; shear: number;
  /** Steps 14 to 18, of an edge column only. */
  design?: { steel: number; placed: number; delta: 0.8 | 1; core: number; friction: number;
    /** Steps 19 to 27, where the section the document prints agrees with its own numbers. */
    section?: { width: number; depth: number; minimumSteel: number; spacing: number; zone: number } };
}
export const CRACKED_WALLS: readonly CrackedWall[] = [
  { wall: 'X1', table: '21', page: 25, pg: 14.20, vm: 12.82, mu: 69.81, length: 3.13, panel: 3.13, columns: 2, moment: 53.66, force: 17.14, pc: 7.10, solera: { tension: 6.41, steel: 1.70 } },
  { wall: 'X3', table: '21', page: 25, pg: 19.89, vm: 17.76, mu: 67.53, length: 3.13, panel: 3.13, columns: 2, moment: 45.15, force: 14.42, pc: 9.95, solera: { tension: 8.88, steel: 2.35 } },
  { wall: 'X4', table: '21', page: 25, pg: 19.93, vm: 15.85, mu: 70.88, length: 3.10, panel: 3.10, columns: 2, moment: 50.91, force: 16.42, pc: 9.97, solera: { tension: 7.93, steel: 2.10 } },
  { wall: 'X6', table: '21', page: 25, pg: 14.28, vm: 13.55, mu: 46.97, length: 2.60, panel: 2.60, columns: 2, moment: 29.90, force: 11.50, pc: 7.14, solera: { tension: 6.78, steel: 1.80 } },
  { wall: 'X7', table: '21', page: 25, pg: 17.18, vm: 11.28, mu: 60.84, length: 2.73, panel: 1.365, columns: 3, moment: 46.63, force: 17.08, pc: 5.73, solera: { tension: 2.82, steel: 0.75 } },
  { wall: 'Y1', table: '22', page: 26, pg: 12.91, vm: 11.18, mu: 48.56, length: 2.60, panel: 2.60, columns: 2, moment: 34.47, force: 13.26, pc: 6.46, solera: { tension: 5.59, steel: 1.48 } },
  { wall: 'Y3', table: '22', page: 26, pg: 21.69, vm: 15.76, mu: 73.74, length: 3.10, panel: 3.10, columns: 2, moment: 53.88, force: 17.38, pc: 10.85, solera: { tension: 7.88, steel: 2.08 } },
  { wall: 'Y5', table: '22', page: 26, pg: 19.02, vm: 20.37, mu: 62.46, length: 3.10, panel: 3.10, columns: 2, moment: 36.79, force: 11.87, pc: 9.51, solera: { tension: 10.19, steel: 2.69 } },
  { wall: 'Y6', table: '22', page: 26, pg: 15.15, vm: 17.85, mu: 62.54, length: 3.10, panel: 3.10, columns: 2, moment: 40.05, force: 12.92, pc: 7.58, solera: { tension: 8.93, steel: 2.36 } },
  { wall: 'Y7', table: '22', page: 26, pg: 19.59, vm: 22.12, mu: 112.68, length: 4.13, panel: 4.13, columns: 2, moment: 84.81, force: 20.54, pc: 9.80, solera: { tension: 11.06, steel: 2.93 } },
];
const s20 = (minimumSteel: number) => ({ width: 13, depth: 20, minimumSteel, spacing: 5, zone: 45 });
const s25 = { width: 13, depth: 25, minimumSteel: 1.35, spacing: 6.25, zone: 45 }, s30 = { width: 13, depth: 30, minimumSteel: 1.62, spacing: 7.5, zone: 45 };
export const COLUMNS: readonly Column[] = [
  { wall: 'X1', id: 'C1', position: 'edge', pt: 3.23, tension: 6.81, compression: 24.24, shear: 6.41, design: { steel: 3.70, placed: 4.00, delta: 1, core: 124, friction: 215, section: s20(1.08) } },
  { wall: 'X1', id: 'C4', position: 'edge', pt: 5.42, tension: 4.62, compression: 24.24, shear: 6.41, design: { steel: 3.09, placed: 3.42, delta: 1, core: 140, friction: 215, section: s20(1.08) } },
  { wall: 'X3', id: 'C3', position: 'edge', pt: 0, tension: 4.47, compression: 24.37, shear: 8.88, design: { steel: 3.74, placed: 4.00, delta: 0.8, core: 155, friction: 298, section: s25 } },
  { wall: 'X4', id: 'C5', position: 'edge', pt: 4.34, tension: 2.11, compression: 26.39, shear: 7.93, design: { steel: 2.81, placed: 2.84, delta: 1, core: 176, friction: 267, section: s25 } },
  { wall: 'X4', id: 'C6', position: 'edge', pt: 0, tension: 6.45, compression: 26.39, shear: 7.93, design: { steel: 4.03, placed: 4.00, delta: 0.8, core: 180, friction: 267, section: s25 } },
  { wall: 'X6', id: 'C7', position: 'edge', pt: 0, tension: 4.36, compression: 18.64, shear: 6.78, design: { steel: 3.12, placed: 3.42, delta: 0.8, core: 106, friction: 228, section: s20(1.08) } },
  { wall: 'X6', id: 'C8', position: 'edge', pt: 3.79, tension: 0.57, compression: 18.64, shear: 6.78, design: { steel: 2.06, placed: 2.00, delta: 1, core: 125, friction: 228, section: s20(1.08) } },
  { wall: 'X7', id: 'C10', position: 'edge', pt: 4.76, tension: 6.59, compression: 22.81, shear: 2.12, design: { steel: 2.44, placed: 2.84, delta: 1, core: 142, friction: 195, section: s20(1.08) } },
  { wall: 'X7', id: 'C12', position: 'interior', pt: 4.90, tension: 0, compression: 0.52, shear: 1.41 },
  { wall: 'Y1', id: 'C1', position: 'edge', pt: 3.55, tension: 3.25, compression: 19.72, shear: 5.59, design: { steel: 2.48, placed: 2.84, delta: 1, core: 112, friction: 195, section: s20(1.08) } },
  { wall: 'Y1', id: 'C2', position: 'edge', pt: 0, tension: 6.80, compression: 19.72, shear: 5.59, design: { steel: 3.47, placed: 4.00, delta: 0.8, core: 100, friction: 195, section: s20(1.08) } },
  // C4 of Y3: the document prints An = 208 for a 13x20 column, whose core is 144; its section is left out.
  { wall: 'Y3', id: 'C4', position: 'edge', pt: 3.55, tension: 2.98, compression: 28.33, shear: 7.88, design: { steel: 3.04, placed: 3.42, delta: 1, core: 179, friction: 265 } },
  { wall: 'Y3', id: 'C5', position: 'edge', pt: 0, tension: 6.53, compression: 28.33, shear: 7.88, design: { steel: 4.04, placed: 4.00, delta: 0.8, core: 203, friction: 265, section: s30 } },
  { wall: 'Y5', id: 'C10', position: 'edge', pt: 4.29, tension: 0, compression: 21.38, shear: 10.19, design: { steel: 2.85, placed: 2.84, delta: 1, core: 128, friction: 343, section: s30 } },
  { wall: 'Y5', id: 'C11', position: 'edge', pt: 0, tension: 2.36, compression: 21.38, shear: 10.19, design: { steel: 3.52, placed: 4.00, delta: 0.8, core: 120, friction: 343, section: s30 } },
  { wall: 'Y6', id: 'C8', position: 'edge', pt: 3.57, tension: 1.77, compression: 20.50, shear: 8.93, design: { steel: 3.00, placed: 3.42, delta: 1, core: 104, friction: 300, section: s25 } },
  { wall: 'Y6', id: 'C9', position: 'edge', pt: 0, tension: 5.34, compression: 20.50, shear: 8.93, design: { steel: 4.00, placed: 4.00, delta: 0.8, core: 109, friction: 300, section: s25 } },
  { wall: 'Y7', id: 'C12', position: 'edge', pt: 8.59, tension: 2.15, compression: 30.34, shear: 11.06, design: { steel: 3.70, placed: 4.00, delta: 1, core: 182, friction: 372, section: s30 } },
  { wall: 'Y7', id: 'C13', position: 'edge', pt: 0, tension: 10.74, compression: 30.34, shear: 11.06, design: { steel: 6.11, placed: 6.58, delta: 0.8, core: 139, friction: 372, section: s30 } },
];
