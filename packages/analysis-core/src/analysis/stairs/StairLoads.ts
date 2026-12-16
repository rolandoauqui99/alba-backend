/**
 * The gravity loads of a stair, as the strip of one flight carries them: a slab between its two supports, made of
 * landings, level, and flights, inclined, one after another along its run. Loads per unit of plan area; the strip's
 * reactions per unit of its width. Pure numbers in one consistent system: lengths, a unit weight in force per volume,
 * area loads in force per area.
 */

/** A level part of the strip: a landing, as thick as the stair's waist. */
export interface StairLanding { kind: 'landing'; run: number }
/** An inclined part: its steps, each of a riser and a tread, over its run in plan. */
export interface StairFlight { kind: 'flight'; run: number; riser: number; tread: number }
export type StairSegment = StairLanding | StairFlight;

export interface StairStrip {
  /** From the start support to the end one. */
  segments: readonly StairSegment[];
  /** The thickness of the slab under the steps (the garganta), the landings' too. */
  waist: number;
  /** Of the concrete. */
  unitWeight: number;
  /** Per plan area, on landings and flights alike. */
  finishes: number;
  live: number;
}

/** A part of the strip, where it is along the run and what it weighs per plan area. */
export interface StairSegmentLoad { kind: StairSegment['kind']; from: number; to: number; selfWeight: number; dead: number; live: number }
/** What each support carries per unit of the strip's width: dead and live, apart. */
export interface StairReaction { dead: number; live: number }
export interface StairStripLoads { span: number; segments: readonly StairSegmentLoad[]; start: StairReaction; end: StairReaction }

/**
 * The own weight of a flight per plan area: its steps, half a riser deep on average, and its waist, longer than its
 * plan by the slope, γ (cp / 2 + t √(1 + (cp / p)²)).
 */
export function flightSelfWeight(riser: number, tread: number, waist: number, unitWeight: number): number {
  for (const value of [riser, tread, waist, unitWeight]) if (!(Number.isFinite(value) && value > 0)) throw new RangeError('Escalera: contrapaso, paso, garganta y peso unitario deben ser positivos.');
  return unitWeight * (riser / 2 + waist * Math.hypot(1, riser / tread));
}

/** The loads of the strip, part by part, and the reactions of the strip simply supported at its two ends. */
export function stairStripLoads(strip: StairStrip): StairStripLoads {
  if (!strip.segments.length) throw new RangeError('Escalera: el tramo no tiene descansos ni tramos inclinados.');
  for (const value of [strip.waist, strip.unitWeight]) if (!(Number.isFinite(value) && value > 0)) throw new RangeError('Escalera: garganta y peso unitario deben ser positivos.');
  for (const value of [strip.finishes, strip.live]) if (!(Number.isFinite(value) && value >= 0)) throw new RangeError('Escalera: acabados y sobrecarga no pueden ser negativos.');
  let at = 0;
  const segments = strip.segments.map((segment): StairSegmentLoad => {
    if (!(Number.isFinite(segment.run) && segment.run > 0)) throw new RangeError('Escalera: cada parte debe tener longitud en planta positiva.');
    // A landing is a level slab: its waist, γ t.
    const selfWeight = segment.kind === 'flight' ? flightSelfWeight(segment.riser, segment.tread, strip.waist, strip.unitWeight) : strip.unitWeight * strip.waist;
    const from = at;
    at += segment.run;
    return { kind: segment.kind, from, to: at, selfWeight, dead: selfWeight + strip.finishes, live: strip.live };
  });
  const span = at;
  // Each part's load, at its middle, shared between the supports by the lever rule.
  const reaction = (load: (segment: StairSegmentLoad) => number) => segments.reduce((sum, segment) => {
    const total = load(segment) * (segment.to - segment.from), middle = (segment.from + segment.to) / 2;
    return { start: sum.start + total * (span - middle) / span, end: sum.end + total * middle / span };
  }, { start: 0, end: 0 });
  const dead = reaction((segment) => segment.dead), live = reaction((segment) => segment.live);
  return { span, segments, start: { dead: dead.start, live: live.start }, end: { dead: dead.end, live: live.end } };
}
