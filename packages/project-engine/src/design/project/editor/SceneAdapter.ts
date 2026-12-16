import {physicalLevels} from '../buildingLevels.js';
import { parapetHeightOf } from '../objectHeights.js';
import { stairBlocks, stairsOf } from '../stairs.js';
import {bondBeams} from '../bondBeams.js';
import {placaHandles} from '../objectMaterials.js';
import type {EntityRef} from './EditorContracts.js';
import {layerAppearance} from '../drawingLayers.js';
import type { SolidEntity } from './sceneTypes.js';
import { frameMember, type FrameCategory } from '@app-alba/structural-core/assembly/FrameMemberSection';
import { frameSectionProblems } from '../objectMaterials.js';
import { FRAME_CATEGORIES } from '../planDefinitions.js';
import { slabHoles, wallPieces } from '../openings.js';
import { isOnLevel } from '../objectLevels.js';
import { planObjects } from '../geometry.js';
import { lintelDepthOf, sillHeightOf } from '@app-alba/analysis-core';
import { planPanels,slabPanelLayer } from '../slabPanels.js';
import type { ProjectSettings } from '../ProjectDocument.js';
import type { EngineCaseSummary } from '../../../shared/contracts.js';
import { solidBase, solidId, solidKey } from './solidIds.js';
export function buildingSolids(settings: ProjectSettings, response?: EngineCaseSummary, centers: readonly {
    id: string;
    centerOfMass?: {
        x: number;
        y: number;
    };
}[] = []): SolidEntity[] {
    const settingsCenter = (id: string) => { const center = centers.find(c => c.id === id)?.centerOfMass; if (!center)
        throw new Error('Centro de masa no disponible para ' + id); return center; };
    const floor = settings.building.typicalFloor, objects = planObjects(settings).filter(o => !o.excluded), solids: SolidEntity[] = [];
    const beams=bondBeams(settings),placas=placaHandles(settings);
    const motions = new Map(response?.levels.map(r => [r.levelId, r]) ?? []);
    let previous: EngineCaseSummary['levels'][number] | undefined;
    for (const {level,bottom,top,bondBeamDepth} of physicalLevels(settings)) {
        const current = motions.get(level.id);
        const movement = (p: {
            x: number;
            y: number;
        }, motion: typeof current) => motion ? { x: motion.ux - motion.rz * (p.y - settingsCenter(motion.levelId).y), y: motion.uy + motion.rz * (p.x - settingsCenter(motion.levelId).x) } : { x: 0, y: 0 };
        for (const object of objects) {
            if (!['wall', 'column', 'lintel', 'sill'].includes(object.category) || !object.closed || !isOnLevel(settings, object.handle, level.id))
                continue;
            // A placa runs through the band where a masonry wall has its bond beam.
            const height = object.category === 'lintel' ? lintelDepthOf(object.handle, floor.lintelDepths) : object.category === 'sill' ? sillHeightOf(object.handle, floor) : level.wallHeight + (placas.has(object.handle) ? bondBeamDepth : 0);
            if (!height || height <= 0)
                continue;
            const elevation = object.category === 'lintel' ? top - height : bottom;
            const center = { x: 0, y: 0 };
            // A wall with openings is drawn in the pieces around them; the object is still one.
            const pieces = object.category === 'wall' ? wallPieces(settings, object.handle, height) : undefined;
            if (pieces) { pieces.forEach((piece, index) => solids.push({ id: solidId(level.id, object.handle, index), layer: object.layer, category: object.category, levelId: level.id, points: piece.points, closed: true, elevation: bottom + piece.bottom, height: piece.height, color: object.color, ...(object.opacity === undefined ? {} : { opacity: object.opacity }), ...(current ? { displacement: { bottom: movement(center, previous), top: movement(center, current), bottomRotation: previous?.rz ?? 0, topRotation: current.rz } } : {}) })); continue; }
            solids.push({ id: level.id + '/' + object.handle, layer: object.layer, category: object.category, levelId: level.id, points: object.points, closed: true, elevation, height, color: object.color,...(object.opacity===undefined?{}:{opacity:object.opacity}), ...(current ? { displacement: { bottom: movement(center, previous), top: movement(center, current), bottomRotation: previous?.rz ?? 0, topRotation: current.rz } } : {}) });
        }
        // The parapets of the roof stand on its slab, as high as each is.
        for (const object of objects) {
            if (object.category !== 'parapet' || !object.closed || !isOnLevel(settings, object.handle, level.id)) continue;
            solids.push({ id: level.id + '/' + object.handle, layer: object.layer, category: object.category, levelId: level.id, points: object.points, closed: true, elevation: top, height: parapetHeightOf(settings, object.handle), color: object.color, ...(object.opacity === undefined ? {} : { opacity: object.opacity }),
                ...(current ? { displacement: { bottom: movement({ x: 0, y: 0 }, current), top: movement({ x: 0, y: 0 }, current), bottomRotation: current.rz, topRotation: current.rz } } : {}) });
        }
        for (const object of objects) {
            if (!FRAME_CATEGORIES.includes(object.category) || !object.closed || !isOnLevel(settings, object.handle, level.id)) continue;
            const range = settings.objectLevels?.[object.handle], shape = frameSolid(settings, object, bottom + (range?.base === level.id ? range.baseOffset ?? 0 : 0), top + (range?.top === level.id ? range.topOffset ?? 0 : 0));
            if (!shape) continue;
            // A column and a brace span the storey; a beam moves with its floor.
            const lower = object.category === 'beam' ? current : previous, center = { x: 0, y: 0 };
            solids.push({ id: level.id + '/' + object.handle, layer: object.layer, category: object.category, levelId: level.id, points: object.points, closed: true, color: object.color, ...(object.opacity === undefined ? {} : { opacity: object.opacity }), ...shape,
                ...(current ? { displacement: { bottom: movement(center, lower), top: movement(center, current), bottomRotation: lower?.rz ?? 0, topRotation: current.rz } } : {}) });
        }
        for(const beam of beams.filter(b=>b.levelId===level.id))
          solids.push({id:level.id+'/solera:'+beam.wallHandle,category:'beam',layer:beam.layer,levelId:level.id,points:beam.points,closed:true,elevation:beam.elevation,height:beam.height,...layerAppearance(settings,beam.layer),...(current?{displacement:{bottom:movement({x:0,y:0},current),top:movement({x:0,y:0},current),bottomRotation:current.rz,topRotation:current.rz}}:{})});
        for (const panel of planPanels(settings)) {
            const regime = floor.slabAssignments?.find(a => a.panelId === panel.id)?.regime;
            if (!regime?.thickness || !isOnLevel(settings, panel.id, level.id))
                continue;
            solids.push({ id: level.id + '/slab:' + panel.id, layer: slabPanelLayer(settings,panel), category: 'slab', levelId: level.id, points: panel.points, closed: true, ...(slabHoles(settings,panel.id).length?{holes:slabHoles(settings,panel.id)}:{}), elevation: top - regime.thickness, height: regime.thickness, ...layerAppearance(settings,slabPanelLayer(settings,panel)), ...(current ? { displacement: { bottom: movement({ x: 0, y: 0 }, current), top: movement({ x: 0, y: 0 }, current), bottomRotation: current.rz, topRotation: current.rz } } : {}) });
        }
        // The stairs of the storey, from its floor to the next, block by block.
        const belowRoof = settings.building.levels.slice(0, -1).map((item) => item.id);
        for (const stair of stairsOf(settings)) {
            if (!(stair.levels ?? (belowRoof.length ? belowRoof : [level.id])).includes(level.id)) continue;
            stairBlocks(settings, stair, top - bottom).forEach((block, index) => solids.push({ id: solidId(level.id, `stair:${stair.id}`, index), layer: 'ESCALERAS', category: 'stair', levelId: level.id,
                points: block.points, closed: true, elevation: bottom + block.bottom, height: block.height, color: STAIR_COLOR,
                // The waist, inclined: a slab from the flight's start to its end, as wide as the stair.
                ...(block.waist ? { member: { start: { ...block.waist.start, z: bottom + block.waist.start.z }, end: { ...block.waist.end, z: bottom + block.waist.end.z }, width: block.waist.width, depth: block.waist.thickness } } : {}),
                ...(current ? { displacement: { bottom: movement({ x: 0, y: 0 }, previous), top: movement({ x: 0, y: 0 }, current), bottomRotation: previous?.rz ?? 0, topRotation: current.rz } } : {}) }));
        }
        previous = current;
    }
    return solids;
}
/** Of the stairs in 3D: a concrete grey of their own. */
const STAIR_COLOR = '#a9b4c2';

/** Depth and width of a section as a rectangle of the same A and I: the true ones of a rectangle, those of a profile's equivalent. */
export const sectionDisplay = (section: { area: number; i22: number; i33: number }) => ({ depth: Math.sqrt(12 * section.i33 / section.area), width: Math.sqrt(12 * section.i22 / section.area) });

/**
 * Where a frame member stands in the storey, from the same section the model is built with: a column from floor to
 * floor; a beam under the top of the storey; a brace as a bar from its start at the floor to its end at the top.
 * Undefined while its section cannot be computed (a beam without depth), which the host reports.
 */
function frameSolid(settings: ProjectSettings, object: { name: string; category: string; handle: string; points: readonly { x: number; y: number }[] }, bottom: number, top: number): Pick<SolidEntity, 'elevation' | 'height' | 'member'> | undefined {
    let shape: ReturnType<typeof frameMember>;
    try { shape = frameMember(object.category as FrameCategory, object.name, object.points, settings.frameSections?.[object.handle]); }
    catch { return undefined; }
    if (Object.values(shape.section).some((value) => !(value > 0))) return undefined;
    if (object.category === 'frame-column') return { elevation: bottom, height: top - bottom };
    const size = sectionDisplay(shape.section);
    if (object.category === 'beam') return { elevation: top - size.depth, height: size.depth };
    return { elevation: bottom, height: top - bottom, member: { start: { ...shape.start, z: bottom }, end: { ...shape.end!, z: top }, width: size.width, depth: size.depth } };
}

/**
 * The frame members not drawn in 3D for want of a whole section, and the first of them, to define it: never drawn with
 * an invented one. A sill with no height or a lintel with no depth is simply not drawn, without a notice.
 */
export function missingHeightWarning(settings:ProjectSettings):{message:string;handle:string}|undefined {
 const objects=planObjects(settings).filter(o=>!o.excluded);
 const frames=frameSectionProblems(settings).map(item=>objects.find(o=>o.handle===item.handle)??{handle:item.handle,name:item.handle});
 const first=frames[0];
 return first?{message:`Sin sección completa, no se muestran en 3D: ${frames.map(o=>o.name).join(', ')}.`,handle:first.handle}:undefined;
}

/** The scene exposes entity references, never rewrites a solera selection as its wall. */
export function solidEntityRef(solid:{id:string;levelId:string}):EntityRef {
 const raw=solidKey(solid);
 return raw.startsWith('solera:')?{kind:'bond-beam',id:solid.levelId+'/'+raw.slice(7)}:raw.startsWith('slab:')?{kind:'slab',id:raw.slice(5)}:{kind:'object',id:raw};
}

/** The model's solids with others in their place, by id: those a view shows instead, a column of several solids whole. */
export function withReplacedSolids(solids: readonly SolidEntity[], replacements: readonly SolidEntity[]): SolidEntity[] {
  const base = solidBase, replaced = new Set(replacements.map((solid) => base(solid.id)));
  return [...solids.filter((solid) => !replaced.has(base(solid.id))), ...replacements];
}
