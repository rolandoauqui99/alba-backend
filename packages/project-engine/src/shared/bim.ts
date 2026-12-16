/**
 * The building as a BIM model reads it, apart from any BIM program: levels, grids and the physical elements of each
 * storey with their sizes. Metres, project coordinates, z up from the base of the building. Every storey stands
 * between the level below it (the base, for the first) and its own, at its top, where its slab is.
 */
export interface Point2 { x: number; y: number }
export interface Point3 { x: number; y: number; z: number }
export interface BimLevel { id: string; name: string; elevation: number }
export interface BimGrid { name: string; start: Point2; end: Point2 }
export type BimMaterial = 'masonry' | 'concrete' | 'steel';
/** A hole through a wall, a door or a window: from one point of its axis to another, between heights above its base. */
/**
 * What an element is, for whoever takes the model on to schedule it or price it: its kind, the item of the bill of
 * quantities it goes in and that item's code, the code its design gives it, how its design came out, and its concrete's f'c and its steel's
 * fy, in the model's units, where it has them.
 */
export interface BimData {
  element: string; item: string; itemCode?: string; code?: string; status?: string; concrete?: number; steel?: number;
  /** The storey it is built in, as the metering gives it: the name of its level. */
  storey?: string;
  /** An aligerado's blocks, net: as many as its item's part for them counts (OE.2.3.9.2.4). */
  blocks?: number;
  /** A set of bars' steel as the metering weighs it, every bar of it: kg. */
  weight?: number;
  /** An aligerado's height, ribs and topping, and the volume of one block: what its concrete is measured by, as if solid less its blocks. */
  ribbed?: { height: number; blockVolume: number };
}
export interface BimWallOpening { start: Point2; end: Point2; bottom: number; top: number }
/**
 * What a finish is as the Norma Técnica de Metrados measures it: the plaster of walls, columns and beams (OE.3.2), the
 * plaster of ceilings (OE.3.3), the subfloor (OE.3.4.1), the ground slab (OE.2.2.9) or the paint (OE.3.11).
 */
export type BimFinishKind = 'plaster' | 'ceiling' | 'subfloor' | 'groundSlab' | 'paint';
/** A finish done on an element: its name, what it is and how thick, m; each one a partida of its own. */
export interface BimFinish { id: string; name: string; kind: BimFinishKind; thickness?: number }
/**
 * A wall along its axis, standing on a level, as thick and tall as it is built, with its openings. A window sill is one
 * too: built with the walls beside it (`structural`), or isolated from them by joints and not part of the structure; its
 * comment says which.
 */
export interface BimWall { id: string; name: string; base: string; start: Point2; end: Point2; thickness: number; height: number; material: BimMaterial; openings?: readonly BimWallOpening[]; role?: 'sobrecimiento' | 'alfeizar'; structural?: boolean; comment?: string; data?: BimData; /** The clear cover its reinforcement was designed with, to the outermost bar, metres; none where it has none designed. */ cover?: number; /** The finishes of each face, on the left and on the right of it as it runs; a face without, not defined. */ finishes?: { left?: readonly BimFinish[]; right?: readonly BimFinish[] }; }
/** A column at its centre, from one level to another; its size along x and along y of the plan. */
export interface BimColumn { id: string; name: string; base: string; top: string; at: Point2; size: { x: number; y: number }; role: 'confinement' | 'frame'; data?: BimData; /** The clear cover its reinforcement was designed with, to the outermost bar, metres; none where it has none designed. */ cover?: number; /** Its finishes; none said, not defined. */ finishes?: readonly BimFinish[]; }
/** A beam between two points of the plan, hung from a level with its top at z; its width and depth. */
export interface BimBeam { id: string; name: string; level: string; start: Point2; end: Point2; top: number; width: number; depth: number; role: 'solera' | 'dintel' | 'viga' | 'cimentacion' | 'vigueta'; data?: BimData; /** The clear cover its reinforcement was designed with, to the outermost bar, metres; none where it has none designed. */ cover?: number; /** Its finishes; none said, not defined. */ finishes?: readonly BimFinish[]; }
/** A slab panel at a level, its top there: its outline, its holes and its thickness. */
export interface BimFloor { id: string; name: string; level: string; outline: readonly Point2[]; holes: readonly (readonly Point2[])[]; thickness: number; data?: BimData; /** The clear cover its reinforcement was designed with, to the outermost bar, metres; none where it has none designed. */ cover?: number; }
/** A bar size: its name, its diameter and the inside diameters it is bent round, as a bar and as a stirrup or tie. */
export interface BimBarType { name: string; diameter: number; bend: number; tieBend: number }
/**
 * Reinforcement in an element: bars of one size along a path, the corners of its centreline in one plane, bent round
 * the bend of its size; a hook at each end, turned into the loop of a closed one; set out along the plane's normal.
 */
export interface BimRebar {
  id: string;
  /** What holds it: a column, a beam, a wall (a sobrecimiento), a footing or a floor (a slab). */
  host: { kind: 'column' | 'beam' | 'wall' | 'footing' | 'floor'; id: string };
  style: 'bar' | 'tie';
  bar: string;
  path: readonly Point3[];
  normal: Point3;
  /** Its bend in degrees and the straight tail past it. */
  hooks?: { angle: number; tail: number };
  /** As many as this, each the spacing on from the one before; one when not said. */
  repeat?: { count: number; spacing: number };
  /** What it is, for its schedule. */
  data?: BimData;
}
/**
 * The ground the foundation is dug into: the elevation of the natural ground; the blinding laid at the bottom of the
 * excavation, as thick as it is, where there is one; how much the soil dug out swells, where it is given.
 */
export interface BimSite { ground: number; blinding?: number; swell?: number }
export interface BimModel {
  levels: readonly BimLevel[];
  /** Where there is a foundation: the ground it is dug into. */
  site?: BimSite;
  grids: readonly BimGrid[];
  walls: readonly BimWall[];
  columns: readonly BimColumn[];
  beams: readonly BimBeam[];
  floors: readonly BimFloor[];
  /** The footings under the walls, as one where they meet: each with its top at its level. */
  footings: readonly BimFloor[];
  barTypes: readonly BimBarType[];
  rebars: readonly BimRebar[];
  /** What is done over each face of a wall with a finish, and in each room; one not said, not defined. */
  finishes?: { overWalls?: readonly BimFinish[]; rooms?: readonly BimFinish[] };
  /** What the model leaves out, and why: never drawn otherwise than the project has it. */
  skipped: readonly { name: string; reason: string }[];
}

/** A type of the Revit project that the export may use: its reference, name and family. */
export interface RevitTypeOption { ref: { documentId: string; uniqueId: string; id: string }; name: string; family: string }
/** What the open Revit project offers to export into. */
export interface RevitCatalog { document: string; wallTypes: readonly RevitTypeOption[]; floorTypes: readonly RevitTypeOption[]; columnTypes: readonly RevitTypeOption[]; beamTypes: readonly RevitTypeOption[]; foundationTypes: readonly RevitTypeOption[] }
/**
 * The types each element is made from, and the type parameters that hold a section's width and depth. The export
 * copies them: one wall and floor type per thickness, one column and beam type per section.
 */
export interface RevitChoice {
  wallType: RevitTypeOption['ref']; floorType: RevitTypeOption['ref']; columnType: RevitTypeOption['ref']; beamType: RevitTypeOption['ref']; width: string; depth: string;
  /** A foundation slab type the footings are copied from: needed only when the model has footings. */
  foundationType?: RevitTypeOption['ref'];
  /** Where the column and beam families chosen keep their structural material, to be given concrete: on the type or on each element. */
  materialOn?: { column: 'type' | 'instance'; beam: 'type' | 'instance' };
}
/** A warning Revit gave as it built the model, and how many elements it gave it for. */
/** DEPURACIÓN, provisional: `elements`, the keys of the first elements warned of, to find them. */
export interface RevitWarning { message: string; count: number; elements?: readonly string[] }
/** What an export did in the project: what it created, updated, found as it had left it and took away, and what Revit warned of. */
export interface RevitExportResult { document: string; created: number; updated: number; kept: number; removed: number; warnings: readonly RevitWarning[] }
