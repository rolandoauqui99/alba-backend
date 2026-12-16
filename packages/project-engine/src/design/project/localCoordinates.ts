import { units } from '@app-alba/engineering-units';
import {movedArchitecture} from './house/houseArchitecture.js';
import type {ProjectGeometry} from '../../shared/contracts.js';
import type { EditorTransaction } from './editor/ProjectEditor.js';
import type { ProjectSettings } from './ProjectDocument.js';
import { roleLayers } from './planCatalog.js';
import type { DimensionRef } from './references/planDimensions.js';
import { translatedPanelIds, withPanelIds } from './slabPanels.js';

type Point = Readonly<{ x: number; y: number }>;

/** Capture a fixed reference from the selected plan roles, not from annotations or result graphics. */
function planOrigin(settings: ProjectSettings, geometry: ProjectGeometry): Point {
  const names = new Set(roleLayers(settings.building).flatMap(role => [...role.layers]));
  let x = Infinity, y = Infinity;
  const include = (point: Point) => {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) throw new Error('La geometría contiene coordenadas no finitas.');
    x = Math.min(x, point.x); y = Math.min(y, point.y);
  };
  for (const [name, items] of Object.entries(geometry.layers)) {
    if (names.has(name)) for (const item of items) for (const point of item.points) include(point);
  }
  const perMeter = units.convert(1, 'm', settings.building.drawingLengthUnit ?? 'm');
  for (const object of settings.planEdits.created) for (const point of object.points) include({x: point.x * perMeter, y: point.y * perMeter});
  return Number.isFinite(x) ? {x, y} : {x: 0, y: 0};
}

/** Import boundary: translate once, preserving handles, tags, Z, dimensions and the project's fixed reference. */
export function localImport(settings: ProjectSettings, geometry: ProjectGeometry): ProjectGeometry {
  if (geometry.localOrigin) {
    if (!Number.isFinite(geometry.localOrigin.x) || !Number.isFinite(geometry.localOrigin.y)) throw new Error('El origen del proyecto no es válido.');
    return geometry;
  }
  const origin = settings.geometry?.localOrigin ?? planOrigin(settings, geometry);
  if (!Number.isFinite(origin.x) || !Number.isFinite(origin.y)) throw new Error('El origen del proyecto no es válido.');
  return {...geometry, localOrigin: {...origin}, layers: Object.fromEntries(Object.entries(geometry.layers).map(([name, items]) => [name,
    items.map(item => ({...item, points: item.points.map(point => {
      if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) throw new Error('La geometría contiene coordenadas no finitas.');
      return {...point, x: point.x - origin.x, y: point.y - origin.y};
    })}))
  ]))};
}

/** Existing documents migrate as one transaction; relative edits retain their meaning. */
export function localizeProjectSettings(settings: ProjectSettings): ProjectSettings {
  if (!settings.geometry) return settings;
  if (settings.geometry.localOrigin) {localImport(settings, settings.geometry); return settings;}
  const geometry = localImport(settings, settings.geometry);
  const origin = geometry.localOrigin!;
  const factor = units.convert(1, settings.building.drawingLengthUnit ?? 'm', 'm');
  const dx = origin.x * factor, dy = origin.y * factor;
  const next: ProjectSettings = {...settings, geometry, planEdits: {...settings.planEdits,
    created: settings.planEdits.created.map(object => ({...object, points: object.points.map(point => ({x: point.x - dx, y: point.y - dy}))}))
  }};
  const keyed = settings.building.typicalFloor.slabAssignments?.length || settings.deletedSlabPanels?.length;
  return keyed ? withPanelIds(next, translatedPanelIds(settings, next, {x: dx, y: dy})) : next;
}

/**
 * The point picked on the plan, in metres, becomes the project's (0, 0): everything drawn and every reference moves by
 * its opposite, and the drawing's fixed reference by as much, so that the plan still lands where it was when exported.
 * Only a translation: the axes keep their direction.
 */
export function prepareOriginMove(base: ProjectSettings, point: Point): EditorTransaction {
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) throw new Error('El punto elegido no es válido.');
  if (Math.hypot(point.x, point.y) < 1e-9) throw new Error('Ese punto ya es el origen.');
  const shift = <T extends Point>(at: T): T => ({...at, x: at.x - point.x, y: at.y - point.y});
  const ref = (at: DimensionRef): DimensionRef => at.kind === 'point' ? shift(at) : at;
  const perMeter = units.convert(1, 'm', base.building.drawingLengthUnit ?? 'm'), drawn = {x: point.x * perMeter, y: point.y * perMeter};
  const geometry = base.geometry && {...base.geometry,
    localOrigin: {x: (base.geometry.localOrigin?.x ?? 0) + drawn.x, y: (base.geometry.localOrigin?.y ?? 0) + drawn.y},
    layers: Object.fromEntries(Object.entries(base.geometry.layers).map(([name, items]) => [name,
      items.map(item => ({...item, points: item.points.map(at => ({...at, x: at.x - drawn.x, y: at.y - drawn.y}))}))]))};
  const moved: ProjectSettings = {...base, ...(geometry ? {geometry} : {}),
    planEdits: {edits: base.planEdits.edits.map(edit => edit.points ? {...edit, points: edit.points.map(shift)} : edit), created: base.planEdits.created.map(object => ({...object, points: object.points.map(shift)}))},
    ...(base.grids ? {grids: base.grids.map(grid => ({...grid, start: shift(grid.start), end: shift(grid.end)}))} : {}),
    ...(base.views ? {views: base.views.map(view => view.cut ? {...view, cut: {...view.cut, a: shift(view.cut.a), b: shift(view.cut.b)}} : view)} : {}),
    ...(base.dimensions ? {dimensions: base.dimensions.map(dimension => ({...dimension, a: ref(dimension.a), b: ref(dimension.b), ...(dimension.vertex ? {vertex: ref(dimension.vertex)} : {})}))} : {}),
    ...(base.architecture ? {architecture: movedArchitecture(base.architecture, -point.x, -point.y)} : {}),
    ...(base.objectRelations ? {objectRelations: base.objectRelations.map(relation => ({...relation, anchor: shift(relation.anchor)}))} : {}),
  };
  const renamed = translatedPanelIds(base, moved, point);
  const openings = base.openings && base.openings.map(opening => opening.kind === 'slab' ? {...opening, host: renamed.get(opening.host) ?? opening.host, center: shift(opening.center)} : opening);
  return {base, next: withPanelIds({...moved, ...(openings ? {openings} : {})}, renamed), sections: ['geometry', 'references']};
}
