import { AnalysisResultsAdapter, type ConfinementBasis } from '@app-alba/masonry-design-integration';
import { seismicCombinationsOf, withCombinations, type SeismicCombination } from './seismicCombinations.js';
import { placaHandles } from './objectMaterials.js';
import type { DesignConfiguration, DesignDemandSet, DesignElement, DesignMaterials, SectionCandidate, WallDemandContext } from '@rolandoauqui99/masonry-design';
import type { SpatialStaticAnalysisResult } from '@app-alba/structural-core';
import { MASONRY_UI_UNITS } from '../../shared/masonry-contracts.js';
import { currentJobRecords } from './jobs.js';
import { measured, planObjects, sameTag, type PlanObject } from './geometry.js';
import type { ProjectDocument, ProjectSettings } from './ProjectDocument.js';
import type { LocalShearResult, StructuralAnalysisResult } from '../../shared/contracts.js';
import type { BuildingVerificationResult, WallAxialVerification } from '@app-alba/building-analysis';
import { lintelTasks } from './lintelPlan.js';
import { CONTACT, boxOf, perpendicular, touches, wallJunctions } from './wallJunctions.js';
import { confinementCriteria } from './confinementCriteria.js';
import type { ConfinementPlace } from './confinementDetail.js';
import { builtLength, designFrom, fromDesign, toDesign } from './designUnits.js';


/** One confinement element to design, ready for the engine, or what keeps it from being designed. */
export interface ConfinementTask {
  id: string;
  wallId: string;
  levelId: string;
  kind: 'column' | 'solera' | 'lintel';
  /** What is designed: "Solera", "Columnas de extremo", "Columnas interiores", "Dintel D1". */
  label: string;
  configuration?: DesignConfiguration;
  /** What its wall gives it in each case of its demands, in the units of the designs: what its procedure is worked from. */
  bases?: readonly ConfinementBasis[];
  missing?: string;
  /** Columns of the plan a column design is for. */
  columns?: readonly string[];
  /** The lintel of the plan a lintel design is for, and the walls at its ends. */
  lintel?: string;
  walls?: readonly string[];
  /** Where it stands in its wall. */
  place?: ConfinementPlace;
  /** Direction of its wall in the plan: how its section, width across and depth along, lies there. */
  axis?: { x: number; y: number };
  /** The width it is designed with first, in the units of the designs: as drawn, and never less than its wall. */
  drawnWidth?: number;
  /** The wider ones tried, in order, while the search finds nothing: E.070 sets only the least thickness. */
  widths?: readonly number[];
}

export interface ConfinementPlan {
  tasks: readonly ConfinementTask[];
  /** A step that has to be run before anything can be designed. */
  blocked?: string;
}

/**
 * A column of a wall, and the walls across it: those touching it at right angles to the wall. Bearing: the width of the
 * widest lintel that frames into it across the wall, in the units of the designs; its depth along the wall is never less,
 * so the lintel bears on it whole and its bars anchor in it.
 */
interface Column { object: PlanObject; along: number; section: SectionCandidate; across: readonly PlanObject[]; bothSides: boolean; bearing: number }

/** Depths the design tries for columns and soleras, 15 to 80 cm: buildable steps; the code's least area rules out the small ones. */
const DEPTHS = Array.from({ length: 14 }, (_, n) => designFrom(15 + 5 * n, 'cm'));
/** Sizes are built in steps of 5 cm; a section is not tried wider than 40 cm. */
const STEP = designFrom(5, 'cm'), WIDEST = designFrom(40, 'cm');
/** The widths tried after the first when it holds no design: the next multiples of 5 cm, up to the widest. */
export const widerWidths = (from: number): number[] => Array.from({ length: Math.max(0, Math.floor(WIDEST / STEP) - Math.floor(from / STEP)) }, (_, n) => (Math.floor(from / STEP) + n + 1) * STEP);
/** A design's search at another width: the same depths, or the same fixed depth. */
export function atWidth(configuration: DesignConfiguration, width: number): DesignConfiguration {
  const search = configuration.constraints.sections;
  const sections = search.mode === 'fixed' ? { ...search, section: { ...search.section, width } } : search.mode === 'list' ? { ...search, sections: search.sections.map((section) => ({ ...section, width })) } : search;
  return { ...configuration, constraints: { ...configuration.constraints, sections } };
}

/**
 * What the project already knows of every confined wall, gathered for the design engine: the plan gives
 * the wall, its columns and the walls across them; Metrados and the shear check give Pg and Vm;
 * the seismic analysis gives the wall actions. Only the design criteria come from the user.
 */
export function confinementPlan(document: ProjectDocument, criteria: DesignConfiguration, materials: DesignMaterials): ConfinementPlan {
  const jobs = currentJobRecords(document);
  return confinementPlanFrom({ settings: document.settings, analysis: jobs.analysis?.data, shear: jobs['local-shear']?.data, axial: jobs.verification?.data.axialByLevel, metering: jobs.metering?.data }, criteria, materials);
}

/** The results the plan reads; only current ones are passed. */
export interface ConfinementSources {
  settings: ProjectSettings;
  analysis: StructuralAnalysisResult | undefined;
  shear: LocalShearResult | undefined;
  axial: readonly WallAxialVerification[] | undefined;
  /** What each lintel carries, as Metrados gives it; unset where only walls are designed. */
  metering?: BuildingVerificationResult | undefined;
}

/** The engine of the analysis the shear check read: the one every design of step 8 takes its actions from. */
export function designEngine(analysis: StructuralAnalysisResult, shear: LocalShearResult, combinations: readonly SeismicCombination[]) {
  const engine = analysis.engines.find((item) => shear.rows.some((row) => row.engine === item.engine));
  return engine && withCombinations(engine, combinations);
}

export function confinementPlanFrom({ settings, analysis, shear, axial, metering }: ConfinementSources, criteria: DesignConfiguration, materials: DesignMaterials): ConfinementPlan {
  if (!analysis) return { tasks: [], blocked: 'Ejecuta Análisis sísmico.' };
  if (!shear) return { tasks: [], blocked: 'Ejecuta Verificación de corte.' };
  if (!axial?.length) return { tasks: [], blocked: 'Ejecuta Verificación axial.' };
  const engine = designEngine(analysis, shear, seismicCombinationsOf(settings));
  if (!engine) return { tasks: [], blocked: 'La verificación de corte no corresponde al análisis sísmico vigente.' };
  const levels = [...analysis.levels].sort((a, b) => a.elevation - b.elevation);
  const firstLevel = levels[0]?.id;
  const buildingHeight = builtLength(levels.at(-1)?.elevation ?? 0);
  const slabThickness = Math.max(0, ...(settings.building.typicalFloor.slabAssignments ?? []).map((item) => item.regime.thickness ?? 0));
  const bondBeams = new Map(settings.building.levels.map((level) => [level.id, (level as { bondBeamDepth?: number }).bondBeamDepth]));
  const objects = planObjects(settings).filter((object) => !object.excluded);
  const walls = objects.filter((object) => object.category === 'wall' && measured(object));
  const columns = objects.filter((object) => object.category === 'column');
  const lintels = objects.filter((object) => object.category === 'lintel' && measured(object));
  const result = { engine: engine.engine, modelId: analysis.modelId, cases: engine.cases, diagnostics: engine.diagnostics } as unknown as SpatialStaticAnalysisResult;
  const adapter = new AnalysisResultsAdapter(MASONRY_UI_UNITS);
  const tasks: ConfinementTask[] = [];
  // E.070 24.6: a transverse wall that meets two walls gives each no more than half its length.
  const { tributary: transverseTributary } = wallJunctions(walls, columns);

  // Concrete placas are designed by E.060, not here; they still stand across the masonry walls they meet.
  const placas = placaHandles(settings);
  for (const wall of walls) {
    if (placas.has(wall.handle)) continue;
    const measure = measured(wall)!, axis = measure.axis, wallBox = boxOf(wall);
    const along = (object: Pick<PlanObject, 'points'>) => { const b = boxOf(object); return ((b.x0 + b.x1) / 2) * axis.x + ((b.y0 + b.y1) / 2) * axis.y; };
    const ends = [Math.min(...wall.points.map((p) => p.x * axis.x + p.y * axis.y)), Math.max(...wall.points.map((p) => p.x * axis.x + p.y * axis.y))] as const;
    const normal = { x: -axis.y, y: axis.x };
    const own: Column[] = columns.filter((column) => touches(boxOf(column), wallBox)).map((column) => {
      const b = boxOf(column), alongSize = Math.abs(axis.x) > .5 ? b.x1 - b.x0 : b.y1 - b.y0, acrossSize = Math.abs(axis.x) > .5 ? b.y1 - b.y0 : b.x1 - b.x0;
      const across = walls.filter((other) => other.handle !== wall.handle && perpendicular(other, wall) && touches(boxOf(other), b));
      // The sides of the column, across the wall, that a transverse wall runs to.
      const centre = (b.x0 + b.x1) / 2 * normal.x + (b.y0 + b.y1) / 2 * normal.y;
      const sides = new Set(across.flatMap((other) => {
        const reach = other.points.map((point) => point.x * normal.x + point.y * normal.y);
        return [...(Math.max(...reach) > centre + CONTACT ? [1] : []), ...(Math.min(...reach) < centre - CONTACT ? [-1] : [])];
      }));
      const bearing = Math.max(0, ...lintels.filter((lintel) => perpendicular(lintel, wall) && touches(boxOf(lintel), b)).map((lintel) => builtLength(measured(lintel)!.thickness)));
      return { object: column, along: along(column), section: { id: `${builtLength(acrossSize)}x${builtLength(alongSize)}`, width: builtLength(acrossSize), depth: builtLength(alongSize) }, across, bothSides: sides.size === 2, bearing };
    }).sort((a, b) => a.along - b.along);
    // Braced: a confined wall has its columns at both ends and its solera above, checked below before it is designed.
    const braced = true;

    levels.forEach((level, index) => {
      const task = (kind: ConfinementTask['kind'], label: string, suffix: string): ConfinementTask => ({ id: `${level.id}/${wall.name}/${suffix}`, wallId: wall.name, levelId: level.id, kind, label, axis: { x: axis.x, y: axis.y } });
      const missing = (reason: string) => { tasks.push({ ...task('column', 'Muro', 'muro'), missing: reason }); };
      const axialRow = axial.find((row) => sameTag(row.tag, wall.name) && row.levelId === level.id);
      // Only the earthquake along the wall: the shear check gives Vu and Mu for those cases alone.
      const shearRows = shear.rows.filter((row) => row.engine === engine.engine && sameTag(row.wallId, wall.name) && row.levelId === level.id && row.ultimateShear !== undefined);
      if (!axialRow || !shearRows.length) return missing('Sin Metrado, o sin Vu y Mu de la Verificación de corte: ejecútala de nuevo.');
      if (own.length < 2) return missing('Necesita una columna de confinamiento en cada extremo.');
      const length = axialRow.wallLength;
      const tolerance = Math.max(CONTACT, ...own.map((column) => fromDesign(column.section.depth, 'length') / 2 + CONTACT));
      if (Math.abs(own[0]!.along - ends[0]) > tolerance || Math.abs(own.at(-1)!.along - ends[1]) > tolerance) return missing('Necesita una columna de confinamiento en cada extremo.');
      if (!(slabThickness > 0)) return missing('Define el espesor de las losas.');
      const panels = own.slice(1).map((column, n) => column.along - own[n]!.along);
      const largestPanel = Math.min(length, Math.max(...panels, length / 2));
      const gravity = shearRows[0]!.gravity;
      const panelLoad = (n: number) => (panels[n] ?? 0) / length * gravity;
      /**
       * E.070 27.3 (Pc): what the walls across a column bring, by their tributary length of 24.6, 25% of their
       * length or 6 times their thickness, whichever is greater, and no more than half of it when they meet two
       * walls. Pg of each is that of its shear check, or of its metering with the same reduced live load; a wall
       * neither has does not stand on this level.
       */
      const liveFactor = shearRows[0]!.liveFactor;
      const transverseLoad = (column: Column) => column.across.reduce((sum, other) => {
        const row = shear.rows.find((item) => item.engine === engine.engine && sameTag(item.wallId, other.name) && item.levelId === level.id);
        const metered = axial.find((item) => sameTag(item.tag, other.name) && item.levelId === level.id);
        const source = row ? { pg: row.gravity, length: row.length, thickness: row.thickness }
          : metered ? { pg: metered.serviceDeadLoad + liveFactor * metered.serviceLiveLoad, length: metered.wallLength, thickness: metered.effectiveThickness } : undefined;
        if (!source || !(source.length > 0)) return sum;
        const tributary = transverseTributary(other, source.length, source.thickness);
        return sum + source.pg / source.length * tributary;
      }, 0);
      const clearHeight = axialRow.clearHeight ?? (level.elevation - (levels[index - 1]?.elevation ?? 0) - slabThickness);
      const element = (kind: DesignElement['kind'], id: string, elementLength: number): DesignElement => ({ id, kind, wallId: wall.name, levelId: level.id, length: builtLength(elementLength), wallThickness: builtLength(axialRow.effectiveThickness), slabThickness: builtLength(slabThickness) });
      interface Variant { position: WallDemandContext['position']; left: number; right: number; transverse: number; tag: string }
      const context = ({ position, left, right, transverse }: Variant, row: typeof shearRows[number]): Omit<WallDemandContext, 'analysisLevel'> => {
        const first = shear.rows.find((item) => item.engine === row.engine && item.caseId === row.caseId && sameTag(item.wallId, wall.name) && item.levelId === firstLevel);
        return { story: index + 1, position, wallLength: builtLength(length), largestPanel: builtLength(largestPanel), columnCount: own.length,
          vmCurrent: toDesign(row.capacity, 'force'), vmFirst: toDesign(first?.capacity ?? row.capacity, 'force'), ...(row.cracked === undefined ? {} : { cracked: row.cracked }), gravity: { direct: 0, leftPanel: toDesign(left, 'force'), rightPanel: toDesign(right, 'force'), transverseTributary: toDesign(transverse, 'force') } };
      };
      /** The case of a variant as its demand point is named. */
      const caseOf = (row: typeof shearRows[number], variant: Variant) => variant.tag ? `${row.caseId} ${variant.tag}` : row.caseId;
      /** What the wall gives each demand point: Pg, Vu and Mu of the shear check and the context Table 11 is worked from. */
      const basesOf = (variants: readonly Variant[]): ConfinementBasis[] => shearRows.flatMap((row) => variants.map((variant) => ({ caseId: caseOf(row, variant),
        wallGravity: toDesign(row.gravity, 'force'), ultimateShear: toDesign(row.ultimateShear!, 'force'), ultimateMoment: toDesign(row.ultimateMoment!, 'moment'), context: context(variant, row) })));
      /** Demand points of every case, with the Vu and Mu of the shear check; points of the same cracking regime design together. */
      const demands = (designed: DesignElement, variants: readonly Variant[]): DesignDemandSet[] => {
        const sets = shearRows.flatMap((row) => variants.map((variant) => {
          const set = adapter.amplifiedWall(result, designed, { forceUnit: 'kN', lengthUnit: 'm', modelRevision: analysis.modelId, analysisRevision: analysis.analysisId, caseIds: [row.caseId], equilibriumTolerance: Number.MAX_VALUE, actionLevel: 'wall-procedure' }, context(variant, row), [{ caseId: row.caseId, shear: row.ultimateShear!, moment: row.ultimateMoment! }]);
          return { ...set, points: set.points.map((point) => ({ ...point, caseId: caseOf(row, variant) })) };
        }));
        const regimes = [...new Set(sets.map((set) => set.regime))];
        return regimes.map((regime) => { const same = sets.filter((set) => set.regime === regime); return { ...same[0]!, points: same.flatMap((set) => set.points) }; });
      };
      const configured = (base: ConfinementTask, designed: DesignElement, variants: readonly Variant[], sections: DesignConfiguration['constraints']['sections'], transverse: boolean, anchorage: Partial<DesignConfiguration['context']['anchorage']> = {}) => demands(designed, variants).forEach((demandSet, n, all) => {
        const bases = basesOf(variants);
        const suffix = all.length > 1 ? ` (${demandSet.regime === 'cracked' ? 'agrietado' : 'sin agrietar'})` : '';
        tasks.push({ ...base, id: base.id + (n ? `/${demandSet.regime}` : ''), label: base.label + suffix, bases, configuration: {
          ...criteria, materials, demands: { ...demandSet, element: designed },
          context: { ...criteria.context, story: index + 1, totalStories: levels.length, buildingHeight, transverseWall: transverse, wallBraced: braced, anchorage: { ...criteria.context.anchorage, ...anchorage } },
          constraints: { ...criteria.constraints, sections },
        } });
      });
      try {
        // A solera is as wide as its wall. A column is as wide as it is drawn, never less than its wall (E.070: the least
        // thickness of a confinement element is the effective thickness of the wall); the design picks the depths.
        const bondBeam = bondBeams.get(level.id), width = builtLength(axialRow.effectiveThickness);
        // Where each end of a bar finds its anchorage (E.070 11.9, 20.5): a column's verticals in the footing below the
        // first storey and in the solera over the last, as deep as each lets them in past its cover; between storeys
        // they run on into the next, lapped there (E.070 11.5: never in the first storey). A solera's, in its end columns.
        const cover = criteria.context.cover, storeyHeight = (n: number) => (levels[n]?.elevation ?? 0) - (levels[n - 1]?.elevation ?? 0) - slabThickness;
        const first = index === 0, last = index === levels.length - 1, soleraDepth = bondBeam && bondBeam > 0 ? bondBeam : slabThickness;
        const columnAnchorage = {
          startAvailable: first ? criteria.context.anchorage.footingEmbedment : builtLength(storeyHeight(index - 1)),
          endAvailable: last ? builtLength(soleraDepth) - cover : builtLength(storeyHeight(index + 1)),
          lapSplices: !first,
        };
        // Under a lintel, from its width itself up, though it is not a step of 5 cm.
        const depthsAt = (across: number, least = 0) => ({ mode: 'list' as const, sections: [...new Set([...(least > 0 ? [least] : []), ...DEPTHS.filter((depth) => depth > least + 1e-9)])].map((depth) => ({ width: across, depth })) });
        const searched = depthsAt(width);
        const solera = element('solera', `${level.id}/${wall.name}/solera`, length);
        // Its bars anchor in the end columns, as long as the columns are along the wall.
        const place = (columns: readonly Column[]): ConfinementPlace => ({ wallLength: ends[1] - ends[0], clearHeight, along: columns.map((column) => column.along - ends[0]), depths: columns.map((column) => fromDesign(column.section.depth, 'length')) });
        configured({ ...task('solera', 'Solera', 'solera'), place: place([]), drawnWidth: width, widths: widerWidths(width) }, solera, [{ position: 'edge', left: 0, right: 0, transverse: 0, tag: '' }],
          bondBeam && bondBeam > 0 ? { mode: 'list', sections: [{ width, depth: builtLength(bondBeam) }] } : searched, false,
          { startJointLength: own[0]!.section.depth, endJointLength: own.at(-1)!.section.depth,
            startAvailable: own[0]!.section.depth - cover, endAvailable: own.at(-1)!.section.depth - cover });
        // Pc: half of each panel beside the column and the walls across it, as E.070 27.3 asks. The lightest and heaviest columns of a group bound its design.
        const pc = (item: { left: number; right: number; transverse: number }) => (item.left + item.right) / 2 + item.transverse;
        for (const position of ['edge', 'interior'] as const) {
          const same = own.map((column, n) => ({ column, left: panelLoad(n - 1), right: panelLoad(n), transverse: transverseLoad(column), n })).filter(({ n }) => (n === 0 || n === own.length - 1) === (position === 'edge'))
            .sort((a, b) => pc(a) - pc(b));
          if (!same.length) continue;
          const low = same[0]!, high = same.at(-1)!;
          const column = element('column', `${level.id}/${wall.name}/${position}`, clearHeight);
          const variants: Variant[] = Math.abs(pc(high) - pc(low)) < 1e-9 ? [{ position, left: low.left, right: low.right, transverse: low.transverse, tag: '' }]
            : [{ position, left: low.left, right: low.right, transverse: low.transverse, tag: 'Pc mín' }, { position, left: high.left, right: high.right, transverse: high.transverse, tag: 'Pc máx' }];
          // δ = 1 only for columns with transverse walls on both sides (E.070, symbols); one design serves the whole group,
          // so it is as wide as the narrowest of them: wider ones are not counted on for more than they all have.
          const across = Math.max(width, Math.min(...same.map(({ column: item }) => item.section.width)));
          configured({ ...task('column', position === 'edge' ? 'Columnas de extremo' : 'Columnas interiores', position), columns: same.map(({ column: item }) => item.object.name), place: place(same.map(({ column: item }) => item)), drawnWidth: across, widths: widerWidths(across) }, column, variants, depthsAt(across, Math.max(...same.map(({ column: item }) => item.bearing))), same.every(({ column: item }) => item.bothSides), columnAnchorage);
        }
      } catch (error) {
        missing((error as Error).message);
      }
    });
  }
  return { tasks: [...tasks, ...lintelTasks({ settings, engine, metering, levels, buildingHeight, cover: toDesign(confinementCriteria(settings).lintelCover, 'length') }, criteria, materials)] };
}
