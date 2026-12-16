import type { StructuralSystem } from './BuildingClassification.js';
import type { PredominantMaterial } from './DriftAndSeparation.js';
import type { ApproximatePeriodSystem } from './StaticAnalysis.js';
import { E030BuildingClassification2026 } from './BuildingClassification.js';

/** The material a structural system is made of, as Table 10 groups them. */
export type StructuralMaterial = 'steel' | 'concrete' | 'masonry' | 'wood' | 'earth';

export interface StructuralSystemDefinition {
  id: StructuralSystem;
  /** As Table 10 names it. */
  label: string;
  material: StructuralMaterial;
  /** Table 14 row for its drifts; absent where the table gives none (earth) or it depends on the material (inverted pendulum). */
  driftMaterial?: PredominantMaterial;
  /**
   * CT of 36.1: 35 for concrete frames without walls and ductile steel moment frames, 45 for braced steel frames,
   * 60 for masonry and concrete dual, wall and limited-ductility systems. Absent where 36.1 names none (ordinary
   * steel moment frames, wood, earth): the period is then 36.2's, from an analysis.
   */
  periodSystem?: ApproximatePeriodSystem;
}

/**
 * E.030:2026 Table 10 (and 22.3), each system with its material. R0 is not repeated here: it is
 * E030BuildingClassification2026.basicReductionFactor's.
 */
export const STRUCTURAL_SYSTEMS: readonly StructuralSystemDefinition[] = [
  { id: 'steel-smf', label: 'Acero: pórticos especiales resistentes a momentos (SMF)', material: 'steel', driftMaterial: 'steel', periodSystem: 'concreteOrSteelFrame' },
  { id: 'steel-imf', label: 'Acero: pórticos intermedios resistentes a momentos (IMF)', material: 'steel', driftMaterial: 'steel', periodSystem: 'concreteOrSteelFrame' },
  { id: 'steel-omf', label: 'Acero: pórticos ordinarios resistentes a momentos (OMF)', material: 'steel', driftMaterial: 'steel' },
  { id: 'steel-scbf', label: 'Acero: pórticos especiales concéntricamente arriostrados (SCBF)', material: 'steel', driftMaterial: 'steel', periodSystem: 'bracedFrame' },
  { id: 'steel-ocbf', label: 'Acero: pórticos ordinarios concéntricamente arriostrados (OCBF)', material: 'steel', driftMaterial: 'steel', periodSystem: 'bracedFrame' },
  { id: 'steel-ebf', label: 'Acero: pórticos excéntricamente arriostrados (EBF)', material: 'steel', driftMaterial: 'steel', periodSystem: 'bracedFrame' },
  { id: 'concrete-frame', label: 'Concreto armado: pórticos', material: 'concrete', driftMaterial: 'reinforcedConcrete', periodSystem: 'concreteOrSteelFrame' },
  { id: 'concrete-dual', label: 'Concreto armado: dual', material: 'concrete', driftMaterial: 'reinforcedConcrete', periodSystem: 'masonryDualOrWalls' },
  { id: 'concrete-wall', label: 'Concreto armado: de muros estructurales', material: 'concrete', driftMaterial: 'reinforcedConcrete', periodSystem: 'masonryDualOrWalls' },
  { id: 'concrete-emdl', label: 'Concreto armado: muros de ductilidad limitada', material: 'concrete', driftMaterial: 'emdl', periodSystem: 'masonryDualOrWalls' },
  { id: 'masonry', label: 'Albañilería armada o confinada', material: 'masonry', driftMaterial: 'masonry', periodSystem: 'masonryDualOrWalls' },
  { id: 'wood', label: 'Madera', material: 'wood', driftMaterial: 'wood' },
  { id: 'earth', label: 'Tierra', material: 'earth' },
];

export const structuralSystem = (id: StructuralSystem): StructuralSystemDefinition | undefined => STRUCTURAL_SYSTEMS.find((system) => system.id === id);

/**
 * The concrete systems Table 10 tells apart by how much of the base shear the walls take (E.030 22.1, as
 * E030BuildingClassification2026.classifyConcreteSystem reads it): they can only be confirmed by an analysis.
 */
export const CLASSIFIED_BY_ANALYSIS: ReadonlySet<StructuralSystem> = new Set(['concrete-frame', 'concrete-dual', 'concrete-wall']);

/** What the seismic analysis of a direction takes from its system: R0 (Table 10), CT (36.1) and the drift row (Table 14). */
export interface DirectionSystemParameters { system: StructuralSystem; r0: number; periodSystem: ApproximatePeriodSystem; driftMaterial: PredominantMaterial }

/** Where an edition gives R0, CT and the drift limits, and the R0 it gives. */
export interface StructuralSystemsEdition {
  buildings: Pick<E030BuildingClassification2026, 'basicReductionFactor'>;
  /** "la Tabla 10", "el art. 36.1", "el art. 36.2", "la Tabla 14". */
  systemsTable: string;
  periodClause: string;
  periodAnalysisClause: string;
  driftTable: string;
}

/** The structural systems of an edition, as one part of it. */
export function e030StructuralSystems(edition: StructuralSystemsEdition) {
  /** The parameters of a system, or why the norm gives none: never a value of another system in its place. */
  function directionSystemParameters(id: StructuralSystem): DirectionSystemParameters {
    const definition = structuralSystem(id);
    if (!definition) throw new Error(`${id} no es un sistema de ${edition.systemsTable} de la E.030.`);
    const r0 = edition.buildings.basicReductionFactor(id);
    if (!definition.periodSystem) throw new Error(`${definition.label}: ${edition.periodClause} no da CT; el período requiere el procedimiento ${edition.periodAnalysisClause.replace(/^el /, 'del ')}.`);
    if (!definition.driftMaterial) throw new Error(`${definition.label}: ${edition.driftTable} no da su distorsión límite.`);
    return { system: id, r0, periodSystem: definition.periodSystem, driftMaterial: definition.driftMaterial };
  }
  return { STRUCTURAL_SYSTEMS, structuralSystem, CLASSIFIED_BY_ANALYSIS, directionSystemParameters } as const;
}

/** The structural systems of this edition, as one part of it. */
export const E030StructuralSystems2026 = e030StructuralSystems({
  buildings: new E030BuildingClassification2026(), systemsTable: 'la Tabla 10', periodClause: 'el art. 36.1', periodAnalysisClause: 'el art. 36.2', driftTable: 'la Tabla 14',
});
export const { directionSystemParameters } = E030StructuralSystems2026;
