import {GEOMETRY_LIMIT_RELATIVE_TOLERANCE,meetsGeometricMinimum} from '../../numeric/limits.js';
import {E070MinimumRequirementsMath} from './MinimumRequirementsMath.js';
import {units} from '@app-alba/engineering-units';
import { checkMaximum, checkMinimum, rule } from '../../core/rules.js';
import { stressMpa } from '../../adapters/stressConversions.js';
import type { RuleResult } from '../../core/types.js';
import type { E070SeismicZone2006 } from './metadata.js';
import { areaM2, forceKNValue, lengthM, stressMPaValue } from '../../adapters/measurements.js';
import type { Measure } from '../../adapters/measurements.js';

export interface WallThicknessInput {
  /** Dimensionless numerical precision of imported geometry; zero enforces an exact comparison. */
  geometryRelativeTolerance?:number;
  seismicZone: E070SeismicZone2006;
  clearHeightM: Measure<'length'>;
  effectiveThicknessM: Measure<'length'>;
}

export interface AxialStressInput {
  serviceDeadLoadKN: Measure<'force'>;
  serviceLiveLoadKN: Measure<'force'>;
  wallLengthM: Measure<'length'>;
  effectiveThicknessM: Measure<'length'>;
  clearHeightM: Measure<'length'>;
  fmMpa: Measure<'stress'>;
}

export interface WallDensityInput {
  seismicZoneFactor: number;
  useFactor: number;
  soilFactor: number;
  stories: number;
  floorAreaM2: Measure<'area'>;
  walls: readonly { lengthM: Measure<'length'>; thicknessM: Measure<'length'> }[];
}

export class E070MinimumRequirements2006 {
  private readonly math=new E070MinimumRequirementsMath();
  public minimumWallThickness(clearHeightM: Measure<'length'>, zone: E070SeismicZone2006): number {
    return lengthM(clearHeightM) / (zone === 1 ? 25 : 20);
  }

  public checkWallThickness(input: WallThicknessInput): RuleResult {
    const actual=lengthM(input.effectiveThicknessM),minimum=this.minimumWallThickness(input.clearHeightM,input.seismicZone);
    const relativeTolerance=input.geometryRelativeTolerance??GEOMETRY_LIMIT_RELATIVE_TOLERANCE;
    const passes=meetsGeometricMinimum(actual,minimum,relativeTolerance),withinTolerance=passes&&actual<minimum;
    const report=checkMinimum('19.1','Espesor efectivo del muro',actual,minimum,'m',{
      seismicZone:input.seismicZone,geometryRelativeTolerance:relativeTolerance,
      geometryTolerance:Math.abs(minimum)*relativeTolerance,withinGeometryTolerance:withinTolerance,
    },(value,limit)=>meetsGeometricMinimum(value,limit,relativeTolerance));
    return withinTolerance?{...report,message:'Cumple dentro de la tolerancia numérica de la geometría importada.'}:report;
  }

  public allowableAxialStress(fmMpa: Measure<'stress'>, clearHeightM: Measure<'length'>, effectiveThicknessM: Measure<'length'>): number {
    const fm = stressMPaValue(fmMpa);
    return this.math.allowableAxialStress(fm,lengthM(clearHeightM),lengthM(effectiveThicknessM));
  }

  public checkAxialStress(input: AxialStressInput): RuleResult {
    const fm = stressMPaValue(input.fmMpa);
    const stress = this.math.axialStress(units.convert(forceKNValue(input.serviceDeadLoadKN),'kN','N'),units.convert(forceKNValue(input.serviceLiveLoadKN),'kN','N'),units.convert(lengthM(input.wallLengthM),'m','mm'),units.convert(lengthM(input.effectiveThicknessM),'m','mm'));
    const allowable = this.allowableAxialStress(input.fmMpa, input.clearHeightM, input.effectiveThicknessM);
    return checkMaximum('19.1.b', 'Esfuerzo axial máximo de servicio', stress, allowable, 'MPa', { fmMpa: fm });
  }

  public checkConcentratedLoad(forceKN: Measure<'force'>, bearingWidthM: Measure<'length'>, thicknessM: Measure<'length'>, fmMpa: Measure<'stress'>): RuleResult {
    const thickness = lengthM(thicknessM);
    const effectiveWidth = lengthM(bearingWidthM) + 4 * thickness;
    return checkMaximum('19.3', 'Esfuerzo por carga concentrada', stressMpa(forceKNValue(forceKN), effectiveWidth * thickness), 0.375 * stressMPaValue(fmMpa), 'MPa', { effectiveWidthM: effectiveWidth });
  }

  public requiredWallDensity(input: Omit<WallDensityInput, 'floorAreaM2' | 'walls'>): number {
    return this.math.requiredWallDensity(input.seismicZoneFactor,input.useFactor,input.soilFactor,input.stories);
  }

  public checkWallDensity(input: WallDensityInput): RuleResult {
    const provided = this.math.providedWallDensity(input.walls.map(w=>({length:lengthM(w.lengthM),thickness:lengthM(w.thicknessM)})),areaM2(input.floorAreaM2));
    const required = this.requiredWallDensity(input);
    return checkMinimum('19.2.b', 'Densidad mínima de muros reforzados', provided, required, 'ratio', { stories: input.stories });
  }

  /** 20.2: the largest distance, centre to centre, between confinement columns: twice that between the horizontal
   * confinement elements, and 5 m at most. In metres. */
  public maximumConfinedSpacing(horizontalDistanceM: Measure<'length'>): number {
    return Math.min(2 * lengthM(horizontalDistanceM), 5);
  }

  public checkConfinedSpacing(columnSpacingM: Measure<'length'>, horizontalDistanceM: Measure<'length'>): RuleResult {
    return checkMaximum('20.2', 'Separación entre columnas de confinamiento', lengthM(columnSpacingM), this.maximumConfinedSpacing(horizontalDistanceM), 'm');
  }

  public reinforcementRequirement(zone: E070SeismicZone2006, seismicForceShare: number, isPerimeterWall: boolean): RuleResult {
    const required = zone !== 1 ? seismicForceShare >= 0.1 : isPerimeterWall;
    return rule('19.4', 'Muro reforzado', required ? 'warning' : 'notApplicable', required ? 'Este muro debe cumplir los requisitos de albañilería reforzada de la norma.' : 'No se activa el requisito mínimo por la información declarada.', null, null, { seismicForceShare, isPerimeterWall });
  }
}
