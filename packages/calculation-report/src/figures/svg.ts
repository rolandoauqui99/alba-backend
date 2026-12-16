/**
 * The figures as trees of SVG elements, written out by one serializer that escapes every value and text: no figure
 * writes markup of its own. And what they share: numbers rounded, the greys every figure draws with.
 */

/** The elements the figures are drawn with. */
export type SvgTag = 'svg' | 'polygon' | 'polyline' | 'line' | 'rect' | 'circle' | 'text' | 'g';
export interface SvgElement { tag: SvgTag; attributes: Readonly<Record<string, string | number>>; children: readonly (SvgElement | string)[] }

export const element = (tag: SvgTag, attributes: Readonly<Record<string, string | number | undefined>>, children: readonly (SvgElement | string)[] = []): SvgElement =>
  ({ tag, attributes: Object.fromEntries(Object.entries(attributes).filter((entry): entry is [string, string | number] => entry[1] !== undefined)), children });

const escape = (value: string): string => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Attribute names as the figures write them; a name of anything else is not written. */
const NAME = /^[a-zA-Z][a-zA-Z0-9-]*$/;

/** The tree as SVG text: its names checked, its values and texts escaped. */
export function serialize(node: SvgElement): string {
  const attributes = Object.entries(node.attributes).filter(([name]) => NAME.test(name)).map(([name, value]) => ` ${name}="${escape(String(value))}"`).join('');
  const children = node.children.map((child) => typeof child === 'string' ? escape(child) : serialize(child)).join('');
  return `<${node.tag}${node.tag === 'svg' ? ' xmlns="http://www.w3.org/2000/svg"' : ''}${attributes}>${children}</${node.tag}>`;
}

export const round = (value: number): number => Number(value.toFixed(4));
/** The second series of a figure, beside the accent; the lines of the grid; the text. */
export const GREYS = { second: '#5f6368', grid: '#e3e6ea', axis: '#8a9099', text: '#222222', light: '#f4f5f7', mid: '#b9bec5' } as const;
/** Verdicts by how much of its limit a demand takes. */
export const RATIO_COLORS = { low: '#2e7d32', mid: '#c77700', high: '#b42318' } as const;
export const ratioColor = (ratio: number): string => ratio <= 0.7 ? RATIO_COLORS.low : ratio <= 1 ? RATIO_COLORS.mid : RATIO_COLORS.high;

/** A tint of a colour: the amount of white mixed in, 0 to 1. */
export function tint(color: string, amount: number): string {
  const channels = [1, 3, 5].map((at) => Number.parseInt(color.slice(at, at + 2), 16));
  return `#${channels.map((channel) => Math.round(channel + (255 - channel) * amount).toString(16).padStart(2, '0')).join('')}`;
}
