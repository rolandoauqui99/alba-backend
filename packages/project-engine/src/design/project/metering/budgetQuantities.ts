import { METRADOS_2010, type MeteringUnit } from '@app-alba/peru-rne';
import type { BimModel } from '../../../shared/bim.js';
import type { BudgetQuantity, BudgetQuantityKind } from '../../../shared/budget.js';
import { modelValueIn } from '../../../shared/units.js';
import { meteringContributions } from './partidaQuantities.js';

/** What a quantity in each unit of the norm is: concrete by volume, formwork and masonry by area, steel by weight, blocks by count. */
const KINDS: Readonly<Record<MeteringUnit, { kind: BudgetQuantityKind; unit: BudgetQuantity['unit'] }>> = {
  m3: { kind: 'volume', unit: 'm3' }, m2: { kind: 'area', unit: 'm2' }, m: { kind: 'length', unit: 'm' }, kg: { kind: 'mass', unit: 'kg' }, und: { kind: 'count', unit: 'und' },
};

/**
 * The works done on an element rather than of it: what is dug and filled round it, and its finishes. A program takes one
 * quantity of each kind of an element: each of these is an element of its own there, the element and the work.
 */
const { simpleExcavation, ownFill, interiorLevelling, surplusDisposal, blinding, groundSlab, interiorPlaster, exteriorPlaster, columnPlaster, beamPlaster, concreteWallPlaster, reveals, ceilingPlaster, subfloor, paint } = METRADOS_2010;
const WORKS: ReadonlySet<string> = new Set([simpleExcavation, ownFill, interiorLevelling, surplusDisposal, blinding, groundSlab, interiorPlaster, exteriorPlaster, columnPlaster, beamPlaster, concreteWallPlaster, reveals, ceilingPlaster, subfloor, paint].map((group) => group.code));

/**
 * The quantities of each element of the model as a budget program takes them: one for each item it gives to, keyed by
 * the element; its group of items as category, so that the program's rules can take each group to its partida; the item's
 * code as the rule it was measured by; its name, level, item and, for concrete, f'c in kg/cm² as the description.
 */
export function budgetQuantities(model: BimModel): BudgetQuantity[] {
  const levels = new Map(model.levels.map((level) => [level.id, level.name]));
  return meteringContributions(model).map((line) => {
    const level = levels.get(line.level), concrete = line.concrete === undefined ? '' : `, f'c ${Math.round(modelValueIn(line.concrete, 'stress', 'kgf/cm2'))} kg/cm²`;
    return {
      element: WORKS.has(line.code) ? `${line.element}#${line.code}${line.finish ? `@${line.finish.id}` : ''}` : line.element, category: line.group, rule: line.code, item: line.name, quantity: line.quantity, ...KINDS[line.unit],
      description: `${line.elementName}${level ? ` (${level})` : ''}: ${line.name}${concrete}${line.finish ? `, ${line.finish.name}` : ''}`,
    };
  });
}
