import type { AnalysisDirection, SpatialStructuralModel, WideColumnSection } from '../domain/types.js';
import { sectionTorsionConstant } from './SectionTorsion.js';
import { wallFrameSection } from '../assembly/SillModelAssembler.js';

export type WallShearAreaMode = 'effective' | 'gross';
export interface WallSectionOptions {
  /** effective: transformed A*k; gross: physical wall L*t without k, flanges or transformed columns. */
  inPlaneShearArea?: WallShearAreaMode;
  additional?: {
    outOfPlaneShearArea?: 'residual' | 'effective' | 'gross' | 'none';
    /** residual: the in-plane inertia times the ratio; section: the inertia of the section about that axis. */
    outOfPlaneInertia?: 'residual' | 'section';
    /** residual: the in-plane inertia times the ratio; section: Saint-Venant constant of the section; a number is in m4. */
    torsion?: 'residual' | 'section' | number | false;
    radiiOfGyration?: boolean;
    /** Optional explicit values in m3; SetGeneral only accepts one value per axis. */
    elasticSectionModuli?: { s22: number; s33: number } | false;
    plasticSectionModuli?: { z22: number; z33: number } | false;
  };
}

function sectionTorsion(section: WideColumnSection): number {
  if (!section.contour) throw new Error(`El muro ${section.wallId} necesita el contorno de su seccion para calcular la torsion.`);
  return sectionTorsionConstant(section.contour, `El muro ${section.wallId}`);
}

export function wallInPlaneShearArea(section: WideColumnSection, mode: WallShearAreaMode = 'effective'): number {
  if (!['effective', 'gross'].includes(mode)) throw new Error('inPlaneShearArea debe ser effective o gross.');
  const value = mode === 'gross' ? section.displayLength * section.displayThickness : section.effectiveShearArea;
  if (!(value > 0) || !Number.isFinite(value)) throw new Error(`El muro ${section.wallId} tiene un area de corte invalida.`);
  return value;
}

export function withWallShearAreaMode(model: SpatialStructuralModel, mode: WallShearAreaMode = 'effective'): SpatialStructuralModel {
  return withWallSectionPolicy(model, { inPlaneShearArea: mode });
}

/** Carry the selected properties to the shared model so every engine uses the same criterion. */
export function withWallSectionPolicy(model: SpatialStructuralModel, options: WallSectionOptions = {}): SpatialStructuralModel {
  const mode = options.inPlaneShearArea ?? 'effective';
  const sections = new Map<WideColumnSection, WideColumnSection>();
  const wallPiers = model.wallPiers.map(pier => {
    let section = sections.get(pier.section);
    if (!section) {
      const properties = wallFrameSectionProperties(pier.section, pier.direction, pier.outOfPlaneStiffnessRatio, { ...options, inPlaneShearArea: mode });
      section = { ...pier.section, analysisShearArea: wallInPlaneShearArea(pier.section, mode), analysisTorsion: properties.torsion, analysisWeakAxis: {
        inertia: pier.direction === 'x' ? properties.i22 : properties.i33,
        shearArea: pier.direction === 'x' ? properties.as3 : properties.as2,
      } };
      sections.set(pier.section, section);
    }
    return { ...pier, section };
  });
  return { ...model, wallPiers, ...(model.sillFrames ? { sillFrames: model.sillFrames.map(frame => {
    if (!frame.wallSection) return frame;
    const pier = wallPiers.find(pier => pier.wallId === frame.wallId && pier.levelId === frame.levelId)!;
    return { ...frame, wallSection: pier.section, section: wallFrameSection(pier.section, pier.direction, pier.outOfPlaneStiffnessRatio) };
  }) } : {}) };
}

/** Only the selected in-plane shear area changes; transformed axial area and existing I22/I33 remain. */
export function wallFrameSectionProperties(section: WideColumnSection, direction: AnalysisDirection, ratio: number, options: WallSectionOptions = {}) {
  const inPlane = options.inPlaneShearArea !== undefined
    ? wallInPlaneShearArea(section, options.inPlaneShearArea) : section.analysisShearArea ?? section.effectiveShearArea;
  const additional = options.additional ?? {};
  const outsideMode = additional.outOfPlaneShearArea ?? 'residual';
  if (!['residual', 'effective', 'gross', 'none'].includes(outsideMode)) throw new Error('outOfPlaneShearArea invalido.');
  let outside = 0;
  if (outsideMode === 'residual') outside = inPlane * ratio;
  if (outsideMode === 'gross') outside = section.displayLength * section.displayThickness;
  if (outsideMode === 'effective') {
    const value = direction === 'x' ? section.effectiveShearAreas?.y : section.effectiveShearAreas?.x;
    if (value === undefined) throw new Error(`El muro ${section.wallId} necesita las areas de corte X/Y de @rolandoauqui99/geometry-ts.`);
    outside = value;
  }
  const inertiaMode = additional.outOfPlaneInertia ?? 'residual';
  if (!['residual', 'section'].includes(inertiaMode)) throw new Error('outOfPlaneInertia invalido.');
  if (inertiaMode === 'section' && section.weakAxisInertia === undefined) throw new Error(`El muro ${section.wallId} necesita la inercia de su seccion en el otro eje.`);
  const weakInertia = inertiaMode === 'section' ? section.weakAxisInertia! : section.bendingInertia * ratio;
  const i22 = direction === 'y' ? section.bendingInertia : weakInertia;
  const i33 = direction === 'x' ? section.bendingInertia : weakInertia;
  const torsion = additional.torsion ?? 'residual';
  const elastic = additional.elasticSectionModuli;
  const plastic = additional.plasticSectionModuli;
  if (additional.radiiOfGyration !== undefined && typeof additional.radiiOfGyration !== 'boolean') throw new Error('radiiOfGyration debe ser booleano.');
  const values = {
    area: section.area,
    as2: direction === 'x' ? inPlane : outside,
    as3: direction === 'y' ? inPlane : outside,
    i22, i33,
    torsion: torsion === 'residual' ? Math.max(section.bendingInertia * ratio, 1e-14) : torsion === 'section' ? sectionTorsion(section) : torsion === false ? 0 : torsion,
    s22: elastic ? elastic.s22 : 0, s33: elastic ? elastic.s33 : 0,
    z22: plastic ? plastic.z22 : 0, z33: plastic ? plastic.z33 : 0,
    r22: additional.radiiOfGyration === false ? 0 : Math.sqrt(i22 / section.area),
    r33: additional.radiiOfGyration === false ? 0 : Math.sqrt(i33 / section.area),
  };
  if (!Object.values(values).every(value => typeof value === 'number' && Number.isFinite(value) && value >= 0)
    || !(inPlane > 0 && values.area > 0 && i22 > 0 && i33 > 0)) throw new Error(`Propiedades adicionales invalidas para ${section.wallId}. Usa valores finitos no negativos y conserva area/inercias positivas.`);
  return values;
}
