import { sillHeightOf } from '@app-alba/analysis-core';
import { E060RectangularBeam2009, e030Edition, e060Rules, e070_2006, type RuleResult } from '@app-alba/peru-rne';
import { roofParapetWeight } from '@app-alba/structural-core';
import { assignedMaterial } from '@app-alba/structural-core/materials/MaterialCatalog';
import type { BuildingVerificationInput, StructuralAnalysisResult } from '../../../shared/contracts.js';
import { modelValueIn } from '../../../shared/units.js';
import { measured, planObjects, type PlanObject } from '../geometry.js';
import { parapetHeightOf } from '../objectHeights.js';
import { isOnLevel } from '../objectLevels.js';
import { COLUMNETA, COLUMNETAS, hasColumns, PARAPET_SPACING, parapetBracingOf, SUPPORT_CASE, type ColumnetaId, type ParapetBracing, type ParapetSupport } from '../parapets.js';
import type { ProjectSettings } from '../ProjectDocument.js';
import { seismicFactors } from '../seismicSite.js';
import { analysisLevels, stairBoxLevel, stairBoxLoads } from '../stairBox.js';

/** E.030 Tabla 15: parapets, tanks and machine rooms on the roof. */
const ROOF_ELEMENT = 'roofTankOrParapet' as const;

/**
 * A columneta bracing a non-bearing wall, designed as E.070 31.5 asks (by rational methods, for the load w against
 * the wall) in reinforced concrete by E.060: the load of the masonry it braces and its own, U = 1,0 CS (9.2.3);
 * flexure φMn ≥ Mu with φ = 0,90 (9.3.2.1) and shear φVc ≥ Vu with φ = 0,85 (9.3.2.3) and Vc = 0,17 √f′c b d
 * (11.3.1.1). A cantilever from the base where the wall has no solera; held at both ends under one.
 */
export interface ColumnetaCheck {
  id: ColumnetaId;
  /** Its width along the wall, its depth (the wall's thickness) and d (m); the steel in tension (m²). */
  width: number; depth: number; effectiveDepth: number; tensionSteel: number;
  /** The width of masonry it braces (m); the line loads of the masonry and its own (kN/m). */
  tributary: number; masonryLoad: number; ownLoad: number;
  /** Mu and φMn (kN·m); Vu and φVc (kN); f′c and fy (MPa). */
  moment: number; flexuralCapacity: number; shear: number; shearCapacity: number; fc: number; fy: number;
  flexure: RuleResult; shearResult: RuleResult;
}

/** A non-bearing wall out of its plane (E.070 29.6-29.8, 31.3): a parapet of the roof or a sill built apart. */
export interface ParapetCheck {
  kind: 'parapet' | 'sill';
  handle: string; name: string; support: ParapetSupport;
  /** The storeys it stands on, for a sill; a parapet stands on the roof. */
  levels?: readonly string[];
  /** Its height, its thickness of masonry and the one with its plaster (m). */
  height: number; thickness: number; grossThickness: number;
  /** w (kN/m²), m, a (m), Ms (kN·m/m) and fm (MPa). */
  load: number; coefficient: number; span: number; moment: number; stress: number;
  /** What w is worked from: Z, U, C1 and the specific weight of the masonry (kN/m³); and b/a, the ratio m is read at. */
  factors: { z: number; u: number; c1: number; gamma: number; ratio: number };
  result: RuleResult;
  /** Its columnetas, where it is braced by them. */
  columneta?: ColumnetaCheck;
}

/** Cover from a face to the bars' centre (m). */
const BAR_COVER = 0.03;

/** What the checks of the non-bearing walls share: the site, the plaster, the concrete and the steel. */
function nonBearingContext(settings: ProjectSettings, input: BuildingVerificationInput) {
  const { z, u, error } = seismicFactors(settings.building.seismicParameters);
  if (z === undefined || u === undefined) throw new Error(error ?? 'Faltan los parámetros sísmicos del sitio.');
  const mpa = (value: number) => modelValueIn(value, 'stress', 'MPa');
  return { z, u, plaster: Math.max(0, input.typicalFloor.plasterThickness), e030: e030Edition(settings.building.seismicParameters.edition).nonStructural, input,
    fc: mpa(assignedMaterial(settings.materials, 'concrete').compressiveStrength), fy: mpa(assignedMaterial(settings.materials, 'reinforcement').yieldStrength) };
}

/** A wall out of its plane: w, Ms by Tabla 12 as it is braced, fm against f′t; and its columnetas, where it has them. */
function outOfPlane(context: ReturnType<typeof nonBearingContext>, object: PlanObject, kind: ParapetCheck['kind'], height: number, c1: number, bracing: ParapetBracing, levels?: readonly string[]): ParapetCheck | undefined {
  const measure = measured(object);
  if (!measure || !(height > 0)) return undefined;
  const { z, u, plaster, input } = context, out = e070_2006.outOfPlane, { support, spacing = PARAPET_SPACING } = bracing;
  const thickness = measure.thickness, grossThickness = thickness + 2 * plaster;
  // Tabla 12: a the shorter side braced on four edges, the free edge on three, the height otherwise; b/a.
  const across = hasColumns(support) ? Math.min(spacing, measure.length) : measure.length;
  const span = support === 'columns-solera' ? Math.min(height, across) : support === 'columns' ? across : height;
  const ratio = support === 'columns-solera' ? Math.max(height, across) / span : support === 'columns' ? height / span : 1;
  const load = out.perpendicularLoad({ seismicZoneFactor: z, useFactor: u, elementCoefficient: c1, unitWeightKNm3: input.specificWeights.masonry, thicknessM: grossThickness });
  const coefficient = out.momentCoefficient(SUPPORT_CASE[support], ratio);
  const moment = out.designMoment(load, span, coefficient), stress = out.flexuralStress(moment, thickness);
  const check: ParapetCheck = { kind, handle: object.handle, name: object.name, support, ...(levels ? { levels } : {}), height, thickness, grossThickness, load, coefficient, span, moment, stress,
    factors: { z, u, c1, gamma: input.specificWeights.masonry, ratio }, result: out.checkFlexuralStress(stress, false) };
  if (!hasColumns(support)) return check;
  const columneta = columnetaCheck(context, bracing.columneta ?? COLUMNETA, { load, height, thickness, grossThickness, tributary: across, c1, held: support === 'columns-solera' });
  return columneta ? { ...check, columneta } : check;
}

/** A columneta of the bracing (ColumnetaCheck): the most loaded one, an inner one with masonry on both sides. */
function columnetaCheck(context: ReturnType<typeof nonBearingContext>, id: ColumnetaId, wall: { load: number; height: number; thickness: number; grossThickness: number; tributary: number; c1: number; held: boolean }): ColumnetaCheck | undefined {
  const { z, u, input, fc, fy } = context, shape = COLUMNETAS[id];
  const depth = wall.thickness, effectiveDepth = depth - BAR_COVER;
  if (!(effectiveDepth > 0) || !(fc > 0) || !(fy > 0)) return undefined;
  // Half its bars at each face: those of the face in tension.
  const tensionSteel = Math.floor(shape.bars / 2) * Math.PI * shape.diameter ** 2 / 4;
  const masonryLoad = wall.load * wall.tributary;
  const ownLoad = e070_2006.outOfPlane.perpendicularLoad({ seismicZoneFactor: z, useFactor: u, elementCoefficient: wall.c1, unitWeightKNm3: input.specificWeights.concrete, thicknessM: wall.grossThickness }) * shape.width;
  const line = masonryLoad + ownLoad, h = wall.height;
  const moment = wall.held ? line * h ** 2 / 8 : line * h ** 2 / 2, shear = wall.held ? line * h / 2 : line * h;
  const mm = (value: number) => value * 1000, beam = new E060RectangularBeam2009();
  const flexuralCapacity = beam.flexureCapacityKNm(fc, fy, mm(shape.width), mm(effectiveDepth), tensionSteel * 1e6);
  const shearCapacity = 0.85 * beam.concreteShearKN(fc, mm(shape.width), mm(effectiveDepth));
  return { id, width: shape.width, depth, effectiveDepth, tensionSteel, tributary: wall.tributary, masonryLoad, ownLoad, moment, flexuralCapacity, shear, shearCapacity, fc, fy,
    flexure: e060Rules.minimum('9.3.2.1', 'Flexión de la columneta de arriostre: φMn ≥ Mu', flexuralCapacity, moment, 'kN-m'),
    shearResult: e060Rules.minimum('11.3.1.1', 'Corte de la columneta de arriostre: φVc ≥ Vu', shearCapacity, shear, 'kN') };
}

/**
 * The roof's parapets under the seismic load perpendicular to their plane: w = 0.8·Z·U·C1·γ·e (29.6), Ms = m·w·a²
 * (29.7, Tabla 12 by how each is braced) and fm = 6·Ms/t² against the tensile strength of plain masonry (31.3).
 */
export function parapetChecks(settings: ProjectSettings, input: BuildingVerificationInput): ParapetCheck[] {
  const parapets = planObjects(settings).filter((object) => !object.excluded && object.category === 'parapet');
  if (!parapets.length) return [];
  const context = nonBearingContext(settings, input), c1 = context.e030.elementCoefficient(ROOF_ELEMENT);
  return parapets.flatMap((parapet) => outOfPlane(context, parapet, 'parapet', parapetHeightOf(settings, parapet.handle), c1, parapetBracingOf(settings, parapet.handle)) ?? []);
}

/**
 * The sills built apart from the walls (Aislado), as non-bearing walls (E.070 29.1): out of their plane as the
 * parapets are, with C1 of E.030 Tabla 15 as each is, one that may fall outward or one within the building. Those built
 * with the walls are the walls' and those with no height of their own are left out.
 */
export function sillChecks(settings: ProjectSettings, input: BuildingVerificationInput): ParapetCheck[] {
  const integrated = new Set(settings.integratedSills ?? []), floor = settings.building.typicalFloor;
  const sills = planObjects(settings).filter((object) => !object.excluded && object.category === 'sill' && !integrated.has(object.handle));
  if (!sills.length) return [];
  const context = nonBearingContext(settings, input), levels = analysisLevels(settings, settings.building.levels);
  return sills.flatMap((sill) => {
    const height = sillHeightOf(sill.handle, floor), bracing = parapetBracingOf(settings, sill.handle);
    if (height === undefined) return [];
    const c1 = context.e030.elementCoefficient(bracing.element ?? 'fallingHazard');
    return outOfPlane(context, sill, 'sill', height, c1, bracing, levels.filter((level) => isOnLevel(settings, sill.handle, level.id)).map((level) => level.id)) ?? [];
  });
}

/** The stair box on the roof in one direction, as a non-structural element (E.030 art. 57-58), and its walls (E.070 26.4). */
export interface StairBoxCheck {
  direction: 'x' | 'y';
  /** Pe, F and ΣVm of its walls in the direction (kN). */
  weight: number; force: number; capacity: number; walls: number;
  /**
   * What F is worked from: Fi and Pi of the roof (kN), C1, Z, U and S; F = Fi/Pi·C1·Pe as calculated, and the least
   * 0,5·Z·U·S·Pe; F is the greater.
   */
  factors: { floorForce: number; floorWeight: number; c1: number; z: number; u: number; s: number; calculated: number; minimum: number };
  result: RuleResult;
}

/**
 * The stair box under the seismic force of the roof it stands on: F = Fi/Pi·C1·Pe (art. 57.2), never under
 * 0.5·Z·U·S·Pe (art. 58), resisted by the cracking shear of its walls along it, each with its own weight (26.4).
 */
export function stairBoxChecks(settings: ProjectSettings, input: BuildingVerificationInput, analysis: StructuralAnalysisResult): StairBoxCheck[] {
  const box = stairBoxLevel(settings), loads = stairBoxLoads(settings, input);
  const roof = analysisLevels(settings, settings.building.levels).at(-1);
  const level = analysis.levels.find((item) => item.id === roof?.id);
  if (!box || !loads.length) return [];
  if (!level || !(level.seismicWeightKN > 0)) throw new Error(`El análisis no tiene la azotea ${roof?.id ?? ''}.`);
  const weights = { masonry: input.specificWeights.masonry, plaster: input.specificWeights.plaster };
  const weight = loads.reduce((sum, item) => sum + roofParapetWeight(item.load, weights), 0);
  const { seismic } = analysis, e030 = e030Edition(settings.building.seismicParameters.edition).nonStructural, c1 = e030.elementCoefficient(ROOF_ELEMENT);
  const vm = input.masonryShearStrengthMpa ?? e070_2006.materials.table9Properties(input.masonryUnit.table9Unit).masonryShearStrengthMpa;
  const walls = [...new Map(loads.flatMap((item) => item.boxWall ? [[item.boxWall.handle, item.boxWall] as const] : [])).values()];
  return (['x', 'y'] as const).map((direction) => {
    // Fi of the roof in the direction: the static one, by the base shear of each direction where they differ.
    const scale = seismic.directions ? seismic.directions[direction].baseShearKN / seismic.baseShearKN : 1;
    const floorForce = level.forceKN * scale, calculated = e030.designForceFromFloorForce(floorForce, level.seismicWeightKN, c1, weight);
    const force = e030.governingHorizontalForce(calculated, seismic.zoneFactor, seismic.useFactor, seismic.soilFactor, weight);
    const along = walls.flatMap((wall) => { const measure = measured(wall); return measure && Math.abs(direction === 'x' ? measure.axis.x : measure.axis.y) > 0.7 ? [{ wall, measure }] : []; });
    const capacity = along.reduce((sum, { wall, measure }) => sum + e070_2006.analysis.crackingShear({
      material: input.masonryUnit.material, vmMpa: vm, wallThicknessM: measure.thickness, wallLengthM: measure.length,
      axialDeadLoadKN: loads.filter((item) => item.boxWall?.handle === wall.handle).reduce((total, item) => total + roofParapetWeight(item.load, weights), 0),
      // α = V·L/M of a wall loaded at its top: L/h.
      elasticShearKN: 1, elasticMomentKNm: box.wallHeight,
    }), 0);
    return { direction, weight, force, capacity, walls: along.length,
      factors: { floorForce, floorWeight: level.seismicWeightKN, c1, z: seismic.zoneFactor, u: seismic.useFactor, s: seismic.soilFactor, calculated,
        minimum: e030.minimumHorizontalForce(seismic.zoneFactor, seismic.useFactor, seismic.soilFactor, weight) },
      result: e070_2006.analysis.checkBuildingShearCapacity(capacity, force) };
  });
}
