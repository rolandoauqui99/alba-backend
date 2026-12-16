import type { ForceLengthUnits } from '@app-alba/engineering-units';
import { rectangularBeamParameters, rneUnitScales } from '../../adapters/RneDimensionalParameters.js';
import type { NormRuleEngine } from '../../core/rules.js';
import { RectangularBeam } from '../../numeric/RectangularBeam.js';
import { e060Rules } from './metadata.js';
import type { StripFootingCheck } from './StripFooting.js';

/** A foundation beam's section and its bars: the longitudinal bar, the same on both faces, and the two-legged stirrup. */
export interface FoundationBeamSection { width: number; depth: number; cover: number; barDiameter: number; barArea: number; stirrupDiameter: number; stirrupArea: number }
/** Its design: the bars on each face, top and bottom, what they resist, and the stirrups' spacing. */
export interface FoundationBeamDesign {
  effectiveDepth: number;
  /** The steel the moment asks; null when the section cannot hold it. */
  requiredArea: number | null;
  minimumArea: number;
  maximumArea: number;
  /** Bars on each face: the earthquake turns either way. */
  bars: number;
  providedArea: number;
  flexureCapacity: number;
  shearCapacity: number;
  /** The steel the shear asks of the stirrups beyond the concrete's, over the most it may. */
  steelShear: number;
  maximumSteelShear: number;
  stirrupSpacing: number;
}

/**
 * A foundation beam by E.060 (2009): a rectangular beam that ties a wall's footing to another's, for the moment and the
 * shear the earthquake makes it carry from one to the other, either way. Flexure by 10.2 with the least steel of 10.5.2
 * and the most of 10.3.4, the same bars on both faces; shear by 11.5. As a tie between footings (21.12.3): its least
 * dimension no less than its clear span over 20, or 400 mm; closed stirrups no farther apart than its least dimension,
 * 300 mm and 16 times its bar, besides what 11.5 asks. In the units it is made for; every check is a ratio.
 */
export class E060FoundationBeam2009 {
  protected readonly rules: NormRuleEngine = e060Rules;
  private readonly beam: RectangularBeam;
  private readonly steelModulus: number;
  /** 21.12.3.2: stirrups no farther apart than 300 mm; a least dimension of span/20 that need not pass 400 mm. */
  private readonly stirrupCap: number;
  private readonly dimensionCap: number;
  public constructor(units: ForceLengthUnits) {
    this.beam = new RectangularBeam(rectangularBeamParameters(units));
    const scales = rneUnitScales(units);
    this.steelModulus = 200000 * scales.stress;
    this.stirrupCap = 300 * scales.length;
    this.dimensionCap = 400 * scales.length;
  }

  public design(section: FoundationBeamSection, moment: number, shear: number, compressiveStrength: number, yieldStrength: number, span: number): StripFootingCheck<FoundationBeamDesign> {
    const { width: b, depth: h, cover, barDiameter, barArea, stirrupDiameter, stirrupArea } = section, fc = compressiveStrength, fy = yieldStrength;
    const d = h - cover - stirrupDiameter - barDiameter / 2;
    if (!(d > 0)) throw new Error('El peralte no deja peralte efectivo con ese recubrimiento y esas barras.');
    const requiredArea = this.beam.requiredFlexureSteel(Math.abs(moment), fc, fy, b, d), minimumArea = this.beam.minimumFlexure(fc, fy, b, h, d).area;
    const maximumArea = this.beam.maximumTensionSteel(fc, fy, this.steelModulus, b, d);
    const bars = Math.max(2, Math.ceil(Math.max(requiredArea ?? maximumArea, minimumArea) / barArea - 1e-9)), providedArea = bars * barArea;
    const flexureCapacity = this.beam.flexureCapacity(fc, fy, b, d, providedArea);
    const limits = this.beam.shearLimits(fc, fy, b, d, shear), steelShear = Math.max(0, Math.abs(shear) / 0.85 - this.beam.concreteShear(fc, b, d));
    const tieSpacing = Math.min(b, h, this.stirrupCap, 16 * barDiameter);
    const stirrupSpacing = Math.min(limits.spacing, (2 * stirrupArea) / limits.requiredAvPerS, tieSpacing);
    const leastDimension = Math.min(b, h), neededDimension = Math.min(span / 20, this.dimensionCap);
    const shearCapacity = this.beam.shearCapacity(fc, fy, b, d, stirrupArea, stirrupSpacing);
    const design: FoundationBeamDesign = { effectiveDepth: d, requiredArea, minimumArea, maximumArea, bars, providedArea, flexureCapacity, shearCapacity, steelShear, maximumSteelShear: limits.maximumVs, stirrupSpacing };
    return { design, checks: [
      requiredArea === null ? this.rules.rule('10.2', 'Flexión de la viga de cimentación', 'fail', 'La sección no alcanza para el momento: aumenta el peralte o el ancho.')
        : this.rules.maximum('10.2', 'Flexión de la viga de cimentación', Math.abs(moment) / flexureCapacity, 1, 'ratio'),
      this.rules.minimum('10.5.2', 'Acero mínimo de la viga de cimentación', providedArea / minimumArea, 1, 'ratio'),
      this.rules.maximum('10.3.4', 'Acero máximo de la viga de cimentación', providedArea / maximumArea, 1, 'ratio'),
      this.rules.maximum('11.5.7.9', 'Corte que toman los estribos', steelShear / limits.maximumVs, 1, 'ratio'),
      this.rules.maximum('11.5', 'Corte de la viga de cimentación', Math.abs(shear) / shearCapacity, 1, 'ratio'),
      this.rules.minimum('21.12.3.2', 'Dimensión mínima de la viga de cimentación', neededDimension > 0 ? leastDimension / neededDimension : 1, 1, 'ratio'),
    ] };
  }
}
