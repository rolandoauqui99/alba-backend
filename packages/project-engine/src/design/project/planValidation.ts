import {slabPanelId} from '@app-alba/analysis-core/analysis/tributary/SlabPanelAssignments';
import { PolygonOps } from '@app-alba/analysis-core/analysis/PolygonOps';
import { validateStructuralContour } from './editor/StructuralAssignment.js';
import { measured, planObjects, type PlanObject } from './geometry.js';
import { behaviorOf, planWarnings } from './planCatalog.js';
import type { ProjectSettings } from './ProjectDocument.js';
import { storeysOf } from './objectLevels.js';
import { unsupportedParapets } from './stairBox.js';

/** Contact accepted between objects, and the overlap that is more than drawing tolerance, in metres. */
const CONTACT = 0.02;
const SLAB_OVERLAP_AREA = 0.01;

export interface PlanIssue {
  /** An error stops the following steps; a warning only informs. */
  severity: 'error' | 'warning';
  handle: string;
  category: string;
  message: string;
  /** Wrong whatever else is drawn later, so it is refused when made. What depends on drawing order is not. */
  immediate?: boolean;
}

interface Box { x0: number; x1: number; y0: number; y1: number }
const boxOf = ({ points }: Pick<PlanObject, 'points'>): Box => {
  const xs = points.map((point) => point.x), ys = points.map((point) => point.y);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
};
const near = (a: Box, b: Box) => a.x0 <= b.x1 + CONTACT && b.x0 <= a.x1 + CONTACT && a.y0 <= b.y1 + CONTACT && b.y0 <= a.y1 + CONTACT;
const overlapOf = (a: Box, b: Box) => ({ x: Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), y: Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) });
const areaOf = (ring: readonly { x: number; y: number }[]) => Math.abs(ring.reduce((total, point, index) => { const next = ring[(index + 1) % ring.length]!; return total + point.x * next.y - next.x * point.y; }, 0)) / 2;
const titled = (object: PlanObject) => `${behaviorOf(object.category)?.title ?? 'Objeto'} ${object.name}`;
const issue = (severity: PlanIssue['severity'], object: PlanObject, message: string, immediate = false): PlanIssue => ({ severity, handle: object.handle, category: object.category, message, ...(immediate ? { immediate } : {}) });

/** The contour alone: what the structural function of the object requires of it. */
function contourIssues(objects: readonly PlanObject[]): PlanIssue[] {
  return objects.filter((object) => object.role !== 'reference').flatMap((object) => {
    try { validateStructuralContour({ handle: object.handle, points: object.points, closed: object.closed, role: object.role }); return []; }
    catch (error) {
      const message = (error as Error).message;
      return [issue('error', object, `${titled(object)}: ${/^(Ring|Invalid|Polygon)/.test(message) ? 'contorno no válido, con lados cruzados, puntos repetidos o sin área.' : message}`, true)];
    }
  });
}

/** Objects on storeys of their own share space only where they share a storey: a slab by its panel, the rest themselves. */
type SameStorey = (first: PlanObject, second: PlanObject) => boolean;
function sameStoreyOf(settings: ProjectSettings): SameStorey {
  const keyOf = (object: PlanObject) => object.category === 'slab' ? slabPanelId(object.points) : object.handle;
  return (first, second) => { const storeys = new Set(storeysOf(settings, keyOf(first))); return storeysOf(settings, keyOf(second)).some((id) => storeys.has(id)); };
}

/** Walls of one direction cannot share space. Those across may, at their corners: the takeoff already counts that. */
function overlappingWalls(objects: readonly PlanObject[], sameStorey: SameStorey): PlanIssue[] {
  const walls = objects.filter((object) => object.category === 'wall').flatMap((object) => { const measure = measured(object); return measure ? [{ object, axis: measure.axis, box: boxOf(object) }] : []; });
  return walls.flatMap((first, index) => walls.slice(index + 1).flatMap((second) => {
    if (Math.abs(first.axis.x * second.axis.x + first.axis.y * second.axis.y) < 0.99 || !sameStorey(first.object, second.object)) return [];
    const overlap = overlapOf(first.box, second.box);
    return overlap.x > CONTACT && overlap.y > CONTACT ? [issue('error', second.object, `${titled(first.object)} y ${second.object.name} se solapan.`, true)] : [];
  }));
}

function overlappingSlabs(objects: readonly PlanObject[], sameStorey: SameStorey): PlanIssue[] {
  const slabs = objects.filter((object) => object.category === 'slab' && object.closed && object.points.length >= 3).map((object) => ({ object, box: boxOf(object) }));
  return slabs.flatMap((first, index) => slabs.slice(index + 1).flatMap((second) => {
    const overlap = overlapOf(first.box, second.box);
    if (overlap.x <= 0 || overlap.y <= 0 || !sameStorey(first.object, second.object)) return [];
    let shared = 0;
    try { shared = PolygonOps.intersection([...first.object.points], [...second.object.points]).reduce((total, ring) => total + areaOf(ring), 0); }
    catch { return []; }
    return shared > SLAB_OVERLAP_AREA ? [issue('error', second.object, `${titled(first.object)} y ${second.object.name} se solapan.`, true)] : [];
  }));
}

/** Something that carries or is carried must reach the rest of the structure. */
function looseObjects(objects: readonly PlanObject[]): PlanIssue[] {
  const supports = objects.filter((object) => ['wall', 'column', 'lintel', 'sill'].includes(object.category)).map((object) => ({ object, box: boxOf(object) }));
  const standing = supports.filter(({ object }) => object.category === 'wall' || object.category === 'column').flatMap(({ object, box }) =>
    supports.some((other) => other.object.handle !== object.handle && near(box, other.box)) ? [] : [issue('warning', object, `${titled(object)} no se conecta con ningún otro elemento.`)]);
  const bearing = supports.filter(({ object }) => object.category === 'wall' || object.category === 'lintel');
  const slabs = objects.filter((object) => object.category === 'slab').flatMap((slab) => {
    const edges = slab.points.map((point, index) => boxOf({ points: [point, slab.points[(index + 1) % slab.points.length]!] }));
    return edges.some((edge) => bearing.some(({ box }) => near(edge, box))) ? [] : [issue('warning', slab, `${titled(slab)} no tiene ningún muro ni dintel en su contorno.`)];
  });
  return [...standing, ...slabs];
}

function unsupportedSpans(settings: ProjectSettings, objects: readonly PlanObject[]): PlanIssue[] {
  return planWarnings(settings).flatMap(({ handle, message }) => {
    const object = objects.find((item) => item.handle === handle);
    return object ? [issue('error', object, message)] : [];
  });
}

/** What a column may not be narrower than, beyond drawing tolerance: the wall it confines, in metres. */
const NARROWER = 0.005;

/**
 * A confinement column narrower than a wall it confines (E.070: the least thickness of a confinement element is the
 * effective thickness of the wall). It is designed as wide as the wall all the same, so the model and the design differ.
 */
function narrowColumns(objects: readonly PlanObject[]): PlanIssue[] {
  const walls = objects.filter((object) => object.category === 'wall').flatMap((object) => { const measure = measured(object); return measure ? [{ object, measure, box: boxOf(object) }] : []; });
  return objects.filter((object) => object.category === 'column').flatMap((column) => {
    const box = boxOf(column);
    const thinner = walls.find(({ measure, box: wall }) => near(box, wall) && (Math.abs(measure.axis.x) > .5 ? box.y1 - box.y0 : box.x1 - box.x0) < measure.thickness - NARROWER);
    return thinner ? [issue('warning', column, `${titled(column)} es más angosta que el muro ${thinner.object.name}: la E.070 pide que tenga al menos el espesor del muro, y se diseña con ese espesor.`)] : [];
  });
}

const cache = new WeakMap<ProjectSettings, readonly PlanIssue[]>();

/** Everything wrong with the geometry as it stands, from wherever it came. The one place that says so. */
export function planIssues(settings: ProjectSettings): readonly PlanIssue[] {
  const known = cache.get(settings);
  if (known) return known;
  const deleted=new Set(settings.deletedSlabPanels??[]);
  const objects = planObjects(settings).filter((object) => !object.excluded&&(object.category!=='slab'||!deleted.has(slabPanelId(object.points))));
  const issues = [...unsupportedParapets(settings).map((parapet) => issue('warning', parapet, `Parapeto ${parapet.name} no se apoya en ningún muro de la azotea.`)), ...contourIssues(objects), ...overlappingWalls(objects, sameStoreyOf(settings)), ...overlappingSlabs(objects, sameStoreyOf(settings)), ...unsupportedSpans(settings, objects), ...looseObjects(objects), ...narrowColumns(objects)];
  cache.set(settings, issues);
  return issues;
}

export const planErrors = (settings: ProjectSettings) => planIssues(settings).filter((item) => item.severity === 'error');

/** The first thing a change breaks that can be refused right away; what was already wrong does not stop other edits. */
export function newImmediateError(before: ProjectSettings, after: ProjectSettings): string | undefined {
  const known = new Set(planIssues(before).filter((item) => item.immediate).map((item) => item.message));
  return planIssues(after).find((item) => item.immediate && !known.has(item.message))?.message;
}
