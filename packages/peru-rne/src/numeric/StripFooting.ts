import type { RectangularBeam } from './RectangularBeam.js';

/** Dimensional coefficients of the strip footing, built for the caller's units by an external profile adapter. */
export interface StripFootingParameters {
  /** E.060 (22-2): Mn = 0,42 √f'c Sm, the coefficient scaled to the units. */
  plainFlexureCoefficient: number;
  /** E.060 (22-9): Vn = 0,11 √f'c bw h. */
  plainShearCoefficient: number;
  /** E.060 22.2: least f'c of structural plain concrete, 14 MPa. */
  plainMinimumStrength: number;
  /** E.060 22.7.4: least thickness of a plain concrete footing, 300 mm. */
  plainMinimumThickness: number;
  /** E.060 22.5: concrete cast against the soil counts 50 mm less. */
  castAgainstSoil: number;
  /** E.060 15.7: least height over the bottom reinforcement of a footing on the soil, 300 mm. */
  reinforcedMinimumDepth: number;
  /** E.060 10.5.4: spacing of footing reinforcement at most three times the thickness and 400 mm. */
  maximumSpacing: number;
  /** E.060 9.7.2: the yield strength from which the least steel ratio is 0,0018, 420 MPa. */
  steelRatioReference: number;
  /** Spacings are rounded down to a multiple of this, as built (25 mm). */
  spacingStep: number;
}

/** A continuous footing under a wall: its width B across, its length along the wall, its thickness and the wall's. */
export interface StripFootingGeometry {
  width: number;
  length: number;
  thickness: number;
  wallThickness: number;
  /** A masonry wall bends the footing from halfway between its axis and its face; a concrete one from its face. */
  wall: 'masonry' | 'concrete';
}
/** The bars of a reinforced footing: steel yield strength, bar diameter and area, and cover to the soil. */
export interface StripFootingBars { yieldStrength: number; diameter: number; area: number; cover: number }

export interface PlainStripDesign { effectiveThickness: number; flexureArm: number; moment: number; momentCapacity: number; shear: number; shearCapacity: number }
export interface ReinforcedStripDesign {
  depth: number; flexureArm: number; moment: number;
  /** Undefined when no reinforcement makes the section strong enough. */
  requiredArea: number | undefined;
  minimumArea: number; spacing: number; maximumSpacing: number; providedArea: number;
  shear: number; shearCapacity: number;
  development: number; availableDevelopment: number;
  /** Shrinkage and temperature reinforcement along the wall (9.7). */
  longitudinalSpacing: number;
}

/** E.060 9.3.2: strength reduction of plain concrete, of shear. */
const PLAIN_PHI = 0.65, SHEAR_PHI = 0.85;
/** E.060 9.7.2: least ratios of shrinkage and temperature steel, deformed bars from 420 MPa and below it. */
const STEEL_RATIO = { high: 0.0018, low: 0.002 } as const;

/**
 * E.060:2009 numeric kernel of a continuous footing under a wall, loaded by a uniform net factored pressure, its
 * forces taken over the whole length of the wall. Force, length and stress = force/area must be coherent.
 */
export class StripFooting {
  constructor(private readonly p: StripFootingParameters, private readonly beam: RectangularBeam) {
    for (const n of Object.values(p)) if (!Number.isFinite(n) || n <= 0) throw new Error('Explicit positive dimensional coefficients required');
  }
  /** 15.4.2 and 22.7.5: from the critical section of the moment to the edge of the footing. */
  flexureArm(g: StripFootingGeometry): number {
    return (g.width - g.wallThickness) / 2 + (g.wall === 'masonry' ? g.wallThickness / 4 : 0);
  }
  /** The moment and the shear at a distance from the face of the wall, of the pressure on the part of the footing beyond. */
  private forces(g: StripFootingGeometry, pressure: number, shearAt: number) {
    const line = pressure * g.length, arm = this.flexureArm(g);
    return { arm, moment: line * arm * arm / 2, shear: line * Math.max(0, (g.width - g.wallThickness) / 2 - shearAt) };
  }
  get plainMinimumStrength() { return this.p.plainMinimumStrength; }
  get plainMinimumThickness() { return this.p.plainMinimumThickness; }
  get reinforcedMinimumDepth() { return this.p.reinforcedMinimumDepth; }

  /** Chapter 22: the section 50 mm thinner against the soil, its moment by (22-2) and its shear at h from the wall by (22-9). */
  plain(g: StripFootingGeometry, pressure: number, fc: number): PlainStripDesign {
    const h = g.thickness - this.p.castAgainstSoil, { arm, moment, shear } = this.forces(g, pressure, h);
    return {
      effectiveThickness: h, flexureArm: arm, moment, shear,
      momentCapacity: h > 0 ? PLAIN_PHI * this.p.plainFlexureCoefficient * Math.sqrt(fc) * g.length * h * h / 6 : 0,
      shearCapacity: h > 0 ? PLAIN_PHI * this.p.plainShearCoefficient * Math.sqrt(fc) * g.length * h : 0,
    };
  }

  /**
   * Chapter 15: bars across the footing for the moment at the critical section (no less than the 9.7 ratio), spaced
   * within 10.5.4; the one-way shear at d from the wall (11.12.1.1); the straight development beyond the section (15.6).
   */
  reinforced(g: StripFootingGeometry, pressure: number, fc: number, bars: StripFootingBars): ReinforcedStripDesign {
    const d = g.thickness - bars.cover - bars.diameter / 2, { arm, moment, shear } = this.forces(g, pressure, d);
    const ratio = bars.yieldStrength >= this.p.steelRatioReference ? STEEL_RATIO.high : STEEL_RATIO.low;
    const required = d > 0 ? this.beam.requiredFlexureSteel(moment, fc, bars.yieldStrength, g.length, d) ?? undefined : undefined;
    const minimumArea = ratio * g.length * g.thickness, maximumSpacing = Math.min(3 * g.thickness, this.p.maximumSpacing);
    const spacingFor = (area: number, across: number) => Math.min(maximumSpacing, Math.floor(bars.area * across / area / this.p.spacingStep) * this.p.spacingStep);
    const spacing = required === undefined ? 0 : spacingFor(Math.max(required, minimumArea), g.length);
    return {
      depth: d, flexureArm: arm, moment, requiredArea: required, minimumArea, spacing, maximumSpacing,
      providedArea: spacing > 0 ? bars.area * g.length / spacing : 0,
      shear, shearCapacity: d > 0 ? SHEAR_PHI * this.beam.concreteShear(fc, g.length, d) : 0,
      development: this.beam.straightDevelopment({ fy: bars.yieldStrength, fc, diameter: bars.diameter, cb: bars.cover + bars.diameter / 2, topCast: false, epoxyCoated: false }),
      availableDevelopment: arm - bars.cover,
      longitudinalSpacing: spacingFor(ratio * g.width * g.thickness, g.width),
    };
  }
}
