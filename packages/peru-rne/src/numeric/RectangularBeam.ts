/** Dimensional normative coefficients supplied numerically by an external profile adapter. */
export interface RectangularBeamParameters {
  betaStart: number;
  betaStep: number;
  minimumSteelCoefficient: number;
  crackingCoefficient: number;
  concreteShearCoefficient: number;
  minimumShearCoefficient: number;
  minimumShearStress: number;
  highShearCoefficient: number;
  maximumShearCoefficient: number;
  maximumSpacing: number;
  smallBarDiameter: number;
  minimumDevelopment: number;
  developmentCoefficient: number;
  sqrtStrengthCap: number;
  depthSteelReference: number;
  /** E.060 12.5.2: the 0.24 of ldh, over the units' square root of stress. */
  hookCoefficient: number;
  /** E.060 12.5.1: 150 mm, the least ldh besides 8 db. */
  minimumHook: number;
}
/** E.060:2009 numeric kernel. Force, length and stress=force/area must be coherent. */
export class RectangularBeam {
  constructor(private readonly p: RectangularBeamParameters) {
    for (const n of Object.values(p))
      if (!Number.isFinite(n) || n <= 0)
        throw new Error("Explicit positive dimensional coefficients required");
  }
  beta1(fc: number) {
    return Math.max(
      0.65,
      0.85 - (0.05 * Math.max(0, fc - this.p.betaStart)) / this.p.betaStep,
    );
  }
  flexureCapacity(fc: number, fy: number, b: number, d: number, as: number) {
    const a = (as * fy) / (0.85 * fc * b);
    return a > d ? 0 : 0.9 * as * fy * (d - a / 2);
  }
  /** Mn, without φ: what a face resists when the beam yields, as capacity design takes it. */
  nominalFlexure(fc: number, fy: number, b: number, d: number, as: number) {
    return this.flexureCapacity(fc, fy, b, d, as) / 0.9;
  }
  /**
   * E.060 21.4.3: the shear a beam of an earthquake-resisting system is designed for, the lesser of the shear its
   * nominal end moments give over its clear span with the factored gravity shear, and the gravity shear with the
   * earthquake's amplified by 2.5; never less than the analysis gives.
   */
  capacityShear(i: { negativeMoment: number; positiveMoment: number; clearSpan: number; gravityShear: number; seismicShear: number; analysisShear: number }) {
    const gravity = Math.abs(i.gravityShear);
    return Math.max(Math.abs(i.analysisShear), Math.min((i.negativeMoment + i.positiveMoment) / i.clearSpan + gravity, gravity + 2.5 * Math.abs(i.seismicShear)));
  }
  /**
   * E.060 21.4.4.4–5: the closed hoops of a beam of an earthquake-resisting system. Within twice its depth from each
   * end, no farther apart than d/4 (not less than `floor`), ten times its smallest bar, 24 times the hoop and `cap`;
   * between, no farther than d/2.
   */
  seismicHoops(i: { depth: number; effectiveDepth: number; smallestBar: number; hoop: number; floor: number; cap: number }) {
    return {
      endLength: 2 * i.depth,
      endSpacing: Math.min(Math.max(i.effectiveDepth / 4, i.floor), 10 * i.smallestBar, 24 * i.hoop, i.cap),
      middleSpacing: i.effectiveDepth / 2,
    };
  }
  requiredFlexureSteel(
    moment: number,
    fc: number,
    fy: number,
    b: number,
    d: number,
  ): number | null {
    const q = d * d - (2 * Math.abs(moment)) / (0.9 * 0.85 * fc * b);
    return q < 0 ? null : (0.85 * fc * b * (d - Math.sqrt(q))) / fy;
  }
  minimumFlexure(fc: number, fy: number, b: number, h: number, d: number) {
    return {
      area: (this.p.minimumSteelCoefficient * Math.sqrt(fc) * b * d) / fy,
      moment:
        (1.2 * this.p.crackingCoefficient * Math.sqrt(fc) * b * h * h) / 6,
    };
  }
  maximumTensionSteel(
    fc: number,
    fy: number,
    es: number,
    b: number,
    d: number,
  ) {
    return (
      ((0.75 * 0.85 * this.beta1(fc) * fc) / fy) *
      (0.003 / (0.003 + fy / es)) *
      b *
      d
    );
  }
  concreteShear(fc: number, b: number, d: number) {
    return this.p.concreteShearCoefficient * Math.sqrt(fc) * b * d;
  }
  minimumAvPerS(fc: number, fy: number, b: number) {
    return (
      (Math.max(
        this.p.minimumShearCoefficient * Math.sqrt(fc),
        this.p.minimumShearStress,
      ) *
        b) /
      fy
    );
  }
  shearCapacity(
    fc: number,
    fy: number,
    b: number,
    d: number,
    legArea: number,
    spacing: number,
  ) {
    return (
      0.85 * (this.concreteShear(fc, b, d) + (2 * legArea * fy * d) / spacing)
    );
  }
  shearLimits(fc: number, fy: number, b: number, d: number, shear: number) {
    const vs = Math.max(
      0,
      Math.abs(shear) / 0.85 - this.concreteShear(fc, b, d),
    );
    return {
      spacing:
        Math.min(d / 2, this.p.maximumSpacing) /
        (vs > this.p.highShearCoefficient * Math.sqrt(fc) * b * d ? 2 : 1),
      maximumVs: this.p.maximumShearCoefficient * Math.sqrt(fc) * b * d,
      requiredAvPerS: Math.max(this.minimumAvPerS(fc, fy, b), vs / (fy * d)),
    };
  }
  straightDevelopment(p: {
    fy: number;
    fc: number;
    diameter: number;
    cb: number;
    topCast: boolean;
    epoxyCoated: boolean;
  }) {
    const psi =
      Math.min(1.7, (p.topCast ? 1.3 : 1) * (p.epoxyCoated ? 1.5 : 1)) *
      (p.diameter <= this.p.smallBarDiameter ? 0.8 : 1);
    return Math.max(
      this.p.minimumDevelopment,
      (p.fy * psi * p.diameter) /
        (this.p.developmentCoefficient *
          Math.min(Math.sqrt(p.fc), this.p.sqrtStrengthCap) *
          Math.min(2.5, p.cb / p.diameter)),
    );
  }
  /**
   * E.060 12.5: the development of a bar in tension ending in a standard hook, ldh = 0.24 ψe λ fy / √f'c db, with ψe
   * 1.2 for epoxy-coated bars and λ 1 for normal-weight concrete; not less than 8 db nor 150 mm (the larger of them,
   * as ACI 318 reads). The factors of 12.5.3, which reduce it, are not taken.
   */
  hookedDevelopment(p: { fy: number; fc: number; diameter: number; epoxyCoated: boolean }) {
    return Math.max(
      8 * p.diameter,
      this.p.minimumHook,
      (this.p.hookCoefficient * (p.epoxyCoated ? 1.2 : 1) * p.fy * p.diameter) / Math.min(Math.sqrt(p.fc), this.p.sqrtStrengthCap),
    );
  }
  minimumDepth(
    span: number,
    fy: number,
    support: "simple" | "one-continuous" | "both-continuous" | "cantilever",
  ) {
    return (
      (span /
        {
          simple: 16,
          "one-continuous": 18.5,
          "both-continuous": 21,
          cantilever: 8,
        }[support]) *
      (0.4 + fy / this.p.depthSteelReference)
    );
  }
}
