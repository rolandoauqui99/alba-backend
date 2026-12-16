import { lintelDepthOf, sillHeightOf } from '@app-alba/analysis-core';
import { frameMember, type FrameCategory } from '@app-alba/structural-core/assembly/FrameMemberSection';
import { physicalLevels } from '../buildingLevels.js';
import { bondBeams } from '../bondBeams.js';
import { measured, planObjects, type PlanObject } from '../geometry.js';
import { isOnLevel } from '../objectLevels.js';
import { placaHandles } from '../objectMaterials.js';
import { openingProblem, openingShape, openingsOf, slabHoles } from '../openings.js';
import { piecesBetween, SHORTEST } from './clearSpans.js';
import { foundationLayout } from '../foundations/foundationLayout.js';
import { foundationBeamOf, soilOf } from '../foundations/soil.js';
import { foundationBeamsBim } from './foundationBeamBim.js';
import { footingRebars, pieceSpan, plinthRebars } from './foundationBarsBim.js';
import { slabRebars, type SlabPanelBim } from './slabBim.js';
import { slabContinuity } from '../slabs/slabContinuity.js';
import { slabMaterials, slabsOf } from '../slabs/slabSettings.js';
import { slabLap } from '../slabs/slabLaps.js';
import { withBimData } from './bimData.js';
import { faceANormal, kindFinishes, wallFaceFinishes, type DefinedFinishes } from '../finishAssignments.js';
import { fromDesign } from '../designUnits.js';
import { planPanels } from '../slabPanels.js';
import { sectionDisplay } from '../editor/SceneAdapter.js';
import type { ConfinementElementRecord, ProjectSettings } from '../ProjectDocument.js';
import { barTypesOf, beamBars, beamHoops, beamPieces, columnRebars, confinementBim, designKey, type ColumnBarSpan, type DesignedColumnParts } from './confinementBim.js';

import type { BimBarType, BimBeam, BimColumn, BimFloor, BimLevel, BimModel, BimRebar, BimWall, BimWallOpening, Point2 } from '../../../shared/bim.js';
/** The level every first storey stands on. */
export const BASE_LEVEL = 'Base';
/** The level the footings have their top at, and the columns of the first storey and the sobrecimientos stand on. */
export const FOUNDATION_LEVEL = 'Cimentación';
const ALIGNED = 1e-6;
/** The joint that isolates a window sill from the walls and columns beside it (E.070 15.7, 16.e): 2.5 cm at each end. */
const SILL_JOINT = 0.025;
const ends = (center: Point2, axis: Point2, length: number) => ({
  start: { x: center.x - axis.x * length / 2, y: center.y - axis.y * length / 2 },
  end: { x: center.x + axis.x * length / 2, y: center.y + axis.y * length / 2 },
});

/**
 * The building as a BIM model: what the plan draws, and where step 8 designed it, its columns, soleras and lintels at
 * their designed sections and places, with their bars and hoops. An L or a T goes as one column per part, overlapping.
 */
export function bimModel(settings: ProjectSettings, records: readonly ConfinementElementRecord[] = []): BimModel {
  const designs = confinementBim(settings, records), rebars: BimRebar[] = [], details = new Set<import('../designUnits.js').ModelConfinementDetail>();
  // The foundation designed under the first storey: its footings on a level of their own, at their top, as a project has it.
  const foundation = foundationLayout(settings, records), footingLevel = foundation ? FOUNDATION_LEVEL : undefined;
  const storeys = physicalLevels(settings), floor = settings.building.typicalFloor;
  const objects = planObjects(settings).filter((object) => !object.excluded && object.closed), placas = placaHandles(settings);
  const levels: BimLevel[] = [...(foundation ? [{ id: FOUNDATION_LEVEL, name: FOUNDATION_LEVEL, elevation: foundation.top }] : []),
    { id: BASE_LEVEL, name: BASE_LEVEL, elevation: storeys[0]?.bottom ?? 0 }, ...storeys.map(({ level, top }) => ({ id: level.id, name: level.id, elevation: top }))];
  const grids = (settings.grids ?? []).filter((grid) => !grid.hidden).map((grid) => ({ name: grid.label, start: { x: grid.start.x, y: grid.start.y }, end: { x: grid.end.x, y: grid.end.y } }));
  const walls: BimWall[] = [], columns: BimColumn[] = [], beams: BimBeam[] = [], floors: BimFloor[] = [];
  // Each footing with the cover its bars were designed with, where they were.
  const footingCover = (ring: number) => { const footing = foundation?.walls.find((wall) => wall.ring === ring)?.record.foundation?.footing; return footing?.kind === 'reinforced' && footing.bar ? { cover: fromDesign(footing.cover, 'length') } : {}; };
  const footings: BimFloor[] = (foundation?.footings ?? []).map((footing, n) => ({ id: `cimiento#${n}`, name: `Cimiento ${n + 1}`, level: FOUNDATION_LEVEL, outline: footing.outline, holes: footing.holes, thickness: foundation!.top - foundation!.bottom, ...footingCover(n) }));
  // The foundation beams in the footings, with their bars and stirrups.
  const tied = foundation ? foundationBeamsBim(foundation, FOUNDATION_LEVEL, foundationBeamOf(soilOf(settings)).cover) : { beams: [], rebars: [], barTypes: [] };
  // The pieces of each sobrecimiento between the columns, to host its bars.
  const plinthPieces = new Map<string, { id: string; from: number; to: number }[]>();
  const skipped = new Map<string, string>();
  const skip = (object: Pick<PlanObject, 'name'>, reason: string) => { if (!skipped.has(object.name)) skipped.set(object.name, reason); };
  // Each face of a wall with the finishes its coatings give it, as it is on the left or the right of the wall's run.
  const sided = (wall: BimWall, object: PlanObject): BimWall => {
    const faces = wallFaceFinishes(settings, object), a = faceANormal(object), run = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y);
    if (!a || !(run > 0)) return wall;
    const leftIsA = (-(wall.end.y - wall.start.y) * a.x + (wall.end.x - wall.start.x) * a.y) > 0, [left, right] = leftIsA ? [faces.positive, faces.negative] : [faces.negative, faces.positive];
    if (left || right) wall.finishes = { ...(left ? { left } : {}), ...(right ? { right } : {}) };
    return wall;
  };

  /** Where a design's lower confined zone ends: its first run of close hoops, from the floor. */
  const zoneOf = (detail: import('../designUnits.js').ModelConfinementDetail) => detail.stirrup.zones.length >= 3 ? detail.stirrup.zones[0]!.to : 0;
  /**
   * The span of a column's verticals in its storey (E.070 11.5, 11.9): in the first, from the footing as deep as its
   * anchorage goes, hooked when it asks for it; above, from where the lap with the bars below starts, past the confined
   * zone at the floor. Up, into the storey above as far as its lap reaches past its own confined zone, or, in the last,
   * into the solera to its cover, hooked when the room there does not hold ld. A design kept without its anchorage, as
   * it was: the height of its storey.
   */
  const columnSpan = (design: DesignedColumnParts, name: string, index: number, from: number, bottom: number, top: number): ColumnBarSpan => {
    const detail = design.detail, anchorage = detail.anchorage;
    if (!anchorage?.length) return { bottom, start: from, end: top, hookStart: false, hookEnd: false };
    const first = index === 0, above = storeys[index + 1], next = above && designs.columns.get(designKey(above.level.id, name))?.detail;
    const deepest = Math.max(...anchorage.map((bar) => bar.start.available));
    return {
      bottom,
      start: first ? from - deepest : bottom + zoneOf(detail),
      end: above && next ? above.bottom + zoneOf(next) + (next.lap ?? 0) : top - (detail.cover ?? 0),
      hookStart: first && anchorage.some((bar) => bar.start.kind === 'hook'),
      hookEnd: !above && anchorage.some((bar) => bar.end.kind === 'hook'),
    };
  };

  storeys.forEach(({ level, bottom, top, bondBeamDepth }, index) => {
    const base = index === 0 ? BASE_LEVEL : storeys[index - 1]!.level.id;
    const here = objects.filter((object) => isOnLevel(settings, object.handle, level.id));
    // The columns of the storey the foundation is under stand on its footing.
    const footed = !!foundation && foundation.walls[0]!.levelId === level.id, columnBase = footed ? footingLevel! : base, from = footed ? foundation!.top : bottom;
    // Soleras and lintels go once the columns of the level are known: Revit cuts them back to their faces.
    const spanned: { beam: BimBeam; detail?: import('../designUnits.js').ModelConfinementDetail }[] = [];
    // So do the walls, with the openings drawn in them, each where it is along the wall.
    const standing: { wall: BimWall; openings: { from: number; to: number; bottom: number; top: number }[] }[] = [];
    for (const object of here) {
      const id = `${level.id}/${object.handle}`, measure = measured(object);
      if (object.category === 'wall') {
        if (!measure) { skip(object, 'El muro no es un rectángulo.'); continue; }
        // A placa runs through the band where a masonry wall has its bond beam.
        const height = level.wallHeight + (placas.has(object.handle) ? bondBeamDepth : 0);
        const wall: BimWall = { id, name: object.name, base, ...ends(measure.center, measure.axis, measure.length), thickness: measure.thickness, height, material: placas.has(object.handle) ? 'concrete' : 'masonry' };
        sided(wall, object);
        const along = (p: Point2) => (p.x - wall.start.x) * measure.axis.x + (p.y - wall.start.y) * measure.axis.y;
        const openings = openingsOf(settings).flatMap((opening) => {
          if (opening.kind !== 'wall' || opening.host !== object.handle || openingProblem(settings, opening)) return [];
          const shape = openingShape(settings, opening), middle = shape ? along(shape.center) : undefined;
          return middle === undefined ? [] : [{ from: middle - opening.width / 2, to: middle + opening.width / 2, bottom: opening.sill, top: Math.min(height, opening.sill + opening.height) }];
        });
        standing.push({ wall, openings });
      } else if (object.category === 'column' || object.category === 'frame-column') {
        if (!measure) { skip(object, 'La columna no es un rectángulo.'); continue; }
        const alongX = Math.abs(Math.abs(measure.axis.x) - 1) < ALIGNED, alongY = Math.abs(Math.abs(measure.axis.y) - 1) < ALIGNED;
        if (!alongX && !alongY) { skip(object, 'Columna girada respecto de los ejes x e y: aún no se exporta.'); continue; }
        const role = object.category === 'column' ? 'confinement' : 'frame', design = role === 'confinement' ? designs.columns.get(designKey(level.id, object.name)) : undefined;
        if (design) {
          const parts = design.parts.map((part, n): BimColumn => ({ id: n ? `${id}#${n}` : id, name: object.name, base: columnBase, top: level.id, at: part.at, size: part.size, role, ...coverOf(design.detail) }));
          columns.push(...parts); rebars.push(...columnRebars(parts, design, columnSpan(design, object.name, index, from, bottom, top))); details.add(design.detail);
          continue;
        }
        columns.push({ id, name: object.name, base: role === 'confinement' ? columnBase : base, top: level.id, at: measure.center, size: alongX ? { x: measure.length, y: measure.thickness } : { x: measure.thickness, y: measure.length }, role });
      } else if (object.category === 'lintel') {
        if (!measure) { skip(object, 'El dintel no es un rectángulo.'); continue; }
        const depth = lintelDepthOf(object.handle, floor.lintelDepths);
        if (depth === undefined) { skip(object, 'Falta su peralte.'); continue; }
        const design = designs.lintels.get(designKey(level.id, object.name));
        const lintel: BimBeam = { id, name: object.name, level: level.id, ...ends(measure.center, measure.axis, measure.length), top, width: design?.width ?? measure.thickness, depth: design?.depth ?? depth, role: 'dintel', ...coverOf(design?.detail) };
        spanned.push({ beam: lintel, ...(design ? { detail: design.detail } : {}) });
      } else if (object.category === 'sill') {
        if (!measure) { skip(object, 'El alféizar no es un rectángulo.'); continue; }
        const height = sillHeightOf(object.handle, floor);
        if (height === undefined) { skip(object, 'Falta su altura.'); continue; }
        // Built with the walls, it reaches them and works with them (E.070 24.4); isolated, a joint at each end keeps it apart (E.070 15.7).
        const integrated = settings.integratedSills?.includes(object.handle) ?? false, length = integrated ? measure.length : measure.length - 2 * SILL_JOINT;
        if (!(length > 0)) { skip(object, 'Es más corto que sus juntas.'); continue; }
        walls.push(sided({ id, name: object.name, base, ...ends(measure.center, measure.axis, length), thickness: measure.thickness, height, material: 'masonry', role: 'alfeizar',
          structural: integrated, comment: integrated ? 'Alféizar integrado' : 'Alféizar aislado' }, object));
      } else if (object.category === 'beam') {
        let shape: ReturnType<typeof frameMember>;
        try { shape = frameMember(object.category as FrameCategory, object.name, object.points, settings.frameSections?.[object.handle]); }
        catch (error) { skip(object, error instanceof Error ? error.message : String(error)); continue; }
        const size = sectionDisplay(shape.section);
        beams.push({ id, name: object.name, level: level.id, start: shape.start, end: shape.end!, top, width: size.width, depth: size.depth, role: 'viga' });
      } else if (object.category === 'brace') skip(object, 'Los arriostres aún no se exportan.');
    }
    for (const beam of bondBeams(settings).filter((item) => item.levelId === level.id)) {
      if (!beam.measure) continue;
      const design = designs.soleras.get(designKey(level.id, beam.wallName)), drawn = ends(beam.measure.center, beam.measure.axis, beam.measure.length);
      const solera: BimBeam = { id: `${beam.id}/solera`, name: beam.label, level: level.id, start: design?.start ?? drawn.start, end: design?.end ?? drawn.end, top: beam.top, width: design?.width ?? beam.measure.thickness, depth: design?.depth ?? beam.height, role: 'solera', ...coverOf(design?.detail) };
      spanned.push({ beam: solera, ...(design ? { detail: design.detail } : {}) });
    }
    // Each as built, between the columns: a piece per clear span, with the bars and hoops that fall in it.
    const upright = columns.filter((column) => column.top === level.id);
    // A wall between the faces of the columns, each piece with the openings in it: Revit joins no wall to a structural column.
    for (const { wall, openings } of standing) {
      const pieces = piecesBetween(wall, wall.thickness, upright);
      if (!pieces.length) { skip(wall, 'Queda dentro de las columnas: no tiene tramo libre.'); continue; }
      for (const { item, offset } of pieces) {
        const length = Math.hypot(item.end.x - item.start.x, item.end.y - item.start.y), axis = { x: (item.end.x - item.start.x) / length, y: (item.end.y - item.start.y) / length };
        const at = (s: number) => ({ x: item.start.x + axis.x * s, y: item.start.y + axis.y * s });
        const own = openings.flatMap((opening): BimWallOpening[] => {
          const from = Math.max(0, opening.from - offset), to = Math.min(length, opening.to - offset);
          return to - from >= SHORTEST && opening.top - opening.bottom >= SHORTEST ? [{ start: at(from), end: at(to), bottom: opening.bottom, top: opening.top }] : [];
        });
        walls.push({ ...item, ...(own.length ? { openings: own } : {}) });
      }
    }
    // The sobrecimiento of each wall on the footing, centred on its axis, between the columns, as high as designed.
    if (footed) for (const { wallId, plinth, record } of foundation!.walls) {
      const half = { x: plinth.axis.x * plinth.length / 2, y: plinth.axis.y * plinth.length / 2 };
      const wall: BimWall = { id: `${level.id}/sobrecimiento:${wallId}`, name: `Sobrecimiento ${wallId}`, base: footingLevel!, start: { x: plinth.center.x - half.x, y: plinth.center.y - half.y }, end: { x: plinth.center.x + half.x, y: plinth.center.y + half.y },
        thickness: plinth.width, height: foundation!.plinthTop - foundation!.top, material: 'concrete', role: 'sobrecimiento', ...plinthCover(record) };
      const pieces = piecesBetween(wall, wall.thickness, upright);
      for (const { item } of pieces) walls.push(item);
      plinthPieces.set(wallId, pieces.map(({ item, offset }) => pieceSpan(item, offset)));
    }
    for (const { beam, detail } of spanned) {
      const pieces = beamPieces(beam, upright);
      if (!pieces.length) { skip(beam, 'Queda dentro de las columnas: no tiene tramo libre.'); continue; }
      // The first and the last piece end where the element does: their bars anchor in what it rests on there.
      for (const piece of pieces) { beams.push(piece.beam); if (detail) rebars.push(...beamHoops(piece.beam, detail, piece.offset)); }
      // Its bars continuous through the columns between its pieces, each lapped piece hosted by the piece it lies in.
      if (detail) rebars.push(...beamBars(beam, detail, pieces[0]!.beam.id, pieces.map(({ beam: piece, offset }) => ({ from: offset, to: offset + Math.hypot(piece.end.x - piece.start.x, piece.end.y - piece.start.y), id: piece.id }))));
      if (detail) details.add(detail);
    }
    // Every panel, with its own thickness or, set by the floor's slab, the building's: as the slab design takes it.
    for (const panel of planPanels(settings)) {
      // An aligerado designed is its topping here: its ribs go in as beams under it, with their bars.
      const ribbed = records.find((record) => record.kind === 'slab' && record.status === 'VERIFIED' && record.id === `${level.id}/slab/${panel.id}` && record.slab?.kind === 'ribbed' && record.slab.topping)?.slab;
      const thickness = ribbed && ribbed.kind === 'ribbed' ? fromDesign(ribbed.topping!, 'length') : floor.slabAssignments?.find((assignment) => assignment.panelId === panel.id)?.regime.thickness ?? settings.building.slabThickness;
      if (!(thickness > 0) || !isOnLevel(settings, panel.id, level.id)) continue;
      floors.push({ id: `${level.id}/${panel.id}`, name: panel.label, level: level.id, outline: panel.points, holes: slabHoles(settings, panel.id), thickness });
    }
  });
  // The bars of the slabs designed, each panel's in its floor.
  const slabbed = slabBars(settings, records, floors, levels);
  // The bars of the reinforced footings and sobrecimientos.
  const footed = foundation ? footingRebars(foundation) : { rebars: [], barTypes: [] }, plinthed = foundation ? plinthRebars(foundation, plinthPieces) : { rebars: [], barTypes: [] };
  // Each bar size once, as the confinement's designs name it first.
  const named = new Map<string, (typeof tied.barTypes)[number]>();
  for (const type of [...barTypesOf([...details]), ...tied.barTypes, ...footed.barTypes, ...plinthed.barTypes, ...slabbed.barTypes]) if (!named.has(type.name)) named.set(type.name, type);
  const types = [...named.values()];
  // What each element is, for its schedule and its cost: kind, item, code, outcome, f'c and fy.
  // The slabs reinforced and their ribs, with the cover of the slabs' design.
  const slabCover = { cover: slabsOf(settings).cover }, reinforced = new Set(slabbed.rebars.filter((rebar) => rebar.host.kind === 'floor').map((rebar) => rebar.host.id));
  const slabs = floors.map((item) => reinforced.has(item.id) ? { ...item, ...slabCover } : item), ribs = slabbed.beams.map((rib) => ({ ...rib, ...slabCover }));
  // The ground the foundation is dug into: Df above its base; the blinding and the swell of the soil, where given.
  const soil = soilOf(settings), site = foundation ? { site: { ground: foundation.bottom + soil.depth, ...(soil.blindingThickness ? { blinding: soil.blindingThickness } : {}), ...(soil.swellFactor ? { swell: soil.swellFactor } : {}) } } : {};
  // The finishes of the columns, beams and rooms, as their kinds have them, and what is done over the walls' coatings.
  const finishing = <T extends object>(items: readonly T[], done: DefinedFinishes) => done ? items.map((item) => ({ ...item, finishes: done })) : [...items];
  const overWalls = kindFinishes(settings, 'overWalls'), rooms = kindFinishes(settings, 'rooms');
  const finished = overWalls || rooms ? { finishes: { ...(overWalls ? { overWalls } : {}), ...(rooms ? { rooms } : {}) } } : {};
  return withBimData({ levels, ...site, ...finished, grids, walls, columns: finishing(columns, kindFinishes(settings, 'columns')), beams: [...finishing(beams, kindFinishes(settings, 'beams')), ...tied.beams, ...ribs], floors: slabs, footings, barTypes: types,
    rebars: [...rebars, ...tied.rebars, ...footed.rebars, ...plinthed.rebars, ...slabbed.rebars], skipped: [...skipped].map(([name, reason]) => ({ name, reason })) }, settings, records);
}

/** The cover a confinement design gives its element, where it gives one. */
const coverOf = (detail: { cover?: number } | undefined) => detail?.cover === undefined ? {} : { cover: detail.cover };
/** The cover of a sobrecimiento's bars, where it is reinforced. */
const plinthCover = (record: ConfinementElementRecord) => { const plinth = record.foundation?.plinth; return plinth?.kind === 'reinforced' ? { cover: fromDesign(plinth.cover, 'length') } : {}; };

/** The panels the slab design verified, with their floors, their levels' tops and the names the slabs' catalog gives their bars. */
function slabBars(settings: ProjectSettings, records: readonly ConfinementElementRecord[], floors: readonly BimFloor[], levels: readonly BimLevel[]): { rebars: BimRebar[]; barTypes: BimBarType[]; beams: BimBeam[] } {
  const designed = records.filter((record): record is SlabPanelBim['record'] => record.kind === 'slab' && record.status === 'VERIFIED' && !!record.slab);
  if (!designed.length) return { rebars: [], barTypes: [], beams: [] };
  const continuity = new Map(slabContinuity(planPanels(settings)).map((item) => [item.box.id, item]));
  const panels = designed.flatMap((record): SlabPanelBim[] => {
    const panelId = record.id.slice(record.id.indexOf('/slab/') + 6), item = continuity.get(panelId);
    const floor = floors.find((candidate) => candidate.id === `${record.levelId}/${panelId}`), top = levels.find((level) => level.id === record.levelId)?.elevation;
    return item && floor && top !== undefined ? [{ continuity: item, floor, top, record }] : [];
  });
  // The panels of each level go on into one another only there.
  const cover = slabsOf(settings).cover, names = new Map<number, string>();
  let materials: ReturnType<typeof slabMaterials> | undefined;
  try { materials = slabMaterials(settings); for (const bar of materials.catalog.bars) names.set(bar.diameter, bar.name); } catch { /* named by their diameter */ }
  // Without the slabs' materials no lap can be known: their bars are then drawn whole.
  const lap = (diameter: number, spacing: number, below: number) => materials ? slabLap({ diameter, yieldStrength: materials.steelYield }, materials.concreteStrength, cover, spacing, below) : Number.POSITIVE_INFINITY;
  const byLevel = new Map<string, SlabPanelBim[]>();
  for (const panel of panels) byLevel.set(panel.record.levelId, [...(byLevel.get(panel.record.levelId) ?? []), panel]);
  const each = [...byLevel.values()].map((items) => slabRebars(items, names, cover, lap));
  return { rebars: each.flatMap((item) => item.rebars), barTypes: each.flatMap((item) => item.barTypes), beams: each.flatMap((item) => item.beams) };
}
