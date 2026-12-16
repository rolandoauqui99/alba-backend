import type { NormRuleEngine } from '../../core/rules.js';
import type { RuleResult } from '../../core/types.js';
import type { E030SeismicZone, E030SoilProfile } from './metadata.js';
import { e030Rules } from './metadata.js';
import { EXTREME_IRREGULARITIES, HEIGHT_IRREGULARITY_FACTORS, PLAN_IRREGULARITY_FACTORS, type HeightIrregularity, type PlanIrregularity } from './Irregularities.js';
export type { HeightIrregularity, PlanIrregularity } from './Irregularities.js';

export type BuildingCategory = 'A1' | 'A2' | 'B' | 'C';
export type StructuralSystem =
  | 'steel-smf' | 'steel-imf' | 'steel-omf' | 'steel-scbf' | 'steel-ocbf' | 'steel-ebf'
  | 'concrete-frame' | 'concrete-dual' | 'concrete-wall' | 'concrete-emdl'
  | 'masonry' | 'wood' | 'earth' | 'inverted-pendulum';


const r0Values: Readonly<Partial<Record<StructuralSystem, number>>> = {
  'steel-smf': 8, 'steel-imf': 5, 'steel-omf': 4, 'steel-scbf': 7, 'steel-ocbf': 4, 'steel-ebf': 8,
  'concrete-frame': 8, 'concrete-dual': 7, 'concrete-wall': 6, 'concrete-emdl': 3.5,
  masonry: 3, wood: 7, 'inverted-pendulum': 2.5,
};

const systems = {
  steelDuctile: new Set<StructuralSystem>(['steel-smf', 'steel-imf', 'steel-scbf', 'steel-ocbf', 'steel-ebf']),
  essential: new Set<StructuralSystem>(['steel-scbf', 'steel-ebf', 'concrete-dual', 'concrete-wall', 'masonry']),
  important: new Set<StructuralSystem>(['steel-smf', 'steel-imf', 'steel-scbf', 'steel-ocbf', 'steel-ebf', 'concrete-frame', 'concrete-dual', 'concrete-wall', 'masonry', 'wood']),
};

export interface UseFactorInput {
  category: BuildingCategory;
  seismicZone: E030SeismicZone;
  baseIsolated?: boolean;
}

export interface BuildingUseArea {
  category: BuildingCategory;
  areaM2: number;
}

export class E030BuildingClassification2026 {
  protected readonly rules: NormRuleEngine = e030Rules;
  /** Where the edition states each check, and the table of R0. */
  protected readonly clauses = { system: '21 y Tabla 9', irregularity: '25 y Tabla 13', transfer: '25.2', reductionTable: 'Table 10 of RNE E.030:2026' };
  /** R0 of each system the table gives one. */
  protected readonly r0: Readonly<Partial<Record<StructuralSystem, number>>> = r0Values;

  public classifyConcreteSystem(wallBaseShearShare: number): 'concrete-frame' | 'concrete-dual' | 'concrete-wall' {
    if (wallBaseShearShare < 0 || wallBaseShearShare > 1) throw new RangeError('wallBaseShearShare must be between zero and one.');
    return wallBaseShearShare >= 0.7 ? 'concrete-wall' : wallBaseShearShare > 0.2 ? 'concrete-dual' : 'concrete-frame';
  }

  public useFactor(input: UseFactorInput): number {
    if (input.category === 'A1') {
      if (input.baseIsolated) return 1;
      if (input.seismicZone >= 3) throw new Error('Category A1 buildings in zones 3 and 4 require base isolation.');
      return 1.5;
    }
    return input.category === 'A2' ? 1.5 : input.category === 'B' ? 1.3 : 1;
  }

  public useFactorForCombinedUses(uses: readonly BuildingUseArea[], seismicZone: E030SeismicZone, baseIsolated = false): number {
    const totalArea = uses.reduce((sum, use) => sum + use.areaM2, 0);
    if (!(totalArea > 0) || uses.some((use) => !(use.areaM2 > 0))) throw new RangeError('Use areas must be greater than zero.');
    const relevant = uses.filter((use) => use.areaM2 / totalArea > 0.15);
    const considered = relevant.length > 0 ? relevant : uses;
    return Math.max(...considered.map((use) => this.useFactor({ category: use.category, seismicZone, baseIsolated })));
  }

  public basicReductionFactor(system: StructuralSystem): number {
    const r0 = this.r0[system];
    if (system === 'earth') throw new Error(`${this.clauses.reductionTable} does not assign R0 to earth structures; use the applicable material standard.`);
    if (r0 === undefined) throw new Error(`${this.clauses.reductionTable} does not assign R0 to ${system}.`);
    return r0;
  }

  public checkSystem(category: BuildingCategory, zone: E030SeismicZone, system: StructuralSystem, soil: E030SoilProfile, baseIsolated = false): RuleResult[] {
    let allowed = true;
    if (system === 'earth' && (soil === 'S4' || soil === 'S5')) allowed = false;
    if (category === 'A1') allowed = allowed && (zone >= 3 ? baseIsolated : systems.essential.has(system));
    if (category === 'A2') allowed = allowed && (zone === 1 || systems.essential.has(system));
    if (category === 'B') allowed = allowed && (zone === 1 || systems.important.has(system));
    return [this.rules.boolean(this.clauses.system, 'Sistema permitido por categoría y zona', allowed, 'El sistema estructural no está permitido para la categoría, zona o suelo declarados.')];
  }

  public heightIrregularityFactor(active: readonly HeightIrregularity[]): number {
    return active.reduce((factor, irregularity) => Math.min(factor, HEIGHT_IRREGULARITY_FACTORS[irregularity]), 1);
  }

  public planIrregularityFactor(active: readonly PlanIrregularity[]): number {
    return active.reduce((factor, irregularity) => Math.min(factor, PLAN_IRREGULARITY_FACTORS[irregularity]), 1);
  }

  public reductionFactor(system: StructuralSystem, heightIrregularities: readonly HeightIrregularity[], planIrregularities: readonly PlanIrregularity[]): number {
    return this.basicReductionFactor(system) * this.heightIrregularityFactor(heightIrregularities) * this.planIrregularityFactor(planIrregularities);
  }

  public checkIrregularityRestriction(category: BuildingCategory, zone: E030SeismicZone, activeHeight: readonly HeightIrregularity[], activePlan: readonly PlanIrregularity[], stories: number, totalHeightM: number): RuleResult {
    const hasAny = activeHeight.length + activePlan.length > 0;
    const hasExtreme = [...activeHeight, ...activePlan].some((item) => EXTREME_IRREGULARITIES.has(item));
    let allowed = true;
    if ((category === 'A1' || category === 'A2') && zone >= 2) allowed = !hasAny;
    else if ((category === 'A1' || category === 'A2') && zone === 1) allowed = !hasExtreme;
    else if (category === 'B' && zone >= 2) allowed = !hasExtreme;
    else if (category === 'C' && zone >= 3) allowed = !hasExtreme;
    else if (category === 'C' && zone === 2 && (stories > 2 || totalHeightM > 8)) allowed = !hasExtreme;
    return this.rules.boolean(this.clauses.irregularity, 'Restricciones a la irregularidad', allowed, 'La irregularidad detectada está prohibida para la categoría y zona declaradas.');
  }

  public checkTransferSystem(zone: E030SeismicZone, transferredLoadShare: number, isTopStory: boolean): RuleResult {
    const allowed = zone === 1 || isTopStory || transferredLoadShare <= 0.25;
    return this.rules.boolean(this.clauses.transfer, 'Sistema de transferencia', allowed, 'Más del 25% de las cargas son soportadas por elementos verticales discontinuos.');
  }
}
