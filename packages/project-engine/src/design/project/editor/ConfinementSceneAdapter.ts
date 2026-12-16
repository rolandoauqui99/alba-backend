import type { SolidEntity } from './sceneTypes.js';
import { physicalLevels } from '../buildingLevels.js';
import { fromDesign } from '../designUnits.js';
import { confinementPlanOf, storeyLayout, withoutColumns } from '../confinementLayout.js';
import { planObjects } from '../geometry.js';
import { isOnLevel } from '../objectLevels.js';
import { wallPieces } from '../openings.js';
import { foundationLayout, type FoundationLayout } from '../foundations/foundationLayout.js';
import type { ConfinementElementRecord, ProjectSettings } from '../ProjectDocument.js';
import { solidId } from './solidIds.js';

/** The layer of what step 8 builds: its own, so that hiding a layer of the model to edit it hides nothing here. */
export const CONFINEMENT_SCENE_LAYER = 'confinamiento';

/** The colour of each result, as the host paints it: it holds, it has no solution, it lacks what it needs. */
export type ConfinementPalette = Readonly<Record<ConfinementElementRecord['status'], string>>;

/**
 * The model as step 8 designed it, storey by storey, each place in one element only: each confinement column at its
 * designed section, an L or a T as one solid, from the floor to the top of the storey; each solera at its designed
 * depth under the floor above, between the columns; each wall's masonry between the columns, up to its solera. Each
 * takes the id of the solid it stands for, so that it replaces it and is selected as it is.
 */
export function confinementSolids(settings: ProjectSettings, records: readonly ConfinementElementRecord[], palette: ConfinementPalette): SolidEntity[] {
  const plan = confinementPlanOf(settings);
  const objects = planObjects(settings).filter((object) => !object.excluded), byName = (name: string) => objects.find((object) => object.name === name);
  // The columns of the storey the foundation is under stand on its footing.
  const foundation = foundationLayout(settings, records);
  return [...(foundation ? foundationSolids(settings, records, palette, foundation) : []), ...physicalLevels(settings).flatMap(({ level, bottom, top }) => {
    const footing = foundation?.walls[0]?.levelId === level.id ? foundation.top : bottom;
    if (!records.some((record) => record.levelId === level.id)) return [];
    const layout = storeyLayout(plan, records, level.id);
    const columns = layout.columns.flatMap((column) => {
      const object = byName(column.name);
      if (!object) return [];
      return column.outline.map((ring, n): SolidEntity => ({ id: solidId(level.id, object.handle, n || undefined), layer: CONFINEMENT_SCENE_LAYER, category: 'column', levelId: level.id,
        points: [...ring], closed: true, elevation: footing, height: top - footing, color: palette[column.record.status] }));
    });
    const depthOf = new Map(layout.soleras.map((solera) => [solera.wallId, fromDesign(solera.record.detail?.section.depth ?? 0, 'length')] as const));
    const soleras = layout.soleras.flatMap((solera): SolidEntity[] => {
      const wall = byName(solera.wallId), depth = depthOf.get(solera.wallId) ?? 0;
      return wall && depth > 0 ? solera.pieces.map((piece, n): SolidEntity => ({ id: solidId(level.id, `solera:${wall.handle}`, n || undefined), layer: CONFINEMENT_SCENE_LAYER, category: 'beam', levelId: level.id,
        points: [...piece], closed: true, elevation: top - depth, height: depth, color: palette[solera.record.status] })) : [];
    });
    // The masonry: each piece the wall's openings leave, less the columns, up to the underside of its solera.
    const walls = objects.filter((object) => object.category === 'wall' && object.closed && isOnLevel(settings, object.handle, level.id)).flatMap((wall) => {
      const depth = depthOf.get(wall.name) ?? 0, reach = depth > 0 ? top - depth - bottom : level.wallHeight;
      const pieces = wallPieces(settings, wall.handle, level.wallHeight) ?? [{ points: wall.points, bottom: 0, height: level.wallHeight }];
      let n = 0;
      return pieces.flatMap((piece) => {
        const height = Math.min(piece.height, reach - piece.bottom);
        if (!(height > 0)) return [];
        return withoutColumns(piece.points, layout.columns).map((ring): SolidEntity => ({ id: solidId(level.id, wall.handle, n++), layer: CONFINEMENT_SCENE_LAYER, category: 'wall', levelId: level.id,
          points: ring, closed: true, elevation: bottom + piece.bottom, height, color: wall.color, ...(wall.opacity === undefined ? {} : { opacity: wall.opacity }) }));
      });
    });
    return [...columns, ...soleras, ...walls];
  })];
}

/**
 * The foundation designed under the first storey: the footings as one, under the columns too, and on them each
 * wall's sobrecimiento, centred on its axis, between the columns of the storey; the foundation beams in the footings
 * they tie, from their base, drawn as beams.
 */
function foundationSolids(settings: ProjectSettings, records: readonly ConfinementElementRecord[], palette: ConfinementPalette, layout: FoundationLayout): SolidEntity[] {
  const levelId = layout.walls[0]!.levelId, color = palette.VERIFIED;
  const columns = storeyLayout(confinementPlanOf(settings), records, levelId).columns;
  const footings = layout.footings.map((footing, n): SolidEntity => ({ id: solidId(levelId, 'cimiento', n), layer: CONFINEMENT_SCENE_LAYER, category: 'foundation', levelId,
    points: [...footing.outline], holes: footing.holes, closed: true, elevation: layout.bottom, height: layout.top - layout.bottom, color }));
  const plinths = layout.walls.flatMap(({ wallId, plinth }) => {
    const across = { x: -plinth.axis.y, y: plinth.axis.x }, s = plinth.length / 2, t = plinth.width / 2;
    const corner = (a: number, b: number) => ({ x: plinth.center.x + plinth.axis.x * a + across.x * b, y: plinth.center.y + plinth.axis.y * a + across.y * b });
    return withoutColumns([corner(-s, -t), corner(s, -t), corner(s, t), corner(-s, t)], columns).map((ring, n): SolidEntity => ({ id: solidId(levelId, `sobrecimiento:${wallId}`, n), layer: CONFINEMENT_SCENE_LAYER, category: 'foundation', levelId,
      points: ring, closed: true, elevation: layout.top, height: layout.plinthTop - layout.top, color }));
  });
  const beams = layout.beams.map(({ id, start, end, width, depth }): SolidEntity => {
    const length = Math.hypot(end.x - start.x, end.y - start.y) || 1, axis = { x: (end.x - start.x) / length, y: (end.y - start.y) / length }, t = width / 2;
    const corner = (p: { x: number; y: number }, side: number) => ({ x: p.x - axis.y * t * side, y: p.y + axis.x * t * side });
    return { id: `${levelId}/viga-cimentacion:${id}`, layer: CONFINEMENT_SCENE_LAYER, category: 'beam', levelId,
      points: [corner(start, 1), corner(end, 1), corner(end, -1), corner(start, -1)], closed: true, elevation: layout.bottom, height: depth, color };
  });
  return [...footings, ...plinths, ...beams];
}
