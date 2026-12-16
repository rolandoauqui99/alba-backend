/**
 * Ground accelerations of the time-history analysis, always in m/s² with a constant time step, and the one file
 * format they are read from. Pure: text in, records out.
 */
export const STANDARD_GRAVITY = 9.80665;

/** A ground acceleration history: a constant step and its values, m/s². */
export interface GroundMotionComponent {
  dt: number;
  accelerations: readonly number[];
}

/** E.030 47.1–47.2: a set is a pair of orthogonal horizontal components of one event, laid along X and Y. */
export interface GroundMotionPair {
  id: string;
  name: string;
  /** Where it comes from, for the record; nothing is computed from them. */
  event?: string;
  station?: string;
  x: GroundMotionComponent;
  y: GroundMotionComponent;
}

export type AccelerationUnit = 'g' | 'm/s2' | 'cm/s2';
const TO_MPS2: Readonly<Record<AccelerationUnit, number>> = { g: STANDARD_GRAVITY, 'm/s2': 1, 'cm/s2': 0.01 };

/** The format of APP ALBA's ground-motion files, and its version. */
export const RECORD_FORMAT = 'app-alba-registro/1';
const KEYS = new Set(['formato', 'nombre', 'evento', 'estacion', 'unidad', 'dt']);
const NUMBER = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/;
/** Any run of whitespace, a tab included. */
const SEPARATOR = /\s+/;

/** A pair as its file gives it; the project names it with an id when it is added. */
export type GroundMotionPairFile = Omit<GroundMotionPair, 'id'>;

/**
 * A file of the APP ALBA format: a header of `clave valor` lines (formato, unidad and dt required; nombre, evento
 * and estacion optional), then a line `x y` and one row of two accelerations per step, point decimals, separated by
 * whitespace. Read as it is: converted to m/s², never filtered, corrected or trimmed. Anything else is refused,
 * with its line.
 */
export function parseRecordFile(text: string, fileName = 'registro'): GroundMotionPairFile {
  const fail = (line: number | undefined, message: string): never => { throw new Error(`${fileName}${line ? `, línea ${line}` : ''}: ${message}`); };
  const lines = text.replace(/^﻿/, '').split(/\r?\n/);
  const header = new Map<string, string>(), x: number[] = [], y: number[] = [];
  let data = false;
  lines.forEach((raw, index) => {
    const line = raw.trim(), number = index + 1;
    if (!line) return;
    const cells = line.split(SEPARATOR);
    if (!data) {
      if (cells.length === 2 && cells[0]!.toLowerCase() === 'x' && cells[1]!.toLowerCase() === 'y') { data = true; return; }
      // The value is all that follows the first separator: a name may hold commas and spaces.
      const separator = SEPARATOR.exec(line), key = (separator ? line.slice(0, separator.index) : line).toLowerCase();
      const value = separator ? line.slice(separator.index + separator[0].length).trim() : '';
      if (!separator || !KEYS.has(key)) fail(number, `se esperaba una línea "clave valor" de la cabecera (${[...KEYS].join(', ')}) o la línea "x y".`);
      if (header.has(key)) fail(number, `"${key}" aparece dos veces.`);
      header.set(key, value);
      return;
    }
    if (cells.length !== 2) fail(number, `se esperaban 2 valores (x y) y hay ${cells.length}.`);
    if (!cells.every((cell) => NUMBER.test(cell))) fail(number, 'los valores deben ser números con punto decimal.');
    x.push(Number(cells[0])); y.push(Number(cells[1]));
  });
  if (header.get('formato') !== RECORD_FORMAT) fail(undefined, `no es un archivo de registro de APP ALBA: falta "formato ${RECORD_FORMAT}".`);
  const unit = header.get('unidad') as AccelerationUnit | undefined;
  if (!unit || !(unit in TO_MPS2)) fail(undefined, `"unidad" debe ser g, m/s2 o cm/s2.`);
  const dtText = header.get('dt') ?? '';
  if (!NUMBER.test(dtText) || !(Number(dtText) > 0)) fail(undefined, '"dt" debe ser el paso de tiempo en segundos, mayor que cero.');
  if (!data) fail(undefined, 'falta la línea "x y" que inicia los datos.');
  if (x.length < 2) fail(undefined, 'el registro necesita al menos dos instantes.');
  const dt = Number(dtText), factor = TO_MPS2[unit!];
  const component = (values: number[]): GroundMotionComponent => ({ dt, accelerations: values.map((value) => value * factor) });
  const optional = (key: string) => header.get(key) || undefined;
  const event = optional('evento'), station = optional('estacion');
  return { name: optional('nombre') ?? fileName.replace(/\.[^.]+$/, ''), ...(event ? { event } : {}), ...(station ? { station } : {}), x: component(x), y: component(y) };
}

/** The steps between which 5 % and 95 % of the energy of a pair arrives (its Arias intensity): the strong part of the record. */
export function strongMotionSteps(x: readonly number[], y: readonly number[]): { first: number; last: number } {
  const energy = x.map((value, i) => value * value + y[i]! * y[i]!), total = energy.reduce((sum, value) => sum + value, 0), end = x.length - 1;
  if (!(total > 0)) return { first: 0, last: end };
  let arrived = 0, first = 0, last = end;
  for (let i = 0; i <= end; i++) {
    arrived += energy[i]!;
    if (arrived <= 0.05 * total) first = i;
    if (arrived >= 0.95 * total) { last = i; break; }
  }
  return { first, last: Math.min(end, Math.max(last, first + 1)) };
}

/** The peak ground acceleration of a component, m/s². */
export const peakAcceleration = (motion: GroundMotionComponent) => Math.max(...motion.accelerations.map(Math.abs));
/** Its duration, s. */
export const duration = (motion: GroundMotionComponent) => (motion.accelerations.length - 1) * motion.dt;
