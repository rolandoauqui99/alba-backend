import type { EditorProperty } from '../project/editor/EditorContracts.js';
import type { Formatter } from './format.js';

/** A property's value as text, in the selected units; several objects may disagree on it. */
export function propertyText(property: EditorProperty & { mixed?: boolean }, format: Formatter): string {
  if (property.mixed) return 'Varios';
  if (property.value === undefined) return 'Sin definir';
  if (typeof property.value === 'number') return property.dimension ? format.quantity(property.value, property.dimension) : format.number(property.value);
  if (typeof property.value === 'boolean') return property.value ? 'Sí' : 'No';
  return property.options?.find((option) => option.value === property.value)?.label ?? String(property.value);
}

export const propertyLabel = (property: EditorProperty, format: Formatter): string =>
  property.dimension ? `${property.label} (${format.unit(property.dimension)})` : property.label;
