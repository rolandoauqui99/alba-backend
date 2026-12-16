/**
 * A continuous beam on simple supports under uniform and point loads, of constant stiffness: its moments by the
 * three-moment equation, the ends free to turn. What E.060 8.3.1 lets gravity loads be analysed with when the
 * coefficients of 8.3.3 do not apply, with the live load laid out as 8.9.2 allows. Coherent units throughout.
 */

/** A load at a point of a span: how far from its start, and how much. */
export interface PointLoad { at: number; load: number }
/** A point load of a span with its dead and live parts, both factored. */
export interface LoadedPoint { at: number; dead: number; live: number }
/** A span: its length, its uniform loads per length and its point loads, dead and live, all factored. */
export interface LoadedSpan { length: number; dead: number; live: number; points?: readonly LoadedPoint[] }
/** What the beam carries under one layout of loads: the moment at each support, and in each span its largest positive moment and its end shears. */
export interface BeamForces {
  /** At each support, 0 to n; hogging negative. */
  supportMoments: readonly number[];
  spans: readonly { positive: number; at: number; shearStart: number; shearEnd: number }[];
}
/** The worst over every layout: the most hogging moment at each support, the most sagging in each span, the largest shear at each span end. */
export interface BeamEnvelope {
  negative: readonly number[];
  positive: readonly number[];
  shear: readonly { start: number; end: number }[];
}

/**
 * The moments and shears of the beam under a uniform load per span and point loads in it, by the three-moment equation
 * (Thomas algorithm): 6 A x̄ / L is w L³ / 4 for the uniform load and P a (L² − a²) / L for a point load at a from the
 * span's far end.
 */
export function continuousBeam(lengths: readonly number[], loads: readonly number[], points: readonly (readonly PointLoad[])[] = []): BeamForces {
  const n = lengths.length;
  if (!n || lengths.some((length) => !(length > 0)) || loads.length !== n) throw new Error('Explicit positive spans and one load per span required');
  const pointsOf = (i: number) => points[i] ?? [];
  // Of a span, the load term at its end (`fromStart` false: measured from its start) or at its start.
  const term = (i: number, atEnd: boolean) => {
    const L = lengths[i]!;
    return loads[i]! * L ** 3 / 4 + pointsOf(i).reduce((sum, { at, load }) => { const far = atEnd ? at : L - at; return sum + load * far * (L * L - far * far) / L; }, 0);
  };
  // Unknowns: the moments at the n − 1 interior supports.
  const m = n - 1, moments = new Array<number>(n + 1).fill(0);
  if (m > 0) {
    const a = new Array<number>(m), b = new Array<number>(m), c = new Array<number>(m), r = new Array<number>(m);
    for (let i = 0; i < m; i++) {
      const left = lengths[i]!, right = lengths[i + 1]!;
      a[i] = left; b[i] = 2 * (left + right); c[i] = right;
      r[i] = -(term(i, true) + term(i + 1, false));
    }
    for (let i = 1; i < m; i++) { const f = a[i]! / b[i - 1]!; b[i] = b[i]! - f * c[i - 1]!; r[i] = r[i]! - f * r[i - 1]!; }
    for (let i = m - 1; i >= 0; i--) moments[i + 1] = (r[i]! - (i < m - 1 ? c[i]! * moments[i + 2]! : 0)) / b[i]!;
  }
  const spans = lengths.map((length, i) => {
    const w = loads[i]!, left = moments[i]!, right = moments[i + 1]!, own = [...pointsOf(i)].sort((p, q) => p.at - q.at);
    const total = w * length + own.reduce((sum, p) => sum + p.load, 0);
    const shearStart = w * length / 2 + own.reduce((sum, p) => sum + p.load * (length - p.at) / length, 0) + (right - left) / length;
    const moment = (x: number) => left + shearStart * x - w * x * x / 2 - own.reduce((sum, p) => sum + (x > p.at ? p.load * (x - p.at) : 0), 0);
    // The largest sagging moment: where the shear is nil in a stretch between point loads, or under a point load.
    const candidates = [0, length, ...own.map((p) => p.at)];
    let before = 0;
    for (let k = 0; k <= own.length; k++) {
      const start = k ? own[k - 1]!.at : 0, end = k < own.length ? own[k]!.at : length, zero = w > 0 ? (shearStart - before) / w : Number.NaN;
      if (zero > start && zero < end) candidates.push(zero);
      if (k < own.length) before += own[k]!.load;
    }
    const at = candidates.reduce((best, x) => moment(x) > moment(best) ? x : best, candidates[0]!);
    return { positive: Math.max(0, moment(at)), at, shearStart, shearEnd: total - shearStart };
  });
  return { supportMoments: moments, spans };
}

/**
 * E.060 8.9.2: the factored dead load on every span with the factored live load on two adjacent spans, each pair of them,
 * or on alternate spans, either set; one span carries it whole. The envelope of them all, point loads with their spans.
 */
export function liveLoadEnvelope(spans: readonly LoadedSpan[]): BeamEnvelope {
  const n = spans.length, lengths = spans.map((span) => span.length);
  const layouts: boolean[][] = n === 1 ? [[true]] : [
    ...Array.from({ length: n - 1 }, (_, k) => spans.map((_, i) => i === k || i === k + 1)),
    spans.map((_, i) => i % 2 === 0), spans.map((_, i) => i % 2 === 1),
  ];
  const negative = new Array<number>(n + 1).fill(0), positive = new Array<number>(n).fill(0), shear = spans.map(() => ({ start: 0, end: 0 }));
  for (const loaded of layouts) {
    const forces = continuousBeam(lengths, spans.map((span, i) => span.dead + (loaded[i] ? span.live : 0)),
      spans.map((span, i) => (span.points ?? []).map((point) => ({ at: point.at, load: point.dead + (loaded[i] ? point.live : 0) }))));
    forces.supportMoments.forEach((moment, i) => { negative[i] = Math.min(negative[i]!, moment); });
    forces.spans.forEach((span, i) => {
      positive[i] = Math.max(positive[i]!, span.positive);
      shear[i] = { start: Math.max(shear[i]!.start, Math.abs(span.shearStart)), end: Math.max(shear[i]!.end, Math.abs(span.shearEnd)) };
    });
  }
  return { negative: negative.map((moment) => -moment), positive, shear };
}
