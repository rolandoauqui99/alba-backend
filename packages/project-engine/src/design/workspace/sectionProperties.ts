import type { Polygon } from '@app-alba/analysis-core';
import type { ConsistentDimension } from '@app-alba/engineering-units';
import { sectionPolygon } from '@app-alba/structural-core/geometry/WideColumnSectionFactory';
import type { LintelSection, TransformedSection } from '../../shared/contracts.js';
import type { Formatter } from './format.js';

type ModelProperties = TransformedSection['properties'];

interface SectionProperty {
  id: string;
  label: string;
  /** Absent for a pure ratio. */
  dimension?: ConsistentDimension;
  value(properties: ModelProperties, shape: Polygon): number;
}

const farthestFibre = (low: number, centre: number, high: number): number => Math.max(high - centre, centre - low);

/**
 * Every property a section can show, in the order it shows them. Areas and inertias are what the model receives;
 * the rest is the geometry of the section, drawn in its local axes: axis 2 along the shape's x and axis 3 along its y, as
 * in A22/A33 and I22/I33.
 */
export const SECTION_PROPERTY_GROUPS: readonly { title: string; properties: readonly SectionProperty[] }[] = [
  { title: 'Áreas', properties: [
    { id: 'area', label: 'A', dimension: 'area', value: (model) => model.area },
    { id: 'as2', label: 'A22', dimension: 'area', value: (model) => model.as2 },
    { id: 'as3', label: 'A33', dimension: 'area', value: (model) => model.as3 },
  ] },
  { title: 'Inercias', properties: [
    { id: 'i22', label: 'I22', dimension: 'inertia', value: (model) => model.i22 },
    { id: 'i33', label: 'I33', dimension: 'inertia', value: (model) => model.i33 },
    { id: 'torsion', label: 'J', dimension: 'inertia', value: (model) => model.torsion },
    { id: 'polar', label: 'Ip', dimension: 'inertia', value: (_, shape) => shape.J() },
  ] },
  { title: 'Módulos de sección', properties: [
    { id: 's22', label: 'S22', dimension: 'volume', value: (_, shape) => shape.Ix() / farthestFibre(shape.yMin(), shape.Cy(), shape.yMax()) },
    { id: 's33', label: 'S33', dimension: 'volume', value: (_, shape) => shape.Iy() / farthestFibre(shape.xMin(), shape.Cx(), shape.xMax()) },
  ] },
  { title: 'Factores de forma', properties: [
    { id: 'f22', label: 'f22', value: (_, shape) => 1 / shape.kx() },
    { id: 'f33', label: 'f33', value: (_, shape) => 1 / shape.ky() },
  ] },
  { title: 'Radios de giro', properties: [
    { id: 'r22', label: 'r22', dimension: 'length', value: (_, shape) => shape.rx() },
    { id: 'r33', label: 'r33', dimension: 'length', value: (_, shape) => shape.ry() },
  ] },
];

/** The wall a section belongs to, then its chosen properties: what the section window and the section sheets show. */
export function sectionTableRows(section: TransformedSection, wall: { length: number; thickness: number } | undefined, format: Formatter, chosen: readonly string[]): readonly (readonly [string, string])[] {
  const length = format.unit('length');
  return [['Dirección', section.direction.toUpperCase()], [`L (${length})`, format.quantity(wall?.length, 'length')], [`t (${length})`, format.quantity(wall?.thickness, 'length')], ...sectionRows(section, format, chosen)];
}

/** The chosen properties of a wall's section, whose X is its axis 2 and Y its axis 3. */
export function sectionRows(section: Pick<TransformedSection, 'polygon' | 'properties'>, format: Formatter, chosen: readonly string[]): readonly (readonly [string, string])[] {
  return propertyRows(section.properties, sectionPolygon(section.polygon), format, chosen);
}

/**
 * The chosen properties of a lintel's section. As every horizontal frame its axis 2 is vertical, up the section, and its
 * axis 3 horizontal, across it: its shape is read with those swapped.
 */
export function lintelTableRows(section: Pick<LintelSection, 'polygon' | 'properties'>, format: Formatter, chosen: readonly string[]): readonly (readonly [string, string])[] {
  return propertyRows(section.properties, lintelShape(section), format, chosen);
}

const lintelShape = ({ polygon }: Pick<LintelSection, 'polygon'>): Polygon => sectionPolygon(polygon.map(({ x, y }) => ({ x: y, y: x })));

/** The chosen properties, as label and value, from what the model receives and the shape in its local axes; only those are calculated. */
function propertyRows(properties: ModelProperties, shape: Polygon, format: Formatter, chosen: readonly string[]): readonly (readonly [string, string])[] {
  return propertyGroups(properties, shape, format, chosen, format.significant).flatMap((group) => group.rows.map(({ label, value, unit }) => [unit ? `${label} (${unit})` : label, value] as const));
}

/** Properties of one kind, each with its value and its unit apart. */
export interface PropertyGroup { title: string; rows: readonly { label: string; value: string; unit: string }[] }

/** `write` says how a property that has a unit is written: on screen and on paper a very small one is not. */
function propertyGroups(properties: ModelProperties, shape: Polygon, format: Formatter, chosen: readonly string[], write: Formatter['significant']): readonly PropertyGroup[] {
  return SECTION_PROPERTY_GROUPS.map((group) => ({ title: group.title, rows: group.properties.filter((property) => chosen.includes(property.id)).map(({ label, dimension, value }) => {
    const own = value(properties, shape);
    return dimension ? { label, value: write(own, dimension), unit: format.unit(dimension) } : { label, value: format.number(own), unit: '' };
  }) })).filter((group) => group.rows.length);
}

const dimensions = (format: Formatter, sizes: readonly (readonly [string, number | undefined])[]): PropertyGroup =>
  ({ title: 'Dimensiones', rows: sizes.map(([label, size]) => ({ label, value: format.quantity(size, 'length'), unit: format.unit('length') })) });

/** The size of a wall and the chosen properties of its section, by kind: what the report shows. */
export const wallPropertyGroups = (section: TransformedSection, wall: { length: number; thickness: number } | undefined, format: Formatter, chosen: readonly string[]): readonly PropertyGroup[] =>
  [dimensions(format, [['L', wall?.length], ['t', wall?.thickness]]), ...propertyGroups(section.properties, sectionPolygon(section.polygon), format, chosen, format.digits)];

/** The size of a lintel and the chosen properties of its section, by kind. */
export const lintelPropertyGroups = (section: LintelSection, format: Formatter, chosen: readonly string[]): readonly PropertyGroup[] =>
  [dimensions(format, [['b', section.width], ['h', section.depth]]), ...propertyGroups(section.properties, lintelShape(section), format, chosen, format.digits)];
