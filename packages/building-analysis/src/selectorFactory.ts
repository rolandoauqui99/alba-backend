import { ByLayer, ByTag, CombinedSelector } from '@app-alba/analysis-core';
import { type GeometrySelector } from '@app-alba/analysis-core';
import type { AutoCadSelectorInput } from './types.js';

export function createGeometrySelector(input: AutoCadSelectorInput): GeometrySelector {
  const values = input.type === 'layer' ? input.values : input.values.map(value=>value.trim()).filter(Boolean);
  if (values.length === 0) throw new RangeError(`AutoCAD ${input.type} selector requires at least one value.`);
  const selectors = values.map((value) => input.type === 'layer' ? new ByLayer(value) : new ByTag(value as string));
  return selectors.length === 1 ? selectors[0]! : new CombinedSelector(selectors);
}
