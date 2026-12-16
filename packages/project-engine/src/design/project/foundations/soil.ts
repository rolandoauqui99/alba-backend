import { seismicAllowablePressure, SOIL_SEISMIC_REDUCTION } from '@app-alba/peru-rne';
import { modelValueFrom } from '../../../shared/units.js';

/**
 * What the soil study (EMS) gives the project and how its foundation rests on the soil, as E.050 reads it; in the
 * model units, like every stored value. The soil's capacity is the study's: the application checks against it.
 */
export interface SoilSettings {
  /** Allowable pressure for the service loads (E.050 22.2), from the EMS; undefined until it is given. */
  allowablePressure?: number;
  /** Allowable pressure with the earthquake, when the EMS gives one; otherwise 30 % over the one for service loads (E.060 15.2.4). */
  seismicAllowablePressure?: number;
  /** Depth of foundation Df, from the natural ground to the base of the foundation (E.050 26.1). */
  depth: number;
  /**
   * How far the finished floor of the first storey, the ±0.00 of the project, stands above the natural ground: from the
   * topography and the architecture. The footing is that much deeper below the floor than Df, and the sobrecimiento
   * rises that much out of the ground. The default when none is given.
   */
  floorAboveGround?: number;
  /** The foundation rests on rock, where the professional in charge sets the depth (E.050 26.2). */
  onRock: boolean;
  /** Average unit weight of the foundation and the fill over it, between the base and the ground. */
  unitWeight: number;
  /** Modulus of subgrade reaction ks, from the EMS: the springs of the soil a model of the foundation on it takes. Undefined until it is given. */
  subgradeModulus?: number;
  /** Thickness of the blinding laid at the bottom of the excavation, where the foundation rests on one; none without. */
  blindingThickness?: number;
  /** How much the soil dug out swells (Norma de Metrados OE.2.1.6, by the kind of soil); undefined until it is given. */
  swellFactor?: number;
  /** Width B of the continuous footing under the walls. */
  footingWidth: number;
  /** Seismic actions taken at 80 % for the soil pressures, as E.060 15.2.4 allows for concrete foundations. */
  reducedSeismic: boolean;
  /** How the continuous footing is built, and its section. */
  footing?: FootingSettings;
  /** How the sobrecimiento over it is built, and its section. */
  plinth?: PlinthSettings;
  /** The foundation beams that tie a wall's footing to those of the walls at its ends, where it needs them. */
  foundationBeam?: FoundationBeamSettings;
}

/** A foundation beam: its section, concrete and bars, the same on both faces, and its stirrups. */
export interface FoundationBeamSettings {
  width: number;
  depth: number;
  concreteStrength: number;
  steelYield: number;
  barDiameter: number;
  stirrupDiameter: number;
  /** To the stirrups, in contact with the soil: 40 mm for bars of 5/8" and less (E.060 7.7.1 b). */
  cover: number;
}

/**
 * The continuous footing under the walls: of plain concrete, cyclopean included (E.060 Chapter 22 by E.070 2.2), or
 * reinforced (E.060 Chapter 15); its thickness and concrete, and the bars and cover of a reinforced one.
 */
export interface FootingSettings {
  kind: 'plain' | 'reinforced';
  thickness: number;
  concreteStrength: number;
  steelYield: number;
  barDiameter: number;
  /** To the soil: 70 mm for concrete cast against it and permanently exposed to it (E.060 7.7.1 a). */
  cover: number;
}

/**
 * The sobrecimiento between the footing and the wall: of plain concrete, cyclopean included, or reinforced (the
 * sobrecimiento armado of E.060 15.2.4); its section, concrete and bars, and the bars of the confinement columns that
 * the foundation anchors (E.070 21.4).
 */
export interface PlinthSettings {
  kind: 'plain' | 'reinforced';
  width: number;
  concreteStrength: number;
  steelYield: number;
  barDiameter: number;
  barCount: number;
  stirrupDiameter: number;
  /** In permanent contact with the soil: 40 mm for bars of 5/8" and less (E.060 7.7.1 b). */
  cover: number;
  /** The vertical bars of the confinement columns. */
  columnBarDiameter: number;
}

export const DEFAULT_SOIL: SoilSettings = {
  depth: modelValueFrom(0.8, 'length', 'm'), floorAboveGround: modelValueFrom(0.15, 'length', 'm'), onRock: false, unitWeight: modelValueFrom(20, 'volumetricWeight', 'kN/m3'),
  footingWidth: modelValueFrom(0.6, 'length', 'm'), reducedSeismic: false,
};

export const DEFAULT_FOOTING: FootingSettings = {
  kind: 'plain', thickness: modelValueFrom(0.6, 'length', 'm'), concreteStrength: modelValueFrom(14, 'stress', 'MPa'),
  steelYield: modelValueFrom(420, 'stress', 'MPa'), barDiameter: modelValueFrom(12.7, 'length', 'mm'), cover: modelValueFrom(70, 'length', 'mm'),
};

export const DEFAULT_PLINTH: PlinthSettings = {
  kind: 'plain', width: modelValueFrom(0.15, 'length', 'm'), concreteStrength: modelValueFrom(14, 'stress', 'MPa'),
  steelYield: modelValueFrom(420, 'stress', 'MPa'), barDiameter: modelValueFrom(9.5, 'length', 'mm'), barCount: 4, stirrupDiameter: modelValueFrom(6, 'length', 'mm'),
  cover: modelValueFrom(40, 'length', 'mm'), columnBarDiameter: modelValueFrom(12.7, 'length', 'mm'),
};

export const DEFAULT_FOUNDATION_BEAM: FoundationBeamSettings = {
  width: modelValueFrom(0.25, 'length', 'm'), depth: modelValueFrom(0.6, 'length', 'm'), concreteStrength: modelValueFrom(21, 'stress', 'MPa'),
  steelYield: modelValueFrom(420, 'stress', 'MPa'), barDiameter: modelValueFrom(15.9, 'length', 'mm'), stirrupDiameter: modelValueFrom(9.5, 'length', 'mm'),
  cover: modelValueFrom(40, 'length', 'mm'),
};

/** The project's soil, or the defaults when it has none yet. */
export const soilOf = (settings: { soil?: SoilSettings }): SoilSettings => settings.soil ?? DEFAULT_SOIL;
/** Its foundation beams, or the default ones. */
export const foundationBeamOf = (soil: SoilSettings): FoundationBeamSettings => soil.foundationBeam ?? DEFAULT_FOUNDATION_BEAM;
/** Its footing, or the default one. */
export const footingOf = (soil: SoilSettings): FootingSettings => soil.footing ?? DEFAULT_FOOTING;
/** The allowable pressure with earthquake: the EMS's, or, when it gives none, 30 % over the one for service (E.060 15.2.4). */
export const seismicAllowableOf = (soil: SoilSettings & { allowablePressure: number }) => soil.seismicAllowablePressure ?? seismicAllowablePressure(soil.allowablePressure);
/** What of the seismic actions bears on the soil: all of them, or 80 % when the project takes E.060 15.2.5. */
export const soilSeismicFactor = (soil: SoilSettings) => soil.reducedSeismic ? SOIL_SEISMIC_REDUCTION : 1;
/** How far the finished floor stands above the natural ground: the project's, or a common one to begin with. */
export const floorAboveGroundOf = (soil: SoilSettings): number => soil.floorAboveGround ?? DEFAULT_SOIL.floorAboveGround!;
/**
 * The sobrecimiento as set, and as high as the geometry leaves it: from the top of the footing, Df below the natural
 * ground less the footing's thickness, up to the finished floor, where the masonry begins. Not chosen: zero or less
 * when the footing is thicker than it is buried.
 */
export const plinthOf = (soil: SoilSettings): PlinthSettings & { height: number } => {
  const { height: _stored, ...plinth } = (soil.plinth ?? DEFAULT_PLINTH) as PlinthSettings & { height?: number };
  return { ...plinth, height: floorAboveGroundOf(soil) + soil.depth - footingOf(soil).thickness };
};
/** What of the sobrecimiento the project sets: everything but its height. */
export const plinthSettingsOf = (soil: SoilSettings): PlinthSettings => { const { height: _height, ...plinth } = plinthOf(soil); return plinth; };
