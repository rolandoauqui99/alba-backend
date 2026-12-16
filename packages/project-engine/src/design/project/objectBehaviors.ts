import type { RectangleMeasure } from '@app-alba/analysis-core/geometry/ProjectGeometry';
import type { Fits, FixedSide } from './objectEditing.js';

type Sides = readonly [FixedSide, string][];

export interface Dimension { label: string; symbol: string }

/** How a new object of a type is drawn. Sizes in metres. */
export type Creation = { icon: string; prefix: string; size: number; sizeFrom?: string } & (
  /** Two clicks; the direction drawn decides its role. */
  | { method: 'segment'; role(direction: 'x' | 'y'): string; /** Each piece goes on from where the last one ended, as a polyline, until Enter or Esc. */ chain?: boolean }
  /** One click; a block of the given side. */
  | { method: 'point'; role: string }
  | { method: 'polygon'; role: string }
);

/** How one type of object is presented for editing. A type without one is not editable. */
export interface ObjectBehavior {
  title: string;
  plural: string;
  /** Whether no two objects of the type can share a name. */
  uniqueName: boolean;
  fits: Fits;
  dimensions(measure: RectangleMeasure): { length: Dimension; thickness: Dimension };
  lengthSides(measure: RectangleMeasure): Sides;
  thicknessSides(measure: RectangleMeasure): Sides;
  /** A type without it cannot be drawn in the application. */
  creation?: Creation;
}

const alongX = ({ axis }: RectangleMeasure) => Math.abs(axis.x) >= Math.abs(axis.y);

/** Faces across the axis, named as seen on the plan; the normal of a vertical object points to the left. */
const faces = (measure: RectangleMeasure): Sides => alongX(measure)
  ? [['start', 'Cara inferior'], ['end', 'Cara superior']]
  : [['end', 'Cara izquierda'], ['start', 'Cara derecha']];

/** Long and thin: its length stays the longer side and it has two ends. Its thickness always keeps one face. */
export const elongated = (title: string, plural: string, creation: Creation): ObjectBehavior => ({
  title,
  plural,
  uniqueName: true,
  fits: (length, thickness) => thickness > 0 && length > thickness,
  dimensions: () => ({ length: { label: 'Longitud', symbol: 'L' }, thickness: { label: 'Espesor', symbol: 't' } }),
  lengthSides: () => [['center', 'Centro'], ['start', 'Inicio'], ['end', 'Fin']],
  thicknessSides: faces,
  creation,
});

/** Compact: its sides are named by the plan axes and either can be the longer one. */
export const block = (title: string, plural: string, creation: Creation): ObjectBehavior => ({
  title,
  plural,
  uniqueName: false,
  fits: (length, thickness) => length > 0 && thickness > 0,
  dimensions: (measure) => {
    const [first, second] = alongX(measure) ? ['X', 'Y'] : ['Y', 'X'];
    return { length: { label: `Ancho ${first}`, symbol: first! }, thickness: { label: `Ancho ${second}`, symbol: second! } };
  },
  lengthSides: (measure) => alongX(measure)
    ? [['center', 'Centro'], ['start', 'Cara izquierda'], ['end', 'Cara derecha']]
    : [['center', 'Centro'], ['start', 'Cara inferior'], ['end', 'Cara superior']],
  thicknessSides: (measure) => [['center', 'Centro'], ...faces(measure)],
  creation,
});
