import { Layer } from '@app-alba/layers';
import type { ObjectLayers } from '@app-alba/analysis-core/geometry/ProjectGeometry';
/** The icon of each tool, as its lucide name: the interface draws it. */
const BrickWall = 'brick-wall', Minus = 'minus', Square = 'square', Pentagon = 'pentagon', Slash = 'slash';
import type { ProjectBuilding, ProjectGeometry } from '../../shared/contracts.js';
import { block, elongated, type ObjectBehavior } from './objectBehaviors.js';
/**
 * Everything the plan editor knows about confined masonry: which objects exist, where the
 * calculations read them from and how each one is created. The editor itself reads only this.
 */
type Sources = ProjectBuilding['typicalFloor']['sources'];
type SourceKey = 'wallsX' | 'wallsY' | 'lintels' | 'sills' | 'columns' | 'slabs' | 'frameColumns' | 'beams' | 'braces' | 'parapets';
/** What a drawn object is made of: a role does not fix it, it is the role's own declaration. */
export type ElementMaterial = 'masonry' | 'concrete' | 'steel';
interface RoleDefinition {
    role: SourceKey;
    category: string;
    direction?: 'x' | 'y';
    layer: string;
    material: ElementMaterial;
}
const ROLES: readonly RoleDefinition[] = [
    { role: 'wallsX', category: 'wall', direction: 'x', layer: 'MUROS_X', material: 'masonry' },
    { role: 'wallsY', category: 'wall', direction: 'y', layer: 'MUROS_Y', material: 'masonry' },
    // E.070 2.1.10, 2.1.11 and 2.1.28: lintels, confinement columns and soleras are reinforced concrete.
    { role: 'lintels', category: 'lintel', layer: 'DINTELES', material: 'concrete' },
    { role: 'sills', category: 'sill', layer: 'ALFEIZARES', material: 'masonry' },
    { role: 'columns', category: 'column', layer: 'COLS', material: 'concrete' },
    { role: 'slabs', category: 'slab', layer: 'LOSAS', material: 'concrete' },
    // Frames: concrete suggested; each may be given a steel of the catalog (MaterialCatalog.elements).
    { role: 'frameColumns', category: 'frame-column', layer: 'COLUMNAS_PORTICO', material: 'concrete' },
    { role: 'beams', category: 'beam', layer: 'VIGAS', material: 'concrete' },
    { role: 'braces', category: 'brace', layer: 'ARRIOSTRES', material: 'concrete' },
    // Parapets on the roof: masonry on the walls of the last storey, its weight a roof load.
    { role: 'parapets', category: 'parapet', layer: 'PARAPETOS', material: 'masonry' },
];
/** Categories of frame members: a section of their own (FrameSectionInput) and a material of the frames' kinds. */
export const FRAME_CATEGORIES: readonly string[] = ['frame-column', 'beam', 'brace'];
/** The material of each role, apart from where it is read and how it is drawn. */
export const roleMaterial = (role: SourceKey): ElementMaterial => ROLES.find((definition) => definition.role === role)!.material;
/** Results and tables identify objects of this type by name. */
export const RESULT_CATEGORY = 'wall';
/** Drawing order, from the bottom up; results of the metering go between the two groups. */
export const DRAWN_BELOW_RESULTS: readonly string[] = ['slab'];
export const DRAWN_OVER_RESULTS: readonly string[] = ['sill', 'lintel', 'wall', 'parapet', 'column', 'beam', 'brace', 'frame-column'];
/** Types listed one by one in the model tree, apart from those results identify. */
export const LISTED_CATEGORIES: readonly string[] = ['column', 'lintel', 'sill', 'parapet', 'frame-column', 'beam', 'brace'];
const BEHAVIORS: Readonly<Record<string, ObjectBehavior>> = {
    slab: block('Losa','Losas',{method:'polygon',icon:Pentagon,prefix:'P',size:0,role:'slabs'}),
    wall: elongated('Muro', 'Muros', { method: 'segment', icon: BrickWall, prefix: 'M', size: 0.15, role: (direction) => direction === 'x' ? 'wallsX' : 'wallsY', chain: true }),
    // A lintel spans between walls, so it takes their thickness.
    lintel: elongated('Dintel', 'Dinteles', { method: 'segment', icon: Minus, prefix: 'V', size: 0.15, sizeFrom: 'wall', role: () => 'lintels' }),
    sill: elongated('Alféizar', 'Alféizares', { method: 'segment', icon: Minus, prefix: 'A', size: 0.15, sizeFrom: 'wall', role: () => 'sills' }),
    // A column tag usually names its type, shared by several; the calculations do not read it.
    column: block('Columna', 'Columnas', { method: 'point', icon: Square, prefix: 'C', size: 0.25, role: 'columns' }),
    // Frame members: a column of a frame (not a confinement column), a beam between columns or walls, a brace in plan.
    'frame-column': block('Columna de pórtico', 'Columnas de pórtico', { method: 'point', icon: Square, prefix: 'CP', size: 0.30, role: 'frameColumns' }),
    beam: elongated('Viga', 'Vigas', { method: 'segment', icon: Minus, prefix: 'VP', size: 0.25, role: () => 'beams', chain: true }),
    brace: elongated('Arriostre', 'Arriostres', { method: 'segment', icon: Slash, prefix: 'AR', size: 0.15, role: () => 'braces' }),
    // A parapet is drawn as a wall is, on the roof: on the last storey, whatever level is shown.
    parapet: elongated('Parapeto', 'Parapetos', { method: 'segment', icon: BrickWall, prefix: 'PP', size: 0.15, role: () => 'parapets', chain: true }),
};
export const behaviorOf = (category: string): ObjectBehavior | undefined => BEHAVIORS[category];
export const creatableCategories = (): string[] => Object.keys(BEHAVIORS).filter((category) => BEHAVIORS[category]!.creation);
const layerNames = (source: Sources[keyof Sources]): string[] => source?.values.map((value) => typeof value === 'string' ? value : Layer.name(value)) ?? [];
/** Layers of the drawing the project needs. */
export function projectLayers(building: ProjectBuilding): string[] {
    return [...new Set(Object.values(building.typicalFloor.sources).flatMap(layerNames))];
}
export function roleLayers(building: ProjectBuilding): ObjectLayers {
    return ROLES.map(({ role, category }) => ({ role, category, layers: layerNames(building.typicalFloor.sources[role]) }));
}
export const directionOfRole = (role: string): 'x' | 'y' | undefined => ROLES.find((definition) => definition.role === role)?.direction;
/** A plan with nothing on it yet, to start drawing without any import. */
export function emptyGeometry(building: ProjectBuilding): ProjectGeometry {
    return { importedAt: '', localOrigin: { x: 0, y: 0 }, tags: {}, layers: Object.fromEntries(projectLayers(building).map((name) => [name, []])) };
}
/** An object drawn in a role the project reads from nowhere needs a layer for the calculations to find it. */
export function withLayerFor(building: ProjectBuilding, role: string): ProjectBuilding {
    const definition = ROLES.find((item) => item.role === role);
    const { sources } = building.typicalFloor;
    if (!definition || sources[definition.role]?.values.length)
        return building;
    return { ...building, typicalFloor: { ...building.typicalFloor, sources: { ...sources, [definition.role]: { type: 'layer', values: [{ name: definition.layer }] } } } };
}
