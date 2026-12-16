import { ConsistentUnitSystem, ConsistentUnitSystems, type ConsistentDimension, type ForceLengthUnits } from '@app-alba/engineering-units';

/** @deprecated Alias of ForceLengthUnits, kept for existing callers. */
export type StructuralUnitSelection = ForceLengthUnits;

/** Internal units of every structural model, solver input and result: kN and m. */
export const STRUCTURAL_MODEL_UNITS = ConsistentUnitSystems.kN_m;

/** Converts configured F-L quantities to and from the internal kN-m model through the central unit service. */
export class StructuralModelUnits {
  public readonly forceUnit: ForceLengthUnits['force'];
  public readonly lengthUnit: ForceLengthUnits['length'];
  public readonly system: ConsistentUnitSystem;

  public constructor(selection: ForceLengthUnits) {
    this.system = new ConsistentUnitSystem(selection);
    this.forceUnit = selection.force;
    this.lengthUnit = selection.length;
  }

  public force(value: number): number { return this.toModel(value, 'force'); }
  public length(value: number): number { return this.toModel(value, 'length'); }
  public forcePerArea(value: number): number { return this.toModel(value, 'areaLoad'); }
  public forcePerVolume(value: number): number { return this.toModel(value, 'volumetricWeight'); }

  public fromForce(valueKN: number): number { return this.fromModel(valueKN, 'force'); }
  public fromLength(valueM: number): number { return this.fromModel(valueM, 'length'); }
  public fromMoment(valueKNm: number): number { return this.fromModel(valueKNm, 'moment'); }
  /** General F^f L^l conversion, including stiffness, flexibility and fractional height exponents. */
  public fromQuantity(value: number, forcePower: number, lengthPower: number): number {
    return STRUCTURAL_MODEL_UNITS.convertTo(value, { force: forcePower, length: lengthPower }, this.system);
  }

  public toModel(value: number, dimension: ConsistentDimension): number { return this.system.convertTo(value, dimension, STRUCTURAL_MODEL_UNITS); }
  public fromModel(value: number, dimension: ConsistentDimension): number { return STRUCTURAL_MODEL_UNITS.convertTo(value, dimension, this.system); }

  public get labels(): { force: string; length: string; moment: string; stress: string; specificWeight: string } {
    return {
      force: this.system.asciiLabel('force'),
      length: this.system.asciiLabel('length'),
      moment: this.system.asciiLabel('moment'),
      stress: this.system.asciiLabel('stress'),
      specificWeight: this.system.asciiLabel('volumetricWeight'),
    };
  }
}
