import { RectangularBeam } from "../numeric/RectangularBeam.js";
import { rectangularBeamParameters } from "./RneDimensionalParameters.js";
import { units } from "@app-alba/engineering-units";
/** Compatibility boundary only: MPa, mm, kN and kN-m. Prefer RectangularBeam with explicit parameters. */
export class E060RectangularBeam2009 {
  private readonly core = new RectangularBeam(
    rectangularBeamParameters({ force: "N", length: "mm" }),
  );
  beta1(fc: number) {
    return this.core.beta1(fc);
  }
  flexureCapacityKNm(fc: number, fy: number, b: number, d: number, as: number) {
    return units.convert(
      this.core.flexureCapacity(fc, fy, b, d, as),
      "N-mm",
      "kN-m",
    );
  }
  requiredFlexureSteelMm2(
    m: number,
    fc: number,
    fy: number,
    b: number,
    d: number,
  ) {
    return this.core.requiredFlexureSteel(
      units.convert(m, "kN-m", "N-mm"),
      fc,
      fy,
      b,
      d,
    );
  }
  minimumFlexure(fc: number, fy: number, b: number, h: number, d: number) {
    const r = this.core.minimumFlexure(fc, fy, b, h, d);
    return {
      areaMm2: r.area,
      momentKNm: units.convert(r.moment, "N-mm", "kN-m"),
    };
  }
  maximumTensionSteelMm2(
    fc: number,
    fy: number,
    es: number,
    b: number,
    d: number,
  ) {
    return this.core.maximumTensionSteel(fc, fy, es, b, d);
  }
  concreteShearKN(fc: number, b: number, d: number) {
    return units.convert(this.core.concreteShear(fc, b, d), "N", "kN");
  }
  minimumAvPerS(fc: number, fy: number, b: number) {
    return this.core.minimumAvPerS(fc, fy, b);
  }
  shearCapacityKN(
    fc: number,
    fy: number,
    b: number,
    d: number,
    area: number,
    s: number,
  ) {
    return units.convert(
      this.core.shearCapacity(fc, fy, b, d, area, s),
      "N",
      "kN",
    );
  }
  shearLimits(
    fc: number,
    fy: number,
    b: number,
    d: number,
    _area: number,
    v: number,
  ) {
    const r = this.core.shearLimits(fc, fy, b, d, units.convert(v, "kN", "N"));
    return {
      spacingMm: r.spacing,
      maximumVsKN: units.convert(r.maximumVs, "N", "kN"),
      requiredAvPerS: r.requiredAvPerS,
    };
  }
  straightDevelopmentMm(p: {
    fyMPa: number;
    fcMPa: number;
    diameterMm: number;
    cbMm: number;
    topCast: boolean;
    epoxyCoated: boolean;
  }) {
    return this.core.straightDevelopment({
      fy: p.fyMPa,
      fc: p.fcMPa,
      diameter: p.diameterMm,
      cb: p.cbMm,
      topCast: p.topCast,
      epoxyCoated: p.epoxyCoated,
    });
  }
  minimumDepthMm(
    span: number,
    fy: number,
    support: "simple" | "one-continuous" | "both-continuous" | "cantilever",
  ) {
    return this.core.minimumDepth(span, fy, support);
  }
}
