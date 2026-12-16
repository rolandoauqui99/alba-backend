import {roleGeometry,roleCreated} from './structuralRoles.js';
import {entityLayer,drawingLayers,DEFAULT_LAYER_COLOR} from './drawingLayers.js';
import { units } from '@app-alba/engineering-units';
import { applyPlanEdits, ignoredDimensions, lostContacts, measureRectangle, objectEntries, editLookup, orphanEdits as orphansIn, sameObject, withCreatedObjects, type ObjectEdit, type PlanEdits, type RectangleMeasure } from '@app-alba/analysis-core/geometry/ProjectGeometry';
import { behaviorOf, directionOfRole, projectLayers, roleLayers } from './planDefinitions.js';
import type { PlanPoint, ProjectBuilding, ProjectGeometry } from '../../shared/contracts.js';
import type { ProjectSettings } from './ProjectDocument.js';

const unitsPerMeter = (building: ProjectBuilding) => units.convert(1, 'm', building.drawingLengthUnit ?? 'm');

/** What stops the calculations from reading the project geometry. */
export function missingGeometry(settings: ProjectSettings): string[] {
  if (!settings.geometry) return ['Geometría: importar desde AutoCAD o dibujar en la planta'];
  const { layers } = withCreatedObjects(roleGeometry(settings)!, roleCreated(settings), roleLayers(settings.building), unitsPerMeter(settings.building));
  return projectLayers(settings.building).filter((name) => !(name in layers)).map((name) => `Capa ${name}: importar de nuevo`);
}

/** The geometry every stage calculates with: the import plus what was done in the application. */
export function effectiveGeometry(settings: ProjectSettings): ProjectGeometry {
  if (!settings.geometry) throw new Error('Importa la geometría desde AutoCAD o dibújala en la planta.');
  return applyPlanEdits(roleGeometry(settings)!, {...settings.planEdits,created:roleCreated(settings)}, roleLayers(settings.building), unitsPerMeter(settings.building));
}

export const sameTag = (a: string, b: string) => a.trim().toUpperCase() === b.trim().toUpperCase();

/** One object of the plan as it currently stands, whatever its type and origin. */
export interface PlanObject {
  /** Stable while the project is open; the name can change. */
  handle: string;
  layer: string;
  color:string;
  lineType?:'continuous'|'dashed'|'center';lineWeight?:number;opacity?:number;
  closed: boolean;
  /** Measured by the geometry source, updated by the edit adapter; metres and square metres. */
  area: number;
  perimeter: number;
  role: string;
  category: string;
  /** What the object is called now. */
  name: string;
  direction?: 'x' | 'y';
  /** Axis it was first measured along; undefined when it is not rectangular. */
  axis?: { x: number; y: number };
  /** Current contour, in metres; an excluded object shows where it would be. */
  points: readonly PlanPoint[];
  excluded: boolean;
  /** Drawn in the application, not imported. */
  created: boolean;
  edit: ObjectEdit;
  edited: boolean;
}

/** Immutable settings share one projection; a committed change gets its own snapshot. */
const planObjectSnapshots=new WeakMap<ProjectSettings,PlanObject[]>();
export function planObjects(settings:ProjectSettings):PlanObject[]{
 const cached=planObjectSnapshots.get(settings);if(cached)return cached;
 const objects=buildPlanObjects(settings);planObjectSnapshots.set(settings,objects);return objects;
}
function buildPlanObjects(settings: ProjectSettings): PlanObject[] {
  const {planEdits,building}=settings;
  const geometry=roleGeometry(settings);
  if (!geometry) return [];
  const layers = roleLayers(building);
  const perMeter = unitsPerMeter(building);
  const shown = applyPlanEdits(geometry, { ...planEdits, created:roleCreated(settings), edits: planEdits.edits.map(({ excluded: _excluded, ...edit }) => edit) }, layers, perMeter);
  const current = new Map(Object.values(shown.layers).flat().map((item) => [item.handle, item]));
  const base=withCreatedObjects(geometry, roleCreated(settings), layers, perMeter);
  const entries=objectEntries(base,layers);
  const known=new Set(entries.map(({item})=>item.handle));
  for(const items of Object.values(base.layers))for(const item of items){
    if(known.has(item.handle))continue;
    known.add(item.handle);
    entries.push({item,role:'reference',category:'reference',key:item.handle});
  }
  const layerOf=new Map(Object.entries(settings.geometry!.layers).flatMap(([name,items])=>items.map(item=>[item.handle,name] as const)));
  const visualLayers=new Map(drawingLayers(settings).layers.map(l=>[l.name,l]));
  const findEdit = editLookup(planEdits.edits);
  const createdOf = new Map<string, (typeof settings.planEdits.created)[number]>();
  for (const o of settings.planEdits.created) if (!createdOf.has(o.handle)) createdOf.set(o.handle, o);
  const createdHandles = new Set(planEdits.created.map((object) => object.handle));
  return entries.map(({ item, role, category, key }) => {
    const edit = findEdit({ category, key });
    const axis = measureRectangle(item)?.axis;
    const direction = directionOfRole(role);
    const layerName=entityLayer(settings,item.handle,layerOf.get(item.handle)??createdOf.get(item.handle)?.layer??createdOf.get(item.handle)?.role??'0');
    const visual=visualLayers.get(layerName);
    return {
      handle: item.handle,
      layer:layerName,
      color:visual?.color??DEFAULT_LAYER_COLOR,
      ...(visual?.lineType?{lineType:visual.lineType}:{}),
      ...(visual?.lineWeight!==undefined?{lineWeight:visual.lineWeight}:{}),
      ...(visual?.opacity!==undefined?{opacity:visual.opacity}:{}),
      closed: item.closed,
      area: current.get(item.handle)!.area / (perMeter * perMeter),
      perimeter: current.get(item.handle)!.length / perMeter,
      role,
      category,
      name: shown.tags[item.handle]?.trim() || item.handle,
      ...(direction ? { direction } : {}),
      ...(axis ? { axis } : {}),
      points: current.get(item.handle)!.points.map(({ x, y }) => ({ x: x / perMeter, y: y / perMeter })),
      excluded: !!edit?.excluded,
      created: createdHandles.has(item.handle),
      edit: edit ?? { category, key },
      edited: !!edit,
    };
  });
}

/** Current dimensions and axes of an object, in metres; undefined when it is not rectangular. */
export function measured(object: Pick<PlanObject, 'points' | 'axis'>): RectangleMeasure | undefined {
  return measureRectangle({ points: object.points.map((point) => ({ ...point, z: 0 })) }, object.axis);
}

export interface ObjectState extends PlanObject {
  /** Current middle of the object, in metres. */
  center: { x: number; y: number };
  measure?: RectangleMeasure;
}

/** An object as it currently stands, for the editors. */
export function objectState(settings: ProjectSettings, handle: string): ObjectState | undefined {
  const object = planObjects(settings).find((candidate) => candidate.handle === handle);
  if (!object) return undefined;
  return objectStateFrom(object);
}

/** Reuses an already resolved object without rebuilding the entire plan. */
export function objectStateFrom(object:PlanObject):ObjectState {
  const measure = measured(object);
  const xs = object.points.map((point) => point.x);
  const ys = object.points.map((point) => point.y);
  return {
    ...object,
    center: measure?.center ?? { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 },
    ...(measure ? { measure } : {}),
  };
}

/** The object of a type that results and tables refer to by name. */
export function objectNamed(settings: ProjectSettings, category: string, name: string): PlanObject | undefined {
  return planObjects(settings).find((object) => object.category === category && sameTag(object.name, name));
}

/** Why an object cannot take a name; undefined when it can. */
export function objectNameError(settings: ProjectSettings, object: Pick<PlanObject, 'handle' | 'category'>, name: string): string | undefined {
  if (!name.trim()) return 'Escribe un nombre';
  if (behaviorOf(object.category)?.uniqueName === false) return undefined;
  const taken = planObjects(settings).some((other) => other.category === object.category && other.handle !== object.handle && sameTag(other.name, name));
  return taken ? `El nombre ${name.trim()} ya existe` : undefined;
}

/** Validation identity excludes selection, presentation, loads and unrelated settings. */
const checkKeys=new WeakMap<PlanEdits,{geometry:ProjectSettings['geometry'];sources:ProjectSettings['building']['typicalFloor']['sources'];roles:ProjectSettings['structuralRoles'];unit:string;tolerance:number;key:object}>();
export function geometryValidationKey(settings:ProjectSettings):object {
 const geometry=settings.geometry,sources=settings.building.typicalFloor.sources,roles=settings.structuralRoles,unit=settings.building.drawingLengthUnit??'m',tolerance=settings.building.typicalFloor.contactTolerance??1e-3;
 const previous=checkKeys.get(settings.planEdits);
 if(previous&&previous.geometry===geometry&&previous.sources===sources&&previous.roles===roles&&previous.unit===unit&&previous.tolerance===tolerance)return previous.key;
 const key={};checkKeys.set(settings.planEdits,{geometry,sources,roles,unit,tolerance,key});return key;
}
const contactChecks=new WeakMap<object,readonly [string,string][]>();
/** Pairs of elements that an edit left apart, with no other element of the structure between them; their load path and fused sections would change. */
export function brokenContacts(settings: ProjectSettings): readonly [string, string][] {
  if (!settings.geometry || !settings.planEdits.edits.length) return [];
  const key=geometryValidationKey(settings),cached=contactChecks.get(key);if(cached)return cached;
  const tolerance = (settings.building.typicalFloor.contactTolerance ?? 1e-3) * unitsPerMeter(settings.building);
  const imported = withCreatedObjects(settings.geometry, settings.planEdits.created, roleLayers(settings.building), unitsPerMeter(settings.building));
  const carriers=roleLayers(settings.building).filter(({category})=>category!=='slab').flatMap(({layers})=>layers);
  const result=lostContacts(imported, effectiveGeometry(settings), tolerance, carriers);contactChecks.set(key,result);return result;
}

/** Names of the objects whose dimensions no longer apply. */
export function unappliedDimensions(settings: ProjectSettings): string[] {
  if (!settings.geometry) return [];
  return ignoredDimensions(roleGeometry(settings)!, {...settings.planEdits,created:roleCreated(settings)}, roleLayers(settings.building), unitsPerMeter(settings.building)).map((edit) => edit.name ?? edit.key);
}

/** Writes one object's edit; an edit with nothing left is removed, restoring the original. */
export function withObjectEdit(planEdits: PlanEdits, edit: ObjectEdit): PlanEdits {
  const others = planEdits.edits.filter((candidate) => !sameObject(candidate, edit));
  const moved = Math.abs(edit.moveX ?? 0) > 1e-9 || Math.abs(edit.moveY ?? 0) > 1e-9;
  const empty = edit.points === undefined && edit.name === undefined && edit.thickness === undefined && edit.length === undefined && !moved && !edit.excluded;
  return { ...planEdits, edits: empty ? others : [...others, edit] };
}

export function withoutObjectEdit(planEdits: PlanEdits, edit: ObjectEdit): PlanEdits {
  return { ...planEdits, edits: planEdits.edits.filter((candidate) => !sameObject(candidate, edit)) };
}

/** Takes away an object drawn in the application; an imported one can only be excluded. */
export function withoutCreatedObject(planEdits: PlanEdits, object: Pick<PlanObject, 'handle' | 'edit'>): PlanEdits {
  return { ...withoutObjectEdit(planEdits, object.edit), created: planEdits.created.filter((candidate) => candidate.handle !== object.handle) };
}

/** Edits of objects that no longer exist in a new import. */
export function orphanEdits(settings: ProjectSettings, geometry: ProjectGeometry): ObjectEdit[] {
  return orphansIn(settings.planEdits, geometry, roleLayers(settings.building), unitsPerMeter(settings.building));
}

/** One reversible deletion operation for imported and locally created drawing objects. */
export function deleteDrawingObjects(settings:ProjectSettings,handles:readonly string[]):PlanEdits {
 const ids=new Set(handles),objects=planObjects(settings).filter(o=>ids.has(o.handle)&&!o.excluded);
 if(!ids.size||objects.length!==ids.size)return settings.planEdits;
 return objects.reduce((edits,object)=>object.created?withoutCreatedObject(edits,object):withObjectEdit(edits,{...object.edit,excluded:true}),settings.planEdits);
}
