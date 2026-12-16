import {
  e030Edition, type E030EditionId,
  type BuildingCategory, type E030SeismicZone, type IrregularityCheck, type IrregularityDirection, type IrregularityFactors, type IrregularityId, type RuleResult,
  type NonParallelElement, type VerticalElementAlignment,
} from '@app-alba/peru-rne';
import { floorPlanMeasures, floorRegion, lateralSystemExtents, wallAlignments, wallAngles, type FloorPlanMeasures, type PlanPoint, type PlanWall } from './PlanIrregularityGeometry.js';

/** One storey of the seismic case of a direction: its shear and the relative displacement of its centre of mass, the same load condition. kN, m. */
export interface StoryResponse { levelId: string; storyShear: number; centreOfMassDrift: number }

/** What the seismic analysis gives the evaluation, for one direction. */
export interface DirectionResponse {
  /** For the stiffness: a case without accidental eccentricity when there is one. */
  stiffness: readonly StoryResponse[];
  /** For the torsion: Δ/h at both ends of each storey, from the cases with accidental eccentricity; results saved earlier lack them. */
  ends?: readonly { levelId: string; ends: readonly [number, number] }[];
  /** In-plane shear of each wall of this direction, by level, from the same case as the stiffness. */
  wallShears: readonly { wallId: string; levelId: string; shear: number }[];
  /** Whether the torsion cases include the accidental eccentricity the norm asks for. */
  accidentalTorsion: boolean;
}

/**
 * Everything the evaluation can use, all of it optional but the levels: each criterion is decided as soon as what
 * it needs is here, and left pending until then. kN and m.
 */
export interface IrregularityEvaluationInput {
  /** The edition of E.030 whose Tables 11 to 13 the evaluation follows. */
  edition: E030EditionId;
  /** Bottom to top; roofs and basements are left out of the mass and geometry criteria. */
  levels: readonly { id: string; elevation: number; kind?: 'roof' | 'basement' }[];
  /** The plan: walls by level, and what else the floor is made of: slabs, lintels and columns. */
  plan?: { walls: readonly PlanWall[]; slabs: readonly (readonly PlanPoint[])[]; lintels?: readonly (readonly PlanPoint[])[]; columns?: readonly (readonly PlanPoint[])[] };
  /** Article 31 weight of each level. */
  weights?: Readonly<Record<string, number>>;
  /** Results of the seismic analysis. */
  analysis?: {
    /** R the analysis used, R0·Ia·Ip. */
    reductionFactor: number;
    rigidDiaphragm: boolean;
    /** Table 14. */
    allowableDrift: number;
    /** Directions of different systems: each its own R and Table 14 limit, in place of the two above. */
    byDirection?: Readonly<Partial<Record<IrregularityDirection, { reductionFactor: number; allowableDrift: number }>>>;
    directions: Readonly<Partial<Record<IrregularityDirection, DirectionResponse>>>;
  };
  /** Shear strength of each storey, by direction, bottom to top. */
  strength?: Readonly<Partial<Record<IrregularityDirection, readonly { levelId: string; strength: number }[]>>>;
  /** For Table 13. */
  building?: { category: BuildingCategory; zone: E030SeismicZone };
}

/** What the plan criteria measured, to be drawn: the typical floor and how each wall stands. m. */
export interface IrregularityPlanSketch {
  /** Bottom to top. */
  levelIds: readonly string[];
  measures: FloorPlanMeasures;
  walls: readonly PlanWall[];
  alignments: readonly Omit<VerticalElementAlignment, 'shearShare'>[];
  angles: readonly Omit<NonParallelElement, 'shearShare'>[];
}

export interface IrregularityEvaluation {
  checks: readonly IrregularityCheck[];
  factors: IrregularityFactors;
  /** Table 13, once nothing is pending; pending otherwise or without category and zone. */
  restriction: RuleResult | { status: 'pending'; message: string };
  /** Article 50 factor the torsion check used, when it ran. */
  displacementFactor?: number;
  /** With the plan. */
  plan?: IrregularityPlanSketch;
}

const ORDER: readonly IrregularityId[] = ['softStory', 'weakStory', 'extremeSoftStory', 'extremeWeakStory', 'mass', 'verticalGeometry', 'discontinuity', 'extremeDiscontinuity',
  'torsion', 'extremeTorsion', 'reentrantCorner', 'diaphragmDiscontinuity', 'nonParallel'];
const NEEDS = {
  plan: 'Planta con muros y losas (paso 1)',
  weights: 'Peso de cada nivel según el artículo 31 (Metrados)',
  analysis: 'Resultados del análisis sísmico (paso 6)',
  strength: 'Resistencia al corte de cada entrepiso (paso 7)',
};

const directions = (analysis: NonNullable<IrregularityEvaluationInput['analysis']>) => Object.entries(analysis.directions) as [IrregularityDirection, DirectionResponse][];

/** The share of the storey shear each wall takes, from the analysis; undefined without it. */
function shearShares(analysis: IrregularityEvaluationInput['analysis']) {
  const shares = new Map<string, number>();
  for (const [direction, response] of analysis ? directions(analysis) : []) {
    const totals = new Map<string, number>();
    for (const wall of response.wallShears) totals.set(wall.levelId, (totals.get(wall.levelId) ?? 0) + Math.abs(wall.shear));
    for (const wall of response.wallShears) {
      const total = totals.get(wall.levelId)!;
      if (total > 0) shares.set(`${wall.wallId}|${wall.levelId}|${direction}`, Math.abs(wall.shear) / total);
    }
  }
  return (id: string, levelId: string, direction: IrregularityDirection) => shares.get(`${id}|${levelId}|${direction}`);
}

/**
 * E.030 articles 23 to 25, progressively: what the configuration decides before the analysis, what its results
 * decide after it. It reads results, never runs an analysis, and does not feed R back into it: the factors it gives
 * are for the engineer to adopt, and ratios of stiffness, strength and drift do not depend on R.
 */
export function evaluateIrregularities(input: IrregularityEvaluationInput): IrregularityEvaluation {
  const e030 = e030Edition(input.edition);
  const { stiffnessIrregularities, strengthIrregularities, storyLateralStiffness, massIrregularity, verticalGeometryIrregularity, discontinuityIrregularities,
    torsionIrregularities, reentrantCornerIrregularity, diaphragmIrregularity, nonParallelIrregularity, irregularityFactors, pendingIrregularity } = e030.irregularities;
  const levelIds = input.levels.map((level) => level.id), kind = new Map(input.levels.map((level) => [level.id, level.kind]));
  const floors = (value: (levelId: string) => number) => levelIds.map((levelId) => ({ levelId, value: value(levelId), ...(kind.get(levelId) ? { kind: kind.get(levelId)! } : {}) }));
  const share = shearShares(input.analysis), checks: IrregularityCheck[] = [];
  let plan: IrregularityPlanSketch | undefined;

  // Stiffness: V/Δcm of the same case, storey by storey.
  if (input.analysis) {
    const byDirection = Object.fromEntries(directions(input.analysis).map(([direction, response]) => [direction, levelIds.map((levelId) => {
      const story = response.stiffness.find((item) => item.levelId === levelId);
      if (!story) throw new Error(`Falta el entrepiso ${levelId} en el caso sísmico ${direction.toUpperCase()}.`);
      return { levelId, value: storyLateralStiffness(story.storyShear, story.centreOfMassDrift) };
    })]));
    checks.push(...stiffnessIrregularities(byDirection));
  } else checks.push(pendingIrregularity('softStory', [NEEDS.analysis]), pendingIrregularity('extremeSoftStory', [NEEDS.analysis]));

  if (input.strength) checks.push(...strengthIrregularities(Object.fromEntries(Object.entries(input.strength).map(([direction, rows]) => [direction, rows!.map((row) => ({ levelId: row.levelId, value: row.strength }))]))));
  else checks.push(pendingIrregularity('weakStory', [NEEDS.strength]), pendingIrregularity('extremeWeakStory', [NEEDS.strength]));

  const weights = input.weights;
  checks.push(weights ? massIrregularity(floors((levelId) => weights[levelId] ?? NaN)) : pendingIrregularity('mass', [NEEDS.weights]));

  if (input.plan) {
    const extents = new Map(lateralSystemExtents(input.plan.walls, levelIds).map((row) => [row.levelId, row]));
    checks.push(verticalGeometryIrregularity({ x: floors((levelId) => extents.get(levelId)!.x), y: floors((levelId) => extents.get(levelId)!.y) }));
    const withShare = <T extends { id: string; levelId: string; direction: IrregularityDirection }>(element: T): T & { shearShare?: number } => {
      const value = share(element.id, element.levelId, element.direction);
      return value === undefined ? element : { ...element, shearShare: value };
    };
    const alignments = wallAlignments(input.plan.walls, levelIds), angles = wallAngles(input.plan.walls, levelIds);
    checks.push(...discontinuityIrregularities(alignments.map(withShare)));
    // The typical floor: one plan for every level.
    const measures = floorPlanMeasures(floorRegion(input.plan.walls, [...input.plan.slabs, ...input.plan.lintels ?? [], ...input.plan.columns ?? []]));
    checks.push(reentrantCornerIrregularity(measures.reentrantCorners, measures.dimensions), diaphragmIrregularity([measures.diaphragm]));
    checks.push(nonParallelIrregularity(angles.map(withShare)));
    plan = { levelIds, measures, walls: input.plan.walls, alignments, angles };
  } else for (const id of ['verticalGeometry', 'discontinuity', 'extremeDiscontinuity', 'reentrantCorner', 'diaphragmDiscontinuity', 'nonParallel'] as const) checks.push(pendingIrregularity(id, [NEEDS.plan]));

  // Torsion, last: article 50 amplifies drifts by 0.75 R for regular structures and 0.85 R for irregular ones, and
  // the other criteria decide which. Torsion itself only adds to an irregularity already found, so it cannot change
  // the factor it was checked with.
  let displacementFactor: number | undefined;
  const withoutEnds = input.analysis && directions(input.analysis).some(([, response]) => !response.ends);
  if (input.analysis && withoutEnds) checks.push(...(['torsion', 'extremeTorsion'] as const).map((id) => pendingIrregularity(id, ['Derivas en los extremos del edificio: ejecuta de nuevo el análisis sísmico'], 'Los resultados guardados no tienen las derivas en los extremos del edificio.')));
  else if (input.analysis) {
    const others = irregularityFactors(checks);
    displacementFactor = (others.regularity === 'irregular' ? 0.85 : 0.75) * input.analysis.reductionFactor;
    const stories = directions(input.analysis).flatMap(([direction, response]) => response.ends!.map((row) => ({ levelId: row.levelId, direction, ends: row.ends })));
    const article50 = others.regularity === 'irregular' ? 0.85 : 0.75, byDirection = input.analysis.byDirection;
    const torsion = torsionIrregularities({ rigidDiaphragm: input.analysis.rigidDiaphragm, allowableDrift: input.analysis.allowableDrift, displacementFactor, stories,
      ...(byDirection ? { byDirection: Object.fromEntries(Object.entries(byDirection).map(([direction, own]) => [direction, { allowableDrift: own!.allowableDrift, displacementFactor: article50 * own!.reductionFactor }])) } : {}) });
    const withoutAccidental = directions(input.analysis).filter(([, response]) => !response.accidentalTorsion).map(([direction]) => direction.toUpperCase());
    const note = withoutAccidental.length ? ` El análisis no incluye excentricidad accidental en ${withoutAccidental.join(' y ')}: la norma la pide para este criterio.` : '';
    checks.push(...torsion.map((item) => note && item.status !== 'notApplicable' ? { ...item, justification: item.justification + note } : item));
  } else checks.push(pendingIrregularity('torsion', [NEEDS.analysis]), pendingIrregularity('extremeTorsion', [NEEDS.analysis]));

  const ordered = ORDER.map((id) => checks.find((item) => item.id === id)!);
  const factors = irregularityFactors(ordered);
  // Elevations from the base: the top one is the total height.
  const restricted = input.building && e030.buildings.checkIrregularityRestriction(input.building.category, input.building.zone, factors.activeHeight, factors.activePlan,
    input.levels.filter((level) => level.kind !== 'basement').length, input.levels.at(-1)!.elevation);
  // A restriction already broken stays broken; one that holds may not once the pending checks are decided.
  const restriction = !restricted ? { status: 'pending' as const, message: 'Falta la categoría y la zona de la edificación.' }
    : factors.provisional && restricted.status === 'pass' ? { status: 'pending' as const, message: 'Se confirma cuando no quede ninguna verificación pendiente.' } : restricted;
  return { checks: ordered, factors, restriction, ...(displacementFactor === undefined ? {} : { displacementFactor }), ...(plan ? { plan } : {}) };
}
