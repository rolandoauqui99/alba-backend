import type { RuleResult, StructuralMaterial, StructuralSystem } from '@app-alba/peru-rne';
import type { ProjectSettings } from './ProjectDocument.js';
import { projectE030 } from './norms.js';

/**
 * E.030 22.1: the structural system of each direction of analysis, as the engineer declares it, and the one adopted
 * instead where the engineer explicitly adopted another (the one an analysis evaluated); nothing adopts by itself.
 */
export interface StructuralSystemSelection { x: StructuralSystem; y: StructuralSystem; adopted?: Partial<Record<'x' | 'y', StructuralSystem>> }

/** Projects saved before it had a system were masonry in both directions: read so, never rewritten. */
export const DEFAULT_STRUCTURAL_SYSTEM: StructuralSystemSelection = { x: 'masonry', y: 'masonry' };

export const declaredSystem = (settings: ProjectSettings): StructuralSystemSelection => settings.structuralSystem ?? DEFAULT_STRUCTURAL_SYSTEM;

/**
 * A direction's system three ways: as declared, as an analysis has confirmed it (only the concrete systems Table 10
 * tells apart by wall shear can be), and the one design adopts: the declared one until the engineer adopts another.
 */
export interface DirectionSystem {
  declared: StructuralSystem;
  /** Undefined: not evaluated, because it needs no analysis or the analysis that would is not available. */
  evaluated?: StructuralSystem;
  adopted: StructuralSystem;
  /** Whether the declaration needs an analysis to be confirmed. */
  needsAnalysis: boolean;
  r0?: number;
  material?: StructuralMaterial;
}

export function directionSystem(settings: ProjectSettings, direction: 'x' | 'y'): DirectionSystem {
  const selection = declaredSystem(settings), declared = selection[direction], adopted = selection.adopted?.[direction] ?? declared;
  const e030 = projectE030(settings), definition = e030.systems.structuralSystem(adopted);
  return {
    declared, adopted, needsAnalysis: e030.systems.CLASSIFIED_BY_ANALYSIS.has(declared),
    ...(adopted === 'earth' ? {} : { r0: e030.buildings.basicReductionFactor(adopted) }),
    ...(definition ? { material: definition.material } : {}),
  };
}

/** The adopted systems the seismic analysis reads; undefined for E.070 masonry in both directions, analysed as always. */
export function analysisSystems(settings: Pick<ProjectSettings, 'structuralSystem' | 'building'>): { x: StructuralSystem; y: StructuralSystem } | undefined {
  const x = directionSystem(settings as ProjectSettings, 'x').adopted, y = directionSystem(settings as ProjectSettings, 'y').adopted;
  return x === 'masonry' && y === 'masonry' ? undefined : { x, y };
}

/** E.030 22.2: with more than one system in a direction, the least R0. Both directions, each with its own. */
export function leastReductionFactor(settings: Pick<ProjectSettings, 'building'>, systems: readonly StructuralSystem[]): number | undefined {
  const e030 = projectE030(settings), values = systems.filter((system) => system !== 'earth').map((system) => e030.buildings.basicReductionFactor(system));
  return values.length ? Math.min(...values) : undefined;
}

/** E.030 Table 9 (article 21): whether the category and zone of the project admit each declared system. */
export function systemRestrictions(settings: ProjectSettings): { direction: 'x' | 'y'; result: RuleResult }[] {
  const site = settings.building.seismicParameters, selection = declaredSystem(settings);
  if (!site) return [];
  return (['x', 'y'] as const).map((direction) => ({ direction, result: projectE030(settings).buildings.checkSystem(site.category, site.zone, selection[direction], site.soilProfile, site.baseIsolated ?? false)[0]! }));
}

/** The materials the declared systems bring, whatever else the model holds. */
export const declaredMaterials = (settings: ProjectSettings): ReadonlySet<StructuralMaterial> =>
  new Set((['x', 'y'] as const).flatMap((direction) => directionSystem(settings, direction).material ?? []));
