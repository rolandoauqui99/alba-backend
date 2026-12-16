import type { RectangularBeam } from './RectangularBeam.js';

/** Dimensional coefficients of the sobrecimiento, built for the caller's units by an external profile adapter. */
export interface PlinthParameters {
  /** E.060 22.2: least f'c of structural plain concrete, 14 MPa. */
  plainMinimumStrength: number;
  /** E.060 22.6.6.3: least thickness of a plain concrete foundation wall, 200 mm. */
  foundationWallMinimumThickness: number;
  /** E.060 21.12.3.2: stirrups of a foundation beam spaced at most 300 mm (and its least dimension, and 16 db). */
  maximumStirrupSpacing: number;
  /** Spacings are rounded down to a multiple of this, as built (25 mm). */
  spacingStep: number;
}

/** The sobrecimiento under a wall: its width, height and length, and the thickness of the wall it carries. */
export interface PlinthGeometry { width: number; height: number; length: number; wallThickness: number }
/** The bars of a reinforced sobrecimiento: longitudinal bars and their number, stirrups, and cover. */
export interface PlinthBars { yieldStrength: number; diameter: number; area: number; count: number; stirrupDiameter: number; cover: number }

export interface PlainPlinthDesign { slenderness: number; capacity: number; bearingCapacity: number }
export interface ReinforcedPlinthDesign { depth: number; minimumArea: number; providedArea: number; stirrupSpacing: number }

/** E.060 22.4.7: one strength reduction for every strength of plain concrete, bearing included. */
const PLAIN_PHI = 0.65;

/**
 * E.060:2009 numeric kernel of the sobrecimiento: of plain concrete, a foundation wall carrying the wall above it
 * (22.6, 22.5); reinforced, a foundation beam joining the foundation (15.2.4, 21.12.3). Coherent units throughout.
 */
export class Plinth {
  constructor(private readonly p: PlinthParameters, private readonly beam: RectangularBeam) {
    for (const n of Object.values(p)) if (!Number.isFinite(n) || n <= 0) throw new Error('Explicit positive dimensional coefficients required');
  }
  get plainMinimumStrength() { return this.p.plainMinimumStrength; }
  get foundationWallMinimumThickness() { return this.p.foundationWallMinimumThickness; }

  /**
   * 22.6.5: the empirical design of a plain wall, φPn = 0,65 · 0,45 f'c Ag [1 − (lc / 32 h)²], its height lc and its
   * width h; and the bearing of the wall on it, φBn = 0,65 · 0,85 f'c A1, A1 the wall's footprint (22-12).
   */
  plain(g: PlinthGeometry, fc: number): PlainPlinthDesign {
    const slenderness = g.height / (32 * g.width);
    return {
      slenderness,
      capacity: PLAIN_PHI * 0.45 * fc * g.width * g.length * Math.max(0, 1 - slenderness ** 2),
      bearingCapacity: PLAIN_PHI * 0.85 * fc * Math.min(g.wallThickness, g.width) * g.length,
    };
  }

  /**
   * A foundation beam: its longitudinal bars no less than the least flexural steel of 10.5.2, and stirrups spaced at
   * most its least dimension, 300 mm and 16 longitudinal bar diameters (21.12.3.2), rounded down as built.
   */
  reinforced(g: PlinthGeometry, fc: number, bars: PlinthBars): ReinforcedPlinthDesign {
    const depth = g.height - bars.cover - bars.stirrupDiameter - bars.diameter / 2;
    const limit = Math.min(g.width, g.height, this.p.maximumStirrupSpacing, 16 * bars.diameter);
    return {
      depth,
      minimumArea: depth > 0 ? this.beam.minimumFlexure(fc, bars.yieldStrength, g.width, g.height, depth).area : Number.POSITIVE_INFINITY,
      providedArea: bars.count * bars.area,
      stirrupSpacing: Math.floor(limit / this.p.spacingStep) * this.p.spacingStep,
    };
  }

  /** The straight length a vertical bar in tension needs, and the length the foundation has under it for one. */
  anchorage(foundationHeight: number, cover: number, bar: { yieldStrength: number; diameter: number }, fc: number): { development: number; available: number } {
    return {
      development: this.beam.straightDevelopment({ fy: bar.yieldStrength, fc, diameter: bar.diameter, cb: cover + bar.diameter / 2, topCast: false, epoxyCoated: false }),
      available: foundationHeight - cover,
    };
  }
}
