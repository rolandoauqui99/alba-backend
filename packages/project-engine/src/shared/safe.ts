/**
 * The foundation as CSI SAFE takes it, apart from any API or program version: what the export puts there and nothing
 * of how. In kN and metres, the model's own units, which SAFE is set to before anything goes in; plan coordinates, Z up,
 * everything at Z = 0, the plane SAFE works the foundation in.
 */
export interface SafePoint { x: number; y: number }

/** A concrete: its f'c and modulus in kPa, its unit weight in kN/m³. */
export interface SafeConcrete { name: string; strength: number; modulus: number; poisson: number; thermal: number; unitWeight: number }

/** The footings: one slab section on the soil, each ring of the plan an area with the holes it closes as openings. */
export interface SafeFooting {
  section: string; material: string; thickness: number;
  areas: readonly { name: string; outline: readonly SafePoint[]; holes: readonly { name: string; outline: readonly SafePoint[] }[] }[];
}

/** The soil under the footings: a spring per unit area, the modulus of subgrade reaction ks in kN/m³. */
export interface SafeSoil { name: string; subgradeModulus: number }

/** A rectangular frame section: depth and width in metres. */
export interface SafeSection { name: string; material: string; depth: number; width: number }

/** A beam on the footing: the sobrecimiento of a wall, or a foundation beam. */
export interface SafeFrame { name: string; role: 'plinth' | 'beam'; section: string; start: SafePoint; end: SafePoint }

export type SafePatternKind = 'dead' | 'live' | 'seismic';
/** A load pattern, its own load case with it; the dead one carries the self weight. */
export interface SafePattern { name: string; kind: SafePatternKind; selfWeight: number }

/** A load along a frame, downward, from its start to its end in kN/m: a wall's load as it reaches its sobrecimiento. */
export interface SafeFrameLoad { frame: string; pattern: string; start: number; end: number }
/** A load on an area, downward, in kPa: the fill over the footing. */
export interface SafeAreaLoad { area: string; pattern: string; value: number }

/**
 * A linear combination of the patterns' cases: the factored ones of E.060 9.2 the design takes, and the service ones the
 * soil pressures are checked with (E.050 and E.060 15.2).
 */
export interface SafeCombination { name: string; purpose: 'strength' | 'service'; factors: readonly { pattern: string; factor: number }[] }

/** What an export left in SAFE: its version, and how many footings, frames and combinations it built. */
export interface SafeExportResult { version: string; areas: number; frames: number; combinations: number }

export interface SafeFoundationModel {
  concretes: readonly SafeConcrete[];
  soil: SafeSoil;
  footing: SafeFooting;
  sections: readonly SafeSection[];
  frames: readonly SafeFrame[];
  patterns: readonly SafePattern[];
  frameLoads: readonly SafeFrameLoad[];
  areaLoads: readonly SafeAreaLoad[];
  combinations: readonly SafeCombination[];
}
