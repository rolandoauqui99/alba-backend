/**
 * The items of the Norma Técnica «Metrados para Obras de Edificación y Habilitaciones Urbanas» (R.D. N° 073-2010-
 * VIVIENDA/VMCS-DNC, the text the SPIJ keeps), of obligatory use in the expedientes técnicos (its section 3), that the
 * elements of a confined masonry building go in: their codes, names and units as the norm prints them. Each item of
 * concrete has its parts for the concrete, the formwork and the steel where the norm gives them; the ribbed slab, its
 * blocks too. Data only: which element goes in which item is the caller's.
 */

export type MeteringUnit = 'm3' | 'm2' | 'm' | 'kg' | 'und';
export interface MeteringItem { readonly code: string; readonly name: string; readonly unit: MeteringUnit }
export interface MeteringGroup {
  readonly code: string; readonly name: string;
  /** Measured as a whole, where the norm gives it no parts. */
  readonly unit?: MeteringUnit;
  readonly concrete?: MeteringItem; readonly formwork?: MeteringItem; readonly steel?: MeteringItem;
  /** The blocks of a ribbed slab. */
  readonly blocks?: MeteringItem;
}

export const METRADOS_2010_NORM = 'Norma Técnica Metrados para Obras de Edificación y Habilitaciones Urbanas (R.D. N° 073-2010-VIVIENDA/VMCS-DNC)';

const concrete = (code: string, name: string, parts: { steel?: boolean; formwork?: boolean; blocks?: boolean } = {}): MeteringGroup => ({
  code, name,
  concrete: { code: `${code}.1`, name: 'PARA EL CONCRETO', unit: 'm3' },
  ...(parts.formwork === false ? {} : { formwork: { code: `${code}.2`, name: 'PARA EL ENCOFRADO Y DESENCOFRADO', unit: 'm2' } }),
  ...(parts.steel === false ? {} : { steel: { code: `${code}.3`, name: 'PARA LA ARMADURA DE ACERO', unit: 'kg' } }),
  ...(parts.blocks ? { blocks: { code: `${code}.4`, name: 'PARA LADRILLOS, BLOQUES HUECOS O ELEMENTOS LIVIANOS', unit: 'und' } } : {}),
});

/** The items, by what they are of. */
export const METRADOS_2010 = {
  /** OE.2.2 Obras de concreto simple. */
  /**
   * OE.2.1.2: largo × ancho × altura, la altura del fondo de cimentación al nivel del terreno. The norm prints the code of
   * the simple excavations as OE.2.1.2.1, as it does the massive ones before them; they are the second, OE.2.1.2.2.
   */
  simpleExcavation: { code: 'OE.2.1.2.2', name: 'EXCAVACIONES SIMPLES', unit: 'm3' } as MeteringGroup,
  /** OE.2.1.4.1: in foundations, what was dug less the concrete of the foundation in it. */
  ownFill: { code: 'OE.2.1.4.1', name: 'RELLENO CON MATERIAL PROPIO', unit: 'm3' } as MeteringGroup,
  /** OE.2.1.5: «el área efectiva por cortar o rellenar comprendida entre los elementos de fundación». */
  interiorLevelling: { code: 'OE.2.1.5', name: 'NIVELACIÓN INTERIOR Y APISONADO', unit: 'm2' } as MeteringGroup,
  /** OE.2.1.6: what was dug less what fills it back, by the swell of the soil. */
  surplusDisposal: { code: 'OE.2.1.6', name: 'ELIMINACIÓN DE MATERIAL EXCEDENTE', unit: 'm3' } as MeteringGroup,
  plainStripFootings: { code: 'OE.2.2.1', name: 'CIMIENTOS CORRIDOS', unit: 'm3' } as MeteringGroup,
  /** OE.2.2.3: the area of the blinding, to 5 cm past the vertical faces of what stands on it. */
  blinding: { code: 'OE.2.2.3', name: 'SOLADOS', unit: 'm2' } as MeteringGroup,
  /** OE.2.2.9: «la superficie comprendida entre las caras interiores de muros o sobrecimientos sin revestir». */
  groundSlab: { code: 'OE.2.2.9', name: 'FALSOPISO', unit: 'm2' } as MeteringGroup,
  plainPlinths: concrete('OE.2.2.6', 'SOBRECIMIENTOS', { steel: false }),
  /** OE.2.3 Obras de concreto armado. */
  reinforcedFootings: concrete('OE.2.3.1', 'CIMIENTOS REFORZADOS'),
  foundationBeams: concrete('OE.2.3.3', 'VIGAS DE CIMENTACIÓN'),
  reinforcedPlinths: concrete('OE.2.3.5', 'SOBRECIMIENTOS REFORZADOS'),
  concreteWalls: concrete('OE.2.3.6.2', 'MUROS DE CONCRETO, TABIQUES DE CONCRETO Y PLACAS'),
  columns: concrete('OE.2.3.7', 'COLUMNAS'),
  /** «Comprende las vigas principales, vigas secundarias, vigas de amarre y dinteles». */
  beams: concrete('OE.2.3.8', 'VIGAS'),
  solidSlabs: concrete('OE.2.3.9.1', 'LOSAS MACIZAS'),
  ribbedSlabs: concrete('OE.2.3.9.2', 'LOSAS ALIGERADAS CONVENCIONALES', { blocks: true }),
  /** OE.3.1 Muros y tabiques de albañilería: m², net of the openings of doors and windows. */
  confinedMasonry: { code: 'OE.3.1.9', name: 'MUROS DE ALBAÑILERÍA CONFINADA', unit: 'm2' } as MeteringGroup,
  /** OE.3.2.2 and OE.3.2.3: «las áreas netas a vestir o revocar… se descontarán los vanos»; the outside apart, from a scaffold. */
  interiorPlaster: { code: 'OE.3.2.2', name: 'TARRAJEO EN INTERIORES', unit: 'm2' } as MeteringGroup,
  exteriorPlaster: { code: 'OE.3.2.3', name: 'TARRAJEO EN EXTERIORES', unit: 'm2' } as MeteringGroup,
  /** OE.3.2.5: «el área efectivamente tarrajeada por columnas». */
  columnPlaster: { code: 'OE.3.2.5', name: 'TARRAJEO EN COLUMNAS', unit: 'm2' } as MeteringGroup,
  /** OE.3.2.6: «la superficie por vestir de la viga, es la que queda visible bajo la losa». */
  beamPlaster: { code: 'OE.3.2.6', name: 'TARRAJEO EN VIGAS', unit: 'm2' } as MeteringGroup,
  /** OE.3.2.7: walls of concrete, as OE.3.2.1: their net area. */
  concreteWallPlaster: { code: 'OE.3.2.7', name: 'TARRAJEO DE MUROS DE CONCRETO', unit: 'm2' } as MeteringGroup,
  /** OE.3.2.11: the length of the perimeter of each opening, as wide as its wall is thick. */
  reveals: { code: 'OE.3.2.11', name: 'VESTIDURAS DE DERRAMES', unit: 'm' } as MeteringGroup,
  /** OE.3.3.3: «el área neta comprendida entre las caras laterales sin revestir de las paredes o vigas que la limitan». */
  ceilingPlaster: { code: 'OE.3.3.3', name: 'CIELORRASO CON MEZCLA', unit: 'm2' } as MeteringGroup,
  /** OE.3.4.1: «el área comprendida entre los muros sin revestir»; columns and holes under 0.25 m² not taken out. */
  subfloor: { code: 'OE.3.4.1', name: 'CONTRAPISOS', unit: 'm2' } as MeteringGroup,
  /** OE.3.11.1: «las áreas netas a pintarse… concordante con revoque y enlucidos». */
  paint: { code: 'OE.3.11.1', name: 'PINTURA DE CIELOS RASOS, VIGAS, COLUMNAS Y PAREDES', unit: 'm2' } as MeteringGroup,
} as const satisfies Record<string, MeteringGroup>;
export type MeteringGroupId = keyof typeof METRADOS_2010;
