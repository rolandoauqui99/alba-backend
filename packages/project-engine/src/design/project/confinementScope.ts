import { sameTag } from './geometry.js';

/** What a design run may design: the columns, those walls share among them, the soleras, the lintels, the foundation and the slabs. */
export type DesignKind = 'column' | 'solera' | 'lintel' | 'foundation' | 'slab';
export const DESIGN_KINDS: readonly { key: DesignKind; label: string }[] = [{ key: 'column', label: 'Columnas' }, { key: 'solera', label: 'Soleras' }, { key: 'lintel', label: 'Dinteles' }, { key: 'foundation', label: 'Cimentación' }, { key: 'slab', label: 'Losas' }];
/** A column walls share is a column; a wall's footing is its foundation. */
const designKindOf = (kind: string) => kind === 'common-column' ? 'column' : kind === 'footing' ? 'foundation' : kind;

/**
 * Which walls one design run covers: all of them, those of a level, or some walls of a level; and of them, which
 * elements, all when it does not say.
 */
export type DesignScope = (
  | { kind: 'all' }
  | { kind: 'level'; levelId: string }
  | { kind: 'walls'; levelId: string; walls: readonly string[] }
) & { elements?: readonly DesignKind[] };

/** Whether an element of a wall of a level is in the scope; tasks and results are told apart the same way. */
export function inScope(scope: DesignScope, item: { wallId: string; levelId: string; kind?: string }): boolean {
  if (scope.elements && item.kind && !scope.elements.some((kind) => kind === designKindOf(item.kind!))) return false;
  switch (scope.kind) {
    case 'all': return true;
    case 'level': return item.levelId === scope.levelId;
    case 'walls': return item.levelId === scope.levelId && scope.walls.some((wall) => sameTag(wall, item.wallId));
  }
}
