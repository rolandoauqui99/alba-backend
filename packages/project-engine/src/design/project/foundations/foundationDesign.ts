import { E050ShallowFoundations2018, E060FoundationBeam2009, type PlainStripDesign, type ReinforcedStripDesign, type RuleResult } from '@app-alba/peru-rne';
import type { BuildingVerificationResult, EngineSummary } from '../../../shared/contracts.js';
import { MODEL_UNITS, modelValueFrom, modelValueIn } from '../../../shared/units.js';
import { designFrom } from '../designUnits.js';
import { measured, planObjects, sameTag, type PlanObject } from '../geometry.js';
import { isOnLevel } from '../objectLevels.js';
import type { ConfinementElementRecord, ProjectSettings } from '../ProjectDocument.js';
import { boxOf, perpendicular, wallJunctions } from '../wallJunctions.js';
import { footingDesigns, type FootingBearing, type GoverningPressure } from './footingDesign.js';
import { plinthDesigns } from './plinthDesign.js';
import { footingOf, foundationBeamOf, plinthOf, seismicAllowableOf, soilSeismicFactor, type SoilSettings } from './soil.js';
import { baseLevelOf, baseRows, baseSeismicActions } from './wallBases.js';
import { footingLines, gravityMoment, stripActions, wallStrips, type Strip } from './strips.js';
import { faceLaps, footingLap, plinthFaces, spliceChecks } from './splices.js';

/** The rules work in the project's own units: nothing is converted. */
const e050 = new E050ShallowFoundations2018(MODEL_UNITS.units);
const e060Beam = new E060FoundationBeam2009(MODEL_UNITS.units);
/** A wall's end, where a foundation beam ties it to a wall across: within this share of its length from either end. */
const END_SHARE = 0.15;
/** A wall across stands on a wall's axis when the axis passes within this of it. */
const IN_AXIS = 0.02;
/** Widths are built in steps of 5 cm, from the narrowest a trench is dug (Hernández 2012, Ch. XII): 0,40 m. */
const STEP = modelValueFrom(0.05, 'length', 'm'), NARROWEST = modelValueFrom(0.4, 'length', 'm');
/** A footing is not tried more than this many steps wider than its gravity loads ask, for the earthquake. */
const STEPS = 20;
/** Strip footings over this share of the plan make a mat the better foundation (Hernández 2012, Ch. XII). */
const MAT_SHARE = 0.5;
/** A length of the model as the detail keeps it: built to the millimetre, in the units of the designs. */
const kept = (value: number) => designFrom(Math.round(modelValueIn(value, 'length', 'mm')), 'mm');
const cm = (value: number) => String(Number(modelValueIn(value, 'length', 'cm').toFixed(1)));
const stepUp = (value: number) => Math.max(NARROWEST, Math.ceil(value / STEP - 1e-9) * STEP);

/** A foundation as built, in the units of the designs: the footing, of plain concrete or reinforced, and the sobrecimiento over it. */
export interface FoundationDetail {
  /** Reinforced, its bars across hooked where they do not develop straight (15.6), and the lap of those along it (12.15). */
  footing: { kind: 'plain' | 'reinforced'; width: number; thickness: number; cover: number; bar?: { diameter: number; spacing: number; hooked?: boolean }; longitudinalSpacing?: number; lap?: number };
  /** Reinforced, its stirrups' spacing and the laps of its bars on each face (12.15). */
  plinth: { kind: 'plain' | 'reinforced'; width: number; height: number; cover: number; bars?: { diameter: number; count: number }; stirrup?: number; stirrupSpacing?: number; lap?: { bottom: number; top: number } };
  /**
   * The foundation beams that tie it to the walls at its ends, or to the strips that pass them: the same bars on both
   * faces, and closed stirrups; where each runs in the plan, from the joint to the far end, in the model's units.
   */
  beams?: readonly { to: string; width: number; depth: number; bars: { count: number; diameter: number }; stirrup: { diameter: number; spacing: number }; lap?: { bottom: number; top: number }; start?: { x: number; y: number }; end?: { x: number; y: number } }[];
}

/**
 * A wall's foundation worked step by step, in the units of the model: its service loads and the soil's (σt, Df, γ), the
 * width its gravity loads ask, B = (PD + PL) / (L·(σt − γ·Df)), the width adopted, the pressure in service on it, and
 * that of the earthquake case that governs it against the allowable pressure with earthquake.
 */
export interface FoundationProcedure {
  /** Founded on a strip that runs under several walls, or tied to others by foundation beams. */
  strip?: readonly string[];
  tied?: readonly string[];
  values: { PD: number; PL: number; L: number; gamma: number; Df: number; qa: number; fill: number; Bg: number; B: number; serviceLoad: number; area: number; service: number;
    qs: number; seismicLoad?: number; seismicArea?: number; seismic?: number; thickness: number; plinthWidth: number; plinthHeight: number };
  /** The earthquake case that governs. */
  caseId?: string;
  /**
   * The footing designed as concrete under the factored pressure that governs it, over the wall's length: the moment at
   * the critical section, the shear at d from the wall and, reinforced, the bars across it (E.060 15 and 22).
   */
  structure?: FootingStructure;
}

/** The structural design of a footing, in the units of the model and over the wall's length. */
export interface FootingStructure {
  kind: 'plain' | 'reinforced';
  combination: string;
  caseId?: string;
  /** The factored pressure on the soil, without the footing and the fill. */
  pressure: number;
  /** d, reinforced; the thickness 50 mm less against the soil, plain. */
  depth: number;
  moment: number;
  shear: number;
  shearCapacity: number;
  momentCapacity?: number;
  requiredArea?: number;
  minimumArea?: number;
  providedArea?: number;
  barDiameter?: number;
  spacing?: number;
}

/**
 * A footing widened while the earthquake asks it, in steps of 5 cm, as far as STEPS of them. A width that still fails
 * is no answer, and a wider footing is a shorter rectangle for its resultant: the width its gravity loads ask stays then,
 * and how far it was tried is kept to be said.
 */
function widened<T extends { worst: { outside: boolean; result: RuleResult } | undefined }>(start: number, at: (width: number) => T): { width: number; seismic: T; tried?: number } {
  let width = start, seismic = at(width);
  for (let n = 0; n < STEPS && seismic.worst?.result.status === 'fail' && !seismic.worst.outside; n++) seismic = at(width += STEP);
  const holds = !seismic.worst || (!seismic.worst.outside && seismic.worst.result.status !== 'fail');
  return holds || width === start ? { width, seismic } : { width: start, seismic: at(start), tried: width };
}

/** The structural design of a footing as the report shows it, from its design under the pressure that governs. */
function footingStructure(governing: GoverningPressure, reinforced: ReinforcedStripDesign | undefined, plain: PlainStripDesign | undefined, barDiameter: number): FootingStructure {
  const common = { combination: governing.combination, ...(governing.caseId ? { caseId: governing.caseId } : {}), pressure: governing.pressure };
  if (reinforced) return { kind: 'reinforced', ...common, depth: reinforced.depth, moment: reinforced.moment, shear: reinforced.shear, shearCapacity: reinforced.shearCapacity,
    ...(reinforced.requiredArea !== undefined ? { requiredArea: reinforced.requiredArea } : {}), minimumArea: reinforced.minimumArea, providedArea: reinforced.providedArea,
    barDiameter, spacing: reinforced.spacing };
  const own = plain!;
  return { kind: 'plain', ...common, depth: own.effectiveThickness, moment: own.moment, momentCapacity: own.momentCapacity, shear: own.shear, shearCapacity: own.shearCapacity };
}

const failing = (checks: readonly RuleResult[]) => [...new Set(checks.filter((check) => check.status === 'fail').map((check) => `${check.title} (${check.code} ${check.clause})`))];

type Row = ReturnType<typeof baseRows>[number];
/** A footing of a wall across, cast with this one: where along the wall it meets it, its width and its share. */
interface Flange { at: number; width: number; length: number; row: Row }

/**
 * The footing of a wall cast as one with those of the walls across it, taken as the rectangle of E.050 23.3: its own
 * B × L, and each wall across by what E.070 24.6 lets it work with this one, at the width of its own footing.
 */
function flangedFoundation(width: number, row: Row, flanges: readonly Flange[]) {
  const pieces = [{ area: width * row.wallLength, at: row.wallLength / 2, own: width * row.wallLength ** 3 / 12 },
    ...flanges.map((flange) => ({ area: flange.width * flange.length, at: flange.at, own: flange.length * flange.width ** 3 / 12 }))];
  const area = pieces.reduce((sum, piece) => sum + piece.area, 0), centre = pieces.reduce((sum, piece) => sum + piece.area * piece.at, 0) / area;
  const inertia = pieces.reduce((sum, piece) => sum + piece.own + piece.area * (piece.at - centre) ** 2, 0);
  const share = (load: (row: Row) => number) => flanges.reduce((sum, flange) => sum + load(flange.row) * flange.length / flange.row.wallLength, 0);
  return { area, equivalent: e050.equivalentRectangle(area, inertia), dead: share((item) => item.serviceDeadLoad), live: share((item) => item.serviceLiveLoad) };
}

/**
 * The foundation under each wall of the first storey (E.050 2018):
 * - its width B for the service loads, dead and live, with the weight of the footing and the fill over it (5.11, 22),
 *   never narrower than a trench is dug, in steps of 5 cm;
 * - verified with each earthquake case either way, unamplified (5.11), on its footing cast as one with those of the
 *   walls across it, the rectangle of the same area and inertia (23.3), over its effective area (28), against the
 *   allowable pressure with earthquake; widened while that helps, not where the resultant falls outside it;
 * - a wall in line with others on its axis, joined to them by a column, a lintel or by touching, is founded on the strip
 *   that runs under them all, as it is built: one width along it, its loads and the earthquake on it those of all its
 *   walls, its length the strip's;
 * - at that width, the footing and the sobrecimiento by E.060, of the kind and section the project sets.
 * Strip footings over half of the plan are said to make a mat the better choice. What lacks for it, said.
 */
export function foundationRecords(settings: ProjectSettings, soil: SoilSettings, verification: BuildingVerificationResult | undefined, engine: EngineSummary | undefined): { records: ConfinementElementRecord[]; blocked?: string } {
  if (!verification) return { records: [], blocked: 'Ejecuta Verificación axial para tener las cargas de los muros.' };
  const allowable = soil.allowablePressure;
  if (!(allowable && allowable > 0)) return { records: [], blocked: 'Falta la presión admisible del estudio de suelos en Diseñar > Cimentación.' };
  const seismicAllowable = seismicAllowableOf({ ...soil, allowablePressure: allowable }), factor = soilSeismicFactor(soil);
  const base = baseLevelOf(verification) ?? '', rows = baseRows(verification, base), fill = soil.unitWeight * soil.depth;
  if (!(allowable > fill)) return { records: [], blocked: 'La presión admisible no alcanza ni para el peso del cimiento y del relleno.' };
  // B by gravity: (D + L)/L + γ·Df·B ≤ q adm.
  const gravityWidth = new Map(rows.map((row) => [row.tag, stepUp((row.serviceDeadLoad + row.serviceLiveLoad) / row.wallLength / (allowable - fill))]));
  // The walls across each one, where they meet it, by the plan of the first storey.
  const objects = planObjects(settings).filter((object) => !object.excluded && isOnLevel(settings, object.handle, base));
  const walls = objects.filter((object) => object.category === 'wall' && measured(object)), columns = objects.filter((object) => object.category === 'column');
  const lintels = objects.filter((object) => object.category === 'lintel');
  // E.060 15: the footings of masonry walls are joined, as one strip or by foundation beams, through a reinforced
  // footing or sobrecimiento; with both of plain concrete, each wall stands on its own footing.
  const joinable = footingOf(soil).kind === 'reinforced' || plinthOf(soil).kind === 'reinforced';
  const strips = joinable ? wallStrips(walls, columns, lintels, rows) : new Map<string, Strip>(), lines = joinable ? footingLines(walls, columns, lintels, rows) : [];
  const actionsOf = (row: Row) => baseSeismicActions(engine, row, base);
  const { meets, tributary } = wallJunctions(walls, columns);
  const flangesOf = (row: Row, width: number): Flange[] => {
    const wall = walls.find((item) => sameTag(item.name, row.tag));
    if (!wall) return [];
    const axis = measured(wall)!.axis, along = (object: PlanObject) => { const b = boxOf(object); return ((b.x0 + b.x1) / 2) * axis.x + ((b.y0 + b.y1) / 2) * axis.y; };
    const start = Math.min(...wall.points.map((p) => p.x * axis.x + p.y * axis.y));
    return walls.filter((other) => other !== wall && perpendicular(other, wall) && meets(wall, other)).flatMap((other) => {
      const across = rows.find((item) => sameTag(item.tag, other.name));
      if (!across) return [];
      // Beyond the footing of this wall, the share of the wall across, at the width of its own footing.
      const length = Math.max(0, tributary(other, across.wallLength, across.effectiveThickness) - width / 2);
      return length > 0 ? [{ at: Math.min(row.wallLength, Math.max(0, along(other) - start)), width: gravityWidth.get(across.tag)!, length, row: across }] : [];
    });
  };
  const footing = footingOf(soil), plinth = plinthOf(soil), depth = e050.checkDepth(soil.depth, soil.onRock);
  // The sobrecimiento rises from the footing to the finished floor: a footing as thick as it is buried leaves none.
  if (!(plinth.height > 0)) return { records: [], blocked: `El cimiento de ${cm(footing.thickness)} cm es tan alto como lo que lo entierra Df más el desnivel del piso sobre el terreno: no deja altura para el sobrecimiento.` };
  const plinths = new Map(plinthDesigns(soil, verification, engine).map((design) => [design.wall, design]));
  /**
   * A strip at a width, with each earthquake case on it: its walls' service loads with the strip's footing and fill,
   * the moment of them all about its centre; widened, all along, while that helps.
   */
  const stripDesigns = new Map<Strip, { width: number; seismic: ReturnType<typeof stripSeismic>; tried?: number | undefined }>();
  function stripSeismic(strip: Strip, width: number) {
    // Its walls' service loads, each at its own centre; the footing and the fill, at the strip's.
    const area = width * strip.length, gravity = strip.members.reduce((sum, { row }) => sum + row.serviceDeadLoad + row.serviceLiveLoad, 0) + fill * area, turning = gravityMoment(strip, 1, 1);
    const cases = stripActions(strip, actionsOf).flatMap(({ caseId, axial, moment }) => [gravity + axial * factor, gravity - axial * factor].filter((load, n) => load > 0 && (n === 0 || axial > 0)).map((load) => {
      const effective = e050.effectiveDimensions(width, strip.length, load, 0, turning + moment * factor);
      return { caseId, load, area: effective.area, outside: !(effective.area > 0), result: e050.checkPressure(load, effective.area, seismicAllowable, 'seismic') };
    }));
    return { foundation: { area, equivalent: undefined, dead: 0, live: 0 }, worst: cases.find((item) => item.outside) ?? cases.find((item) => item.result.status === 'fail') ?? cases[0] };
  }
  const stripDesign = (strip: Strip) => {
    let found = stripDesigns.get(strip);
    if (!found) {
      stripDesigns.set(strip, found = widened(Math.max(...strip.members.map(({ row }) => gravityWidth.get(row.tag)!)), (width) => stripSeismic(strip, width)));
    }
    return found;
  };
  const designed = rows.map((row) => {
    const strip = strips.get(row.tag);
    if (strip) {
      const { width, seismic, tried } = stripDesign(strip), area = width * row.wallLength;
      return { row, width, seismic, strip, tried, static: e050.checkPressure(row.serviceDeadLoad + row.serviceLiveLoad + fill * area, area, allowable, 'static') };
    }
    /** The earthquake on the footing at a width: each case either way, the worst; outside, worst of all. */
    const seismicAt = (width: number) => {
      const foundation = flangedFoundation(width, row, flangesOf(row, width)), gravity = row.serviceDeadLoad + row.serviceLiveLoad + foundation.dead + foundation.live + fill * foundation.area;
      const cases = baseSeismicActions(engine, row, base).flatMap(({ caseId, axial, moment }) => [gravity + axial * factor, gravity - axial * factor].filter((load) => load > 0).map((load) => {
        const effective = e050.effectiveDimensions(foundation.equivalent.width, foundation.equivalent.length, load, 0, moment * factor);
        return { caseId, load, area: effective.area, outside: !(effective.area > 0), result: e050.checkPressure(load, effective.area, seismicAllowable, 'seismic') };
      }));
      return { foundation, worst: cases.find((item) => item.outside) ?? cases.find((item) => item.result.status === 'fail') ?? cases[0] };
    };
    const { width, seismic, tried } = widened(gravityWidth.get(row.tag)!, seismicAt), area = width * row.wallLength;
    return { row, width, seismic, strip: undefined, tried, static: e050.checkPressure(row.serviceDeadLoad + row.serviceLiveLoad + fill * area, area, allowable, 'static') };
  });
  const bearings = new Map(designed.map(({ row, width, seismic, strip }): [string, FootingBearing] => [row.tag, strip
    ? { width, strip: { walls: strip.walls, length: strip.length, strip, actions: stripActions(strip, actionsOf) } }
    : { width, ...(seismic.foundation.equivalent ? { equivalent: seismic.foundation.equivalent } : {}), dead: seismic.foundation.dead, live: seismic.foundation.live }]));
  let structural = new Map(footingDesigns(soil, verification, engine, (wall) => bearings.get(wall)).map((design) => [design.wall, design]));
  /**
   * Foundation beams where a wall's own footing cannot hold the earthquake, and walls across meet it at its ends, or
   * strips pass them: each carries to them the uplift of the wall's end under 0,9 CM − CS, T = Mu/L − Pu/2, along as
   * much of them as their weight takes to hold it, l = T / (0,9 of their dead load and of their footing and fill per
   * metre), no farther than they reach: T as a shear, T·l/2 as a moment. Tied, the wall's footing and that much of
   * theirs, with its load, work as one rigid foundation, the rectangle of E.050 23.3, checked as any footing.
   */
  const beamSettings = foundationBeamOf(soil), barArea = (diameter: number) => Math.PI * diameter ** 2 / 4;
  const beamed = new Map<string, { width: number; tried?: number | undefined; seismic: ReturnType<typeof beamSeismic>; beams: { to: string; uplift: number; moment: number; start: { x: number; y: number }; end: { x: number; y: number }; result: ReturnType<typeof e060Beam.design> }[] }>();
  function endNeighbours(row: Row, uplift: number) {
    // How far along a wall or a strip across its weight holds the uplift, within what it reaches beyond the joint.
    const engaged = (across: Row, width: number, arm: number) => {
      const perMetre = 0.9 * (across.serviceDeadLoad / across.wallLength + fill * width);
      return Math.min(arm, Math.max(width, perMetre > 0 ? uplift / perMetre : arm));
    };
    const wall = walls.find((item) => sameTag(item.name, row.tag));
    if (!wall) return [];
    const measure = measured(wall)!, axis = measure.axis, along = (point: { x: number; y: number }) => point.x * axis.x + point.y * axis.y;
    const start = Math.min(...wall.points.map(along)), tolerance = Math.max(END_SHARE * row.wallLength, measure.thickness);
    const nearEnd = (at: number) => at <= tolerance || at >= row.wallLength - tolerance;
    // On a line across this one, through `centre` along `way`: the joint where this wall's axis meets it, and the point `s` along it.
    const onLine = (centre: { x: number; y: number }, way: { x: number; y: number }) => {
      const on = (point: { x: number; y: number }) => (point.x - centre.x) * way.x + (point.y - centre.y) * way.y, point = (s: number) => ({ x: centre.x + way.x * s, y: centre.y + way.y * s });
      return { on, point, joint: on(measure.center) };
    };
    const tied = walls.filter((other) => other !== wall && perpendicular(other, wall) && meets(wall, other)).flatMap((other) => {
      const across = rows.find((item) => sameTag(item.tag, other.name)), b = boxOf(other), at = ((b.x0 + b.x1) / 2) * axis.x + ((b.y0 + b.y1) / 2) * axis.y - start;
      if (!across || strips.has(across.tag) || !nearEnd(at)) return [];
      // Along the wall across: the joint, on this wall's axis, and its arms on either side; the beam to the farther end.
      const m = measured(other)!, line = onLine(m.center, m.axis), near = -m.length / 2, far = m.length / 2, end = line.joint - near > far - line.joint ? near : far;
      const width = (designed.find((item) => item.row.tag === across.tag)?.width ?? gravityWidth.get(across.tag))!, length = engaged(across, width, Math.abs(end - line.joint));
      return [{ to: across.tag, row: across, flange: { at: Math.min(row.wallLength, Math.max(0, at)), width, length, row: across } as Flange,
        length, moment: uplift * length / 2, start: line.point(line.joint), end: line.point(line.joint + Math.sign(end - line.joint) * length) }];
    });
    // The strips across this wall that pass by one of its ends, under a door or a window there: tied to the whole strip.
    // Not the line of this wall, nor one of a wall already tied directly.
    const passing = lines.filter((strip) => !strip.walls.some((tag) => sameTag(tag, row.tag) || tied.some((item) => sameTag(item.to, tag)))).flatMap((strip) => {
      const length = Math.hypot(strip.to.x - strip.from.x, strip.to.y - strip.from.y), way = { x: (strip.to.x - strip.from.x) / length, y: (strip.to.y - strip.from.y) / length };
      if (Math.abs(way.x * axis.x + way.y * axis.y) > 0.01) return [];
      const line = onLine(strip.from, way), joint = line.point(line.joint), at = along(joint) - start;
      if (line.joint < -measure.thickness || line.joint > length + measure.thickness || !nearEnd(at) || at < -measure.thickness || at > row.wallLength + measure.thickness) return [];
      const end = line.joint > length / 2 ? 0 : length, members = strip.members.map((item) => item.row);
      const whole = { ...members[0]!, tag: strip.walls.join(', '), wallLength: strip.length, serviceDeadLoad: members.reduce((sum, item) => sum + item.serviceDeadLoad, 0), serviceLiveLoad: members.reduce((sum, item) => sum + item.serviceLiveLoad, 0) } as Row;
      const width = strip.walls.length > 1 ? stripDesign(strip).width : (designed.find((item) => item.row.tag === strip.walls[0])?.width ?? gravityWidth.get(strip.walls[0]!))!, reach = engaged(whole, width, Math.abs(end - line.joint));
      return [{ to: whole.tag, row: whole, flange: { at: Math.min(row.wallLength, Math.max(0, at)), width, length: reach, row: whole } as Flange,
        length: reach, moment: uplift * reach / 2, start: joint, end: line.point(line.joint + Math.sign(end - line.joint) * reach) }];
    });
    // The walls across that its own footing reaches past one of its ends, under a door or a window there: tied by a beam
    // through the opening, from its end to their axis, and along them as far as their weight takes.
    const ownLine = lines.find((line) => line.walls.length === 1 && sameTag(line.walls[0]!, row.tag));
    const lineSpan = ownLine ? [along(ownLine.from) - start, along(ownLine.to) - start].sort((a, b) => a - b) : undefined;
    const beyond = !lineSpan ? [] : walls.filter((other) => other !== wall && perpendicular(other, wall) && !meets(wall, other)
      && ![...tied, ...passing].some((item) => item.to.split(', ').some((tag) => sameTag(tag, other.name)))).flatMap((other) => {
      const across = rows.find((item) => sameTag(item.tag, other.name)), m = measured(other)!;
      const sides = other.points.map((p) => (p.x - measure.center.x) * -axis.y + (p.y - measure.center.y) * axis.x);
      if (!across || Math.min(...sides) > IN_AXIS || Math.max(...sides) < -IN_AXIS) return [];
      const at = along(m.center) - start, gap = at > row.wallLength ? at - row.wallLength : -at;
      if (!(gap > 0) || at < lineSpan[0]! - IN_AXIS || at > lineSpan[1]! + IN_AXIS) return [];
      const line = onLine(m.center, m.axis), near = -m.length / 2, far = m.length / 2, end = line.joint - near > far - line.joint ? near : far;
      const width = (designed.find((item) => item.row.tag === across.tag)?.width ?? gravityWidth.get(across.tag))!, length = engaged(across, width, Math.abs(end - line.joint));
      const wallEnd = { x: measure.center.x + axis.x * (at > row.wallLength ? row.wallLength / 2 : -row.wallLength / 2), y: measure.center.y + axis.y * (at > row.wallLength ? row.wallLength / 2 : -row.wallLength / 2) };
      return [
        // Through the opening: T from the wall's end to the wall across, T·gap at the wall across.
        { to: `${across.tag} bajo el vano`, length: gap, moment: uplift * gap, start: wallEnd, end: line.point(line.joint) },
        { to: across.tag, flange: { at, width, length, row: across } as Flange, length, moment: uplift * length / 2, start: line.point(line.joint), end: line.point(line.joint + Math.sign(end - line.joint) * length) },
      ];
    });
    return [...tied, ...passing, ...beyond];
  }
  function beamSeismic(row: Row, width: number, flanges: readonly Flange[]) {
    const foundation = flangedFoundation(width, row, flanges), gravity = row.serviceDeadLoad + row.serviceLiveLoad + foundation.dead + foundation.live + fill * foundation.area;
    const cases = actionsOf(row).flatMap(({ caseId, axial, moment }) => [gravity + axial * factor, gravity - axial * factor].filter((load) => load > 0).map((load) => {
      const effective = e050.effectiveDimensions(foundation.equivalent.width, foundation.equivalent.length, load, 0, moment * factor);
      return { caseId, load, area: effective.area, outside: !(effective.area > 0), result: e050.checkPressure(load, effective.area, seismicAllowable, 'seismic') };
    }));
    return { foundation, worst: cases.find((item) => item.outside) ?? cases.find((item) => item.result.status === 'fail') ?? cases[0] };
  }
  for (const item of designed) {
    if (item.strip) continue;
    const own = structural.get(item.row.tag), holds = !item.seismic.worst?.outside && item.seismic.worst?.result.status !== 'fail' && !own?.outside;
    // The uplift at the wall's end, the worst of 0,9 CM − CS over its seismic cases: what each beam carries.
    const uplift = Math.max(0, ...actionsOf(item.row).map(({ axial, moment }) => moment / item.row.wallLength - (0.9 * item.row.serviceDeadLoad - axial) / 2));
    const neighbours = holds || !joinable ? [] : endNeighbours(item.row, uplift);
    if (!neighbours.length) continue;
    // Tied, widened again while that helps; the width the gravity loads ask, if it does not.
    const flanges = neighbours.flatMap((item) => 'flange' in item && item.flange ? [item.flange] : []);
    const { width, seismic, tried } = widened(gravityWidth.get(item.row.tag)!, (at) => beamSeismic(item.row, at, flanges));
    const section = { width: beamSettings.width, depth: beamSettings.depth, cover: beamSettings.cover, barDiameter: beamSettings.barDiameter, barArea: barArea(beamSettings.barDiameter), stirrupDiameter: beamSettings.stirrupDiameter, stirrupArea: barArea(beamSettings.stirrupDiameter) };
    const beams = neighbours.map(({ to, length, moment, start, end }) => {
      return { to, uplift, moment, start, end, result: e060Beam.design(section, moment, uplift, beamSettings.concreteStrength, beamSettings.steelYield, length) };
    });
    beamed.set(item.row.tag, { width, tried, seismic, beams });
    bearings.set(item.row.tag, { width, equivalent: seismic.foundation.equivalent, dead: seismic.foundation.dead, live: seismic.foundation.live });
  }
  if (beamed.size) structural = new Map(footingDesigns(soil, verification, engine, (wall) => bearings.get(wall)).map((design) => [design.wall, design]));
  // Every strip footing together, against the gross plan: over half of it, a mat is the better foundation.
  const floorArea = verification.density?.[0]?.floorArea, share = floorArea ? designed.reduce((sum, item) => sum + item.width * item.row.wallLength, 0) / floorArea : 0;
  const mat = share > MAT_SHARE ? `Los cimientos corridos ocupan el ${Math.round(share * 100)} % de la planta: conviene evaluar una losa de cimentación.` : undefined;
  const records = designed.map(({ row, width: alone, seismic: own, strip, tried: triedAlone, static: alonePressure }): ConfinementElementRecord => {
    const design = structural.get(row.tag), over = plinths.get(row.tag), tied = beamed.get(row.tag), seismic = tied?.seismic ?? own;
    const width = tied?.width ?? alone, tried = tied ? tied.tried : triedAlone, area = width * row.wallLength;
    const service = tied ? e050.checkPressure(row.serviceDeadLoad + row.serviceLiveLoad + fill * area, area, allowable, 'static') : alonePressure;
    // Bars too large to be lap spliced, of what is reinforced.
    const spliced = spliceChecks([...(design?.reinforced ? [footing.barDiameter] : []), ...(plinth.kind === 'reinforced' ? [plinth.barDiameter] : []), ...(tied ? [beamSettings.barDiameter] : [])]);
    const checks = [depth, service, ...(seismic.worst ? [seismic.worst.result] : []), ...(design?.checks ?? []), ...(over?.checks ?? []), ...(tied?.beams.flatMap((beam) => beam.result.checks) ?? []), ...spliced];
    const footingOfIt = strip ? `del cimiento corrido de ${strip.walls.join(', ')}` : 'del cimiento';
    const outside = [...(seismic.worst?.outside ? [strip ? `con ${seismic.worst.caseId} la resultante cae fuera ${footingOfIt}`
      : tied ? `con ${seismic.worst.caseId} la resultante cae fuera del cimiento unido por vigas a ${tied.beams.map((beam) => beam.to).join(', ')}` : `con ${seismic.worst.caseId} la resultante cae fuera del cimiento y de los de sus muros transversales`] : []),
      ...(design?.outside ? [`la resultante de ${design.outside} cae fuera ${footingOfIt}`] : [])];
    const fails = [...outside, ...failing(checks)], status = fails.length ? 'REJECTED' : 'VERIFIED';
    const reasons = fails.join('; ').replace(/^./, (letter) => letter.toUpperCase()) + '.';
    const reinforced = design?.reinforced, plinthReinforced = plinth.kind === 'reinforced';
    const keptLaps = (laps: { bottom: number; top: number }) => ({ bottom: kept(laps.bottom), top: kept(laps.top) });
    const plinthLaps = plinthReinforced ? keptLaps(faceLaps({ width: plinth.width, depth: plinth.height, cover: plinth.cover, stirrup: plinth.stirrupDiameter },
      { yieldStrength: plinth.steelYield, diameter: plinth.barDiameter }, plinth.concreteStrength, plinthFaces(plinth.barCount))) : undefined;
    const beamLaps = (bars: number) => keptLaps(faceLaps({ width: beamSettings.width, depth: beamSettings.depth, cover: beamSettings.cover, stirrup: beamSettings.stirrupDiameter },
      { yieldStrength: beamSettings.steelYield, diameter: beamSettings.barDiameter }, beamSettings.concreteStrength, { bottom: bars, top: bars }));
    const detail: FoundationDetail = {
      footing: { kind: footing.kind, width: kept(width), thickness: kept(footing.thickness), cover: kept(footing.cover),
        ...(reinforced ? { bar: { diameter: kept(footing.barDiameter), spacing: kept(reinforced.design.spacing), ...(reinforced.design.availableDevelopment < reinforced.design.development ? { hooked: true } : {}) },
          longitudinalSpacing: kept(reinforced.design.longitudinalSpacing),
          lap: kept(footingLap({ yieldStrength: footing.steelYield, diameter: footing.barDiameter }, footing.concreteStrength, footing.cover, reinforced.design.longitudinalSpacing)) } : {}) },
      plinth: { kind: plinth.kind, width: kept(plinth.width), height: kept(plinth.height), cover: kept(plinth.cover),
        ...(plinthReinforced ? { bars: { diameter: kept(plinth.barDiameter), count: plinth.barCount }, stirrup: kept(plinth.stirrupDiameter),
          ...(over?.reinforced ? { stirrupSpacing: kept(over.reinforced.design.stirrupSpacing) } : {}), lap: plinthLaps! } : {}) },
      ...(tied ? { beams: tied.beams.map(({ to, result, start, end }) => ({ to, width: kept(beamSettings.width), depth: kept(beamSettings.depth),
        bars: { count: result.design.bars, diameter: kept(beamSettings.barDiameter) }, stirrup: { diameter: kept(beamSettings.stirrupDiameter), spacing: kept(result.design.stirrupSpacing) },
        lap: beamLaps(result.design.bars), start, end })) } : {}),
    };
    const kind = (value: 'plain' | 'reinforced') => value === 'plain' ? 'concreto simple' : 'concreto armado';
    const widened = !strip && width > gravityWidth.get(row.tag)! + 1e-9;
    const notes = [...(strip ? [`Cimiento corrido de ${strip.walls.join(', ')}: ${cm(width)} cm de ancho, ${(strip.length).toFixed(2)} m de largo.`] : []),
      ...(widened ? [`El sismo pide ${cm(width)} cm de ancho; la gravedad, ${cm(gravityWidth.get(row.tag)!)} cm.`] : []),
      ...(tried ? [`Ni con ${cm(tried)} cm de ancho alcanza la presión con sismo.`] : []),
      ...(!joinable && (seismic.worst?.outside || seismic.worst?.result.status === 'fail' || design?.outside) ? ['Con cimiento o sobrecimiento armado podría unirse a los cimientos vecinos por vigas de cimentación (E.060 15).'] : []),
      ...(tied ? tied.beams.map(({ to, uplift, moment, result }) => `Viga de cimentación a ${to}, ${cm(beamSettings.width)} × ${cm(beamSettings.depth)} cm: Tu ${uplift.toFixed(0)} kN, Mu ${moment.toFixed(0)} kN·m, ${result.design.bars} barras por cara, estribos @ ${cm(result.design.stirrupSpacing)} cm.`) : []),
      ...(mat ? [mat] : [])];
    const worst = seismic.worst, serviceLoad = row.serviceDeadLoad + row.serviceLiveLoad + fill * area;
    const procedure: FoundationProcedure = {
      ...(strip ? { strip: strip.walls } : {}), ...(tied ? { tied: tied.beams.map((beam) => beam.to) } : {}),
      values: { PD: row.serviceDeadLoad, PL: row.serviceLiveLoad, L: row.wallLength, gamma: soil.unitWeight, Df: soil.depth, qa: allowable, fill, Bg: gravityWidth.get(row.tag)!, B: width,
        serviceLoad, area, service: e050.pressure(serviceLoad, area) ?? NaN, qs: seismicAllowable,
        ...(worst && !worst.outside ? { seismicLoad: worst.load, seismicArea: worst.area, seismic: e050.pressure(worst.load, worst.area) ?? NaN } : {}),
        thickness: footing.thickness, plinthWidth: plinth.width, plinthHeight: plinth.height },
      ...(worst ? { caseId: worst.caseId } : {}),
      ...(design?.governing && (design.reinforced || design.plain) ? { structure: footingStructure(design.governing, design.reinforced?.design, design.plain?.design, footing.barDiameter) } : {}),
    };
    return {
      id: `${base}/${row.tag}/cimiento`, kind: 'footing', wallId: row.tag, levelId: base, label: 'Cimentación', status, foundation: detail, footingProcedure: procedure,
      summary: `Cimiento ${cm(width)} × ${cm(footing.thickness)} cm de ${kind(footing.kind)}; sobrecimiento ${cm(plinth.width)} × ${cm(plinth.height)} cm de ${kind(plinth.kind)}${tied ? `; vigas de cimentación ${cm(beamSettings.width)} × ${cm(beamSettings.depth)} cm a ${tied.beams.map((beam) => beam.to).join(', ')}` : ''}`,
      ...(fails.length ? { message: reasons } : {}), ...(notes.length ? { note: notes.join(' ') } : {}),
    };
  });
  return { records };
}
