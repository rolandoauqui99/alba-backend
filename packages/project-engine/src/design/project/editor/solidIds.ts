/**
 * Ids of the solids of the 3D scene, written and read in one place: `level/key` and, for the pieces of one object,
 * `#n`. The key is the object's handle or a prefixed id (`solera:…`, `slab:…`, `stair:…`).
 */
export const solidId = (levelId: string, key: string, piece?: number): string => `${levelId}/${key}${piece === undefined ? '' : `#${piece}`}`;
/** The id without its piece number: the same for every piece of one object. */
export const solidBase = (id: string): string => id.replace(/#\d+$/, '');
/** The key of a solid: what follows its level, without the piece number. */
export const solidKey = (solid: { readonly id: string; readonly levelId: string }): string => solidBase(solid.id).slice(solid.levelId.length + 1);
/** What a select id of the scene names after its level (`level/rest`). */
export const afterLevel = (id: string, levelId: string): string => id.slice(levelId.length + 1);
