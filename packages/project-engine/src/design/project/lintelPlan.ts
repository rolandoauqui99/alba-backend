import { lintelDepthOf } from '@app-alba/analysis-core';
import { checkedCases, unsignedCase } from './seismicCases.js';
import type { DemandPoint, DesignConfiguration, DesignContext, DesignMaterials } from '@rolandoauqui99/masonry-design';
import type { BuildingVerificationResult } from '@app-alba/building-analysis';
import type { EngineSummary } from '../../shared/contracts.js';
import { measured, planObjects } from './geometry.js';
import { boxOf, touches } from './wallJunctions.js';
import { isOnLevel } from './objectLevels.js';
import type { ProjectSettings } from './ProjectDocument.js';
import type { ConfinementTask } from './confinementPlan.js';
import { builtLength, toDesign } from './designUnits.js';

/** An end the analysis leaves free to turn: its moment is next to nothing beside the other's. */
const FREE = 1e-3;

/** How a lintel bears on its walls at each end: built into the wall's arm, or free to turn on a wall it meets across. */
interface Ends { start: boolean; end: boolean }

/**
 * The gravity actions of a span of uniform load w and clear length l, by how its ends are held: the moment at each end
 * and at midspan, bottom tension positive, and the shear at each end, as a beam's statics gives them.
 */
export function gravityActions(w: number, l: number, fixed: Ends) {
  const wl = w * l, wl2 = w * l * l;
  if (fixed.start && fixed.end) return { start: -wl2 / 12, middle: wl2 / 24, end: -wl2 / 12, startShear: wl / 2, endShear: wl / 2 };
  if (!fixed.start && !fixed.end) return { start: 0, middle: wl2 / 8, end: 0, startShear: wl / 2, endShear: wl / 2 };
  // Fixed at one end, free to turn at the other: -wl²/8 where it is held, 5wl/8 of shear there and 3wl/8 at the other.
  const held = { moment: -wl2 / 8, shear: 5 * wl / 8 }, free = { moment: 0, shear: 3 * wl / 8 };
  const [a, b] = fixed.start ? [held, free] : [free, held];
  return { start: a.moment, middle: wl2 / 16, end: b.moment, startShear: a.shear, endShear: b.shear };
}

/** The earthquake's actions on a lintel in one case: the in-plane moment at each end and the shear, in kN and m. */
interface Seismic { caseId: string; start: number; end: number; shear: number }

/**
 * The in-plane actions of a lintel in each earthquake case of the analysis, from the end forces of its bar. A modal case
 * gives magnitudes without sign: the ends are taken to bend the beam both ways, as a sway does.
 */
function seismicActions(engine: EngineSummary, id: string): Seismic[] | undefined {
  const cases = checkedCases(engine).flatMap((item) => {
    const forces = item.elementForces?.find((bar) => bar.elementId === id)?.forces;
    if (!forces) return [];
    // Internal forces at each end, as the model's diagrams read them: the bar's own end forces, the start one reversed.
    const start = -forces[5]!, end = forces[11]!, shear = -forces[1]!;
    return [unsignedCase(item) ? { caseId: item.caseId, start: Math.abs(start), end: -Math.abs(end), shear: Math.abs(shear) } : { caseId: item.caseId, start, end, shear }];
  });
  return cases.length ? cases : undefined;
}

/** E.060 9.2: the factored combinations of a lintel, by what dead, live and earthquake each takes. */
const COMBINATIONS = (seismic: readonly Seismic[]) => [
  { id: '1.4CM+1.7CV', dead: 1.4, live: 1.7 },
  ...seismic.flatMap((s) => [1, -1].flatMap((sign) => [
    { id: `1.25(CM+CV)${sign > 0 ? '+' : '-'}${s.caseId}`, dead: 1.25, live: 1.25, seismic: s, sign },
    { id: `0.9CM${sign > 0 ? '+' : '-'}${s.caseId}`, dead: 0.9, live: 0, seismic: s, sign },
  ])),
];

/**
 * The demand points of a lintel, in the units of the designs: at each end and at midspan, for every combination, the moment and shear
 * of its gravity loads, by how its ends are held, with those of the earthquake; and, in a combination with earthquake,
 * the gravity's part of the shear, for capacity design.
 */
export function lintelDemands(dead: number, live: number, length: number, seismic: readonly Seismic[], fixed: Ends): DemandPoint[] {
  return COMBINATIONS(seismic).flatMap((combination) => {
    const g = gravityActions(combination.dead * dead + combination.live * live, length, fixed);
    const s = 'seismic' in combination ? combination.seismic! : undefined, sign = 'sign' in combination ? combination.sign! : 0;
    const at = (station: number, moment: number, gravityShear: number, seismicMoment: number) => ({
      caseId: combination.id, station: builtLength(station), tension: 0, compression: 0, axial: 0, torsion: 0,
      moment: toDesign(moment + sign * seismicMoment, 'moment'), shear: toDesign(gravityShear + sign * (s?.shear ?? 0), 'force'),
      ...(s ? { gravityShear: toDesign(gravityShear, 'force') } : {}),
    });
    return [
      at(0, g.start, g.startShear, s?.start ?? 0),
      at(length / 2, g.middle, 0, ((s?.start ?? 0) + (s?.end ?? 0)) / 2),
      at(length, g.end, -g.endShear, s?.end ?? 0),
    ];
  });
}

/** The ends of a lintel the analysis holds: those whose moment is not next to nothing beside the other's in some case. */
function heldEnds(seismic: readonly Seismic[]): Ends {
  const largest = Math.max(...seismic.flatMap((s) => [Math.abs(s.start), Math.abs(s.end)]));
  if (!(largest > 0)) return { start: true, end: true };
  return { start: seismic.some((s) => Math.abs(s.start) > FREE * largest), end: seismic.some((s) => Math.abs(s.end) > FREE * largest) };
}


/** What the lintel tasks read of the project, besides the design criteria. */
export interface LintelSources {
  settings: ProjectSettings;
  engine: EngineSummary;
  metering: BuildingVerificationResult | undefined;
  levels: readonly { id: string }[];
  buildingHeight: number;
  /** Their clear cover, in mm: a beam's, not the confinement elements'. */
  cover: number;
}

/**
 * Every lintel of the building to design, storey by storey (E.060): its section as drawn and modelled, its gravity
 * loads as Metrados gives them to it, and the earthquake the analysis puts on it, combined; its bars run on into the
 * soleras of the walls at its ends. What it lacks for a design, it says.
 */
export function lintelTasks({ settings, engine, metering, levels, buildingHeight, cover }: LintelSources, criteria: DesignConfiguration, materials: DesignMaterials): ConfinementTask[] {
  const objects = planObjects(settings).filter((object) => !object.excluded);
  const walls = objects.filter((object) => object.category === 'wall' && measured(object));
  const catalog = criteria.catalog.bars.filter((bar) => bar.available);
  const smallest = (kind: 'longitudinal' | 'transverse') => Math.min(...catalog.filter((bar) => bar[kind]).map((bar) => bar.diameter));
  return levels.flatMap(({ id: levelId }, index) => objects.filter((object) => object.category === 'lintel' && isOnLevel(settings, object.handle, levelId)).flatMap((lintel): ConfinementTask[] => {
    const measure = measured(lintel), ends = walls.filter((wall) => touches(boxOf(wall), boxOf(lintel)) && isOnLevel(settings, wall.handle, levelId));
    const base: ConfinementTask = { id: `${levelId}/${lintel.name}/dintel`, wallId: ends[0]?.name ?? lintel.name, levelId, kind: 'lintel', label: `Dintel ${lintel.name}`, lintel: lintel.name };
    const missing = (reason: string): ConfinementTask[] => [{ ...base, missing: reason }];
    if (!measure) return missing('El dintel no tiene una forma rectangular que se pueda medir.');
    const depth = lintelDepthOf(lintel.handle, settings.building.typicalFloor.lintelDepths);
    if (depth === undefined) return missing('Falta su peralte: defínelo en sus propiedades.');
    const own = metering?.levels.find((level) => level.id === levelId)?.serviceContributions?.filter((item) => item.lintel === lintel.handle);
    if (!own?.length) return missing('Los metrados no le dan carga: ejecuta Metrados de nuevo.');
    const seismic = seismicActions(engine, `${lintel.name}:${levelId}`);
    if (!seismic) return missing('El análisis sísmico no tiene sus fuerzas: ejecuta el análisis de nuevo.');
    const dead = own.filter((item) => !item.live).reduce((sum, item) => sum + item.weight, 0) / measure.length;
    const live = own.filter((item) => item.live).reduce((sum, item) => sum + item.weight, 0) / measure.length;
    const fixed = heldEnds(seismic), coupling = seismic.some((s) => Math.abs(s.start) + Math.abs(s.end) + Math.abs(s.shear) > 0);
    const width = builtLength(measure.thickness), height = builtLength(depth), length = builtLength(measure.length);
    // Its bars run on into the soleras of its walls: as far as each wall reaches beyond it.
    const reach = ends.map((wall) => builtLength(measured(wall)!.length));
    const support: DesignContext['lintelSupport'] = fixed.start && fixed.end ? 'both-continuous' : fixed.start || fixed.end ? 'one-continuous' : 'simple';
    const configuration: DesignConfiguration = {
      ...criteria, materials,
      demands: { element: { id: base.id, kind: 'lintel', wallId: base.wallId, levelId, length, wallThickness: width, slabThickness: height },
        signConvention: 'compression-positive;M-positive-bottom-tension', coordinateSystem: 'element-local', regime: 'ordinary-lintel',
        points: lintelDemands(dead, live, measure.length, seismic, fixed),
        origin: { ...criteria.demands.origin, engine: engine.engine, representation: 'design-actions', sourceIds: [lintel.handle], procedure: 'Metrados (CM, CV) y análisis sísmico combinados por la E.060' } },
      context: { ...criteria.context, cover, story: index + 1, totalStories: levels.length, buildingHeight, lintelSupport: support, lintelRole: coupling ? 'seismic-coupling' : 'secondary',
        effectiveDepth: height - cover - smallest('transverse') - smallest('longitudinal') / 2,
        anchorage: { ...criteria.context.anchorage, startAvailable: reach[0] ?? 0, endAvailable: reach[1] ?? reach[0] ?? 0, startJointLength: 0, endJointLength: 0, footingEmbedment: 0 } },
      constraints: { ...criteria.constraints, sections: { mode: 'fixed', section: { width, depth: height } } },
    };
    return [{ ...base, configuration, walls: ends.map((wall) => wall.name) }];
  }));
}
