/**
 * What a single-family house is generated with: the values of the RNE in force, each with where it is written, and
 * the design criteria the norm leaves to the designer, which the engineer may change. In metres.
 *
 * A.020 Vivienda (RM 188-2021-VIVIENDA) and A.010 Condiciones generales de diseño (RM 191-2021-VIVIENDA), the
 * separatas of El Peruano kept in Documents\RNE-PERU.
 */
export const HOUSE_NORMS = {
  /** A.020 9.1: clear height from finished floor to ceiling, no less than 2.30 m. */
  clearHeight: 2.3,
  /** A.020 11.4 a), Cuadro 03: light well of a single-family house, for bedrooms, living and dining rooms. */
  lightWell: 2.0,
  /** A.020 11.4 a), Cuadro 03: light well for kitchens and roofed service yards. */
  kitchenLightWell: 1.8,
  /** A.020 12.2 a): doors 2.10 m high; b), Cuadro 06: their least widths. */
  doorHeight: 2.1,
  doors: { main: 0.9, room: 0.8, bath: 0.7 },
  /** A.020 12.4: windows of 10 % of the floor of the room they serve, at least; 12.5 c): sills of 1.00 m. */
  windowShare: 0.1,
  sill: 1.0,
  /** A.020 13, Cuadro 07: passages inside a dwelling, 0.90 m between the walls. */
  passage: 0.9,
  /** A.020 15.1 a): stairs inside a dwelling, 0.90 m between the walls that form them. */
  stairWidth: 0.9,
  /** A.010 23.2: treads of 0.25 m or more in housing, risers of 0.18 m at most, 17 treads at most between landings. */
  tread: 0.25,
  riser: 0.18,
  treadsPerFlight: 17,
} as const;

/**
 * The criteria the norm leaves to the design (A.020 10.1-10.3: spaces as large as their furniture and its use ask):
 * the least clear side of each room, its preferred clear depth along the lot and the widest a room is taken, so that
 * its walls and slab span reasonably. Editable.
 */
export interface HouseCriteria {
  /** Least clear side and preferred clear depth, by kind of room. */
  rooms: Readonly<Record<RoomKind, { least: number; preferred: number }>>;
  /** The deepest a room band is taken, clear: spans of walls and slabs. */
  deepest: number;
  /** A bathroom's least clear width (toilet, washbasin and shower in a row). */
  bathWidth: number;
}
export type RoomKind = 'living' | 'dining' | 'livingDining' | 'kitchen' | 'bedroom' | 'master' | 'family' | 'study';
export const DEFAULT_CRITERIA: HouseCriteria = {
  rooms: {
    living: { least: 2.7, preferred: 3.6 }, dining: { least: 2.7, preferred: 3.0 }, livingDining: { least: 3.0, preferred: 4.5 },
    kitchen: { least: 2.4, preferred: 2.8 }, bedroom: { least: 2.6, preferred: 3.0 }, master: { least: 2.9, preferred: 3.5 },
    family: { least: 2.4, preferred: 2.8 }, study: { least: 2.4, preferred: 2.7 },
  },
  deepest: 4.5,
  bathWidth: 1.5,
};

export const ROOM_NAMES: Readonly<Record<RoomKind, string>> = {
  living: 'Sala', dining: 'Comedor', livingDining: 'Sala-comedor', kitchen: 'Cocina', bedroom: 'Dormitorio', master: 'Dormitorio principal',
  family: 'Estar', study: 'Estudio',
};

/** A straight flight up one storey: its risers (A.010 23.2 c), its treads and its run along the floor. */
export function flight(storey: number): { risers: number; treads: number; run: number } {
  const risers = Math.ceil(storey / HOUSE_NORMS.riser - 1e-9), treads = risers - 1;
  return { risers, treads, run: treads * HOUSE_NORMS.tread };
}
