import { NO_PLAN_EDITS, sameObject, type CreatedObject, type ObjectEdit, type PlanEdits } from '@app-alba/analysis-core/geometry/ProjectGeometry';
import type { BuildingPlanGeometry, PlanPoint } from '../../shared/contracts.js';
import { geometryValidationKey, measured, planObjects, type PlanObject } from './geometry.js';
import { anchoredEdit, objectGrips, type FixedSide } from './objectEditing.js';
import type { ProjectSettings } from './ProjectDocument.js';

import {RESULT_CATEGORY} from './planDefinitions.js';
export {behaviorOf,creatableCategories,directionOfRole,DRAWN_BELOW_RESULTS,DRAWN_OVER_RESULTS,emptyGeometry,LISTED_CATEGORIES,projectLayers,RESULT_CATEGORY,roleLayers,withLayerFor} from './planDefinitions.js';

/** Contact the model accepts between a lintel and each of its walls, in metres. */
const SUPPORT_TOLERANCE = 0.02;

function reaches(point: PlanPoint, wall: PlanObject): boolean {
  const xs = wall.points.map((item) => item.x);
  const ys = wall.points.map((item) => item.y);
  return point.x >= Math.min(...xs) - SUPPORT_TOLERANCE && point.x <= Math.max(...xs) + SUPPORT_TOLERANCE
    && point.y >= Math.min(...ys) - SUPPORT_TOLERANCE && point.y <= Math.max(...ys) + SUPPORT_TOLERANCE;
}

/** What the calculations will not accept about the plan as it stands, by object. */
const warningChecks=new WeakMap<object,{handle:string;message:string}[]>();
export function planWarnings(settings:ProjectSettings):{handle:string;message:string}[]{
 const key=geometryValidationKey(settings),cached=warningChecks.get(key);if(cached)return cached;
 const result=calculatePlanWarnings(settings);warningChecks.set(key,result);return result;
}
function calculatePlanWarnings(settings: ProjectSettings): { handle: string; message: string }[] {
  const objects = planObjects(settings).filter((object) => !object.excluded);
  const walls = objects.filter((object) => object.category === 'wall');
  return objects.filter((object) => object.category === 'lintel' || object.category === 'sill').flatMap((lintel) => {
    const measure = measured(lintel);
    if (!measure) return [];
    const { start, end } = objectGrips(measure);
    return walls.some((wall) => reaches(start, wall)) && walls.some((wall) => reaches(end, wall)) ? []
      : [{ handle: lintel.handle, message: `${lintel.name} necesita un muro en cada extremo; el modelo no se puede generar así` }];
  });
}

/** Plan of the effective geometry, in the shape results use; available as soon as there is geometry. */
export function projectPlan(settings: ProjectSettings): (Pick<BuildingPlanGeometry, 'walls' | 'lintels' | 'slabs'> & { columns: readonly (readonly PlanPoint[])[] }) | undefined {
  if (!settings.geometry) return undefined;
  const objects = planObjects(settings).filter((object) => !object.excluded);
  const contours = (category: string) => objects.filter((object) => object.category === category).map((object) => object.points);
  return {
    walls: objects.filter((object) => object.category === 'wall').map((wall) => ({ tag: wall.name, direction: wall.direction!, points: wall.points })),
    lintels: contours('lintel'),
    columns: contours('column'),
    slabs: contours('slab'),
  };
}

interface LegacyWallEdit extends Omit<ObjectEdit, 'category' | 'key'> { tag: string; lengthAnchor?: FixedSide; thicknessAnchor?: FixedSide }

/** Wall edits of earlier projects; a dimension changed about one side now also records the shift. */
export function migratedWallEdits(settings: ProjectSettings, wallEdits: readonly LegacyWallEdit[]): PlanEdits {
  const walls = planObjects({ ...settings, planEdits: NO_PLAN_EDITS }).filter((object) => object.category === RESULT_CATEGORY);
  return { created: [] as CreatedObject[], edits: wallEdits.map(({ tag, lengthAnchor, thicknessAnchor, ...rest }) => {
    const wall = walls.find((candidate) => sameObject(candidate.edit, { category: RESULT_CATEGORY, key: tag }));
    return anchoredEdit({ category: RESULT_CATEGORY, key: tag, ...rest }, wall && measured(wall), lengthAnchor, thicknessAnchor);
  }) };
}
