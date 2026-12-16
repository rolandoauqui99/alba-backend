/** Unit-independent numbers; force, length and stress=force/area must be consistent. */
export type ElementKind = "column" | "solera" | "lintel";
export type CheckStatus =
  "PASS" | "FAIL" | "NOT_APPLICABLE" | "NOT_EVALUATED" | "UNSUPPORTED";
export interface Citation {
  readonly code: "E.070" | "E.060" | "Geometry" | "Project";
  readonly edition: string;
  readonly clause: string;
}
export interface VerificationCheck {
  readonly id: string;
  readonly description: string;
  readonly demand: number | null;
  readonly capacity: number | null;
  readonly ratio: number | null;
  readonly status: CheckStatus;
  readonly mandatory: boolean;
  readonly caseId: string | null;
  readonly reference: Citation;
  readonly message: string;
}
export interface VerificationReport {
  readonly status: "VERIFIED" | "REJECTED" | "INCOMPLETE";
  readonly checks: readonly VerificationCheck[];
  readonly governing: readonly string[];
}
export interface DesignElement {
  readonly id: string;
  readonly kind: ElementKind;
  readonly wallId: string;
  readonly levelId: string;
  readonly length: number;
  readonly wallThickness: number;
  readonly slabThickness: number;
}
export interface DemandPoint {
  readonly caseId: string;
  readonly sourceRecordId?: string;
  readonly station: number;
  readonly tension: number;
  readonly compression: number;
  readonly shear: number;
  readonly moment: number;
  readonly axial: number;
  readonly torsion: number;
  /**
   * Of the shear, the part the gravity loads give in a combination with earthquake: what capacity design adds to the
   * shear of the end moments. Unset where there is no earthquake in the combination.
   */
  readonly gravityShear?: number;
}
export interface DemandOrigin {
  readonly engine: string;
  readonly modelId: string;
  readonly modelRevision: string;
  readonly analysisRevision: string;
  readonly representation:
    "signed-local" | "wall-magnitudes" | "design-actions";
  readonly sourceIds: readonly string[];
  readonly procedure: string;
}
export interface DesignDemandSet {
  readonly element: DesignElement;
  readonly signConvention: "compression-positive;M-positive-bottom-tension";
  readonly coordinateSystem: "element-local";
  readonly points: readonly DemandPoint[];
  readonly origin: DemandOrigin;
  readonly regime: "cracked" | "uncracked" | "ordinary-lintel";
}
export interface DesignMaterials {
  readonly concrete: { readonly fc: number; readonly normalWeight: boolean };
  readonly steel: {
    readonly fy: number;
    readonly fyt: number;
    readonly es: number;
  };
}
export interface RectangularSection {
  readonly width: number;
  readonly depth: number;
}
/** A rectangle placed in the frame of a section: its centre, and its sizes along x (width) and y (depth). */
export interface SectionPart {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly depth: number;
}
/**
 * A rectangle, or one cast in one piece with others that overlap it, an L, a T or a cross: the section is their union,
 * and each rectangle is enclosed by a closed hoop of its own. Width and depth are the element's own rectangle, centred
 * on the origin; the joined ones are placed around it.
 */
export interface SectionShape extends RectangularSection {
  readonly joined?: readonly SectionPart[];
}
export interface SectionCandidate extends SectionShape {
  readonly id: string;
}
export interface AnchorageContext {
  readonly startAvailable: number;
  readonly endAvailable: number;
  readonly startJointLength: number;
  readonly endJointLength: number;
  readonly footingEmbedment: number;
  readonly lapSplices: boolean;
  readonly topCast: boolean;
  readonly epoxyCoated: boolean;
}
export interface DesignContext {
  readonly cover: number;
  /** Where the concrete is: inside, plastered over; out in the weather; against the soil; or in a fair-faced wall, left unplastered. */
  readonly exposure: "interior" | "weather" | "cast-against-soil" | "fair-faced";
  readonly aggregateSize: number;
  readonly transverseWall: boolean;
  readonly wallBraced: boolean;
  readonly friction: "untreated" | "roughened";
  readonly anchorage: AnchorageContext;
  readonly effectiveDepth: number;
  readonly lintelSupport:
    "simple" | "one-continuous" | "both-continuous" | "cantilever";
  readonly lintelRole: "secondary" | "seismic-coupling";
  readonly deflectionSensitive: boolean;
  readonly story: number;
  readonly totalStories: number;
  readonly buildingHeight: number;
}
export interface DesignInput {
  readonly demands: DesignDemandSet;
  readonly materials: DesignMaterials;
  readonly context: DesignContext;
}
/** Section-level transverse requirements, independent of a commercial hoop diameter. */
export interface TransverseRequirements {
  readonly minimumDiameter: number;
  readonly endLength: number;
  readonly maximumEndSpacing: number;
  readonly maximumMiddleSpacing: number;
  readonly minimumAvPerSpacing: number;
  readonly firstOffset: number;
  readonly reference: Citation;
}
export interface DesignRequirements {
  readonly elementId: string;
  readonly section: SectionCandidate;
  readonly effectiveDepth: number;
  readonly requiredTotalSteel: number | null;
  readonly requiredTopSteel: number | null;
  readonly requiredBottomSteel: number | null;
  readonly transverse: TransverseRequirements | null;
  readonly minimumConcreteArea: number;
  readonly checks: readonly VerificationCheck[];
  readonly cases: readonly {
    readonly caseId: string;
    readonly totalSteel: number | null;
    readonly topSteel: number | null;
    readonly bottomSteel: number | null;
  }[];
  readonly references: readonly Citation[];
  readonly scope: readonly string[];
}
export interface ReinforcementBar {
  readonly id: string;
  readonly diameter: number;
  readonly area: number;
  readonly effectiveDiameter?: number;
  readonly longitudinal: boolean;
  readonly transverse: boolean;
  readonly available: boolean;
  readonly preference: number;
  readonly massPerLength?: number;
}
export interface ReinforcementCatalog {
  readonly id: string;
  readonly revision: string;
  readonly bars: readonly ReinforcementBar[];
}
export interface PlacedBar {
  readonly catalogId: string;
  readonly diameter: number;
  readonly effectiveDiameter?: number;
  readonly area: number;
  readonly x: number;
  readonly y: number;
  readonly face: "top" | "bottom" | "left" | "right";
  /** The rectangle whose hoop it is laid in, its face counted from that rectangle: 1 the first joined; unset, the own. */
  readonly part?: number;
  readonly startExtension: number;
  readonly endExtension: number;
}
export interface StirrupZone {
  readonly id: string;
  readonly from: number;
  readonly to: number;
  readonly spacing: number;
}
export interface ReinforcementLayout {
  readonly id: string;
  readonly bars: readonly PlacedBar[];
  /** The perimeter cage it was laid out from, as the engineer would set it; unset for a beam's faces. */
  readonly specification?: CageSpecification;
  readonly stirrup: {
    readonly catalogId: string;
    readonly diameter: number;
    readonly effectiveDiameter?: number;
    readonly area: number;
    readonly legs: 2;
    readonly hookDegrees: 135;
    readonly hookTail: number;
    readonly bendInsideDiameter: number;
    readonly centerline: readonly {
      readonly x: number;
      readonly y: number;
    }[];
    /** The closed hoop of each joined rectangle, in their order, set at the same stations. */
    readonly joined?: readonly (readonly {
      readonly x: number;
      readonly y: number;
    }[])[];
    readonly positions: readonly number[];
    readonly zones: readonly StirrupZone[];
    readonly startJointPositions: readonly number[];
    readonly endJointPositions: readonly number[];
    readonly footingPositions: readonly number[];
  };
}
/**
 * A single-layer perimeter cage chosen by the engineer, as the search would build it: one catalogue bar, how many on
 * the faces along the width and along the depth (corners counted on both), and one hoop with its end and middle spacing.
 */
export interface CageSpecification {
  readonly bar: string;
  readonly widthBars: number;
  readonly depthBars: number;
  readonly tie: string;
  readonly endSpacing: number;
  readonly middleSpacing: number;
  /** For a joined section, the bars on the faces of each joined rectangle, counted as for the own one. */
  readonly joined?: readonly { readonly widthBars: number; readonly depthBars: number }[];
}
export type SectionSearch =
  | { readonly mode: "fixed"; readonly section: SectionShape }
  | { readonly mode: "list"; readonly sections: readonly RectangularSection[] }
  | {
      readonly mode: "grid";
      readonly width: {
        readonly min: number;
        readonly max: number;
        readonly step: number;
      };
      readonly depth: {
        readonly min: number;
        readonly max: number;
        readonly step: number;
      };
    };
export interface DesignConstraints {
  readonly sections: SectionSearch;
  readonly faceCounts: readonly number[];
  readonly spacingOptions: readonly number[];
  readonly maxBars: number;
  readonly maxSteelRatio: number;
  readonly maxCandidates: number;
  readonly maxSections: number;
  readonly maxAlternatives: number;
}
export type Preference =
  | "steel-area"
  | "bar-count"
  | "section-area"
  | "diameter-variety"
  | "congestion"
  | "catalog-preference"
  /** The thinner hoop first: the one bent most easily on site, at whatever spacing it holds. */
  | "hoop-diameter";
export interface DesignPreferences {
  readonly priorities: readonly Preference[];
}
export interface DesignConfiguration extends DesignInput {
  readonly schema: "masonry-design/2";
  readonly constraints: DesignConstraints;
  readonly catalog: ReinforcementCatalog;
  readonly preferences: DesignPreferences;
}
export interface DesignSolution {
  readonly id: string;
  readonly section: SectionCandidate;
  readonly reinforcement: ReinforcementLayout;
  readonly demands: DesignDemandSet;
  readonly materials: DesignMaterials;
  readonly context: DesignContext;
  readonly verification: VerificationReport;
  readonly score: readonly number[];
  readonly configurationRevision: string;
  readonly catalogRevision: string;
  readonly validity: "VERIFIED" | "REJECTED" | "INCOMPLETE";
}
export interface DesignWorkflowResult {
  readonly status: "COMPLETED" | "LIMIT_REACHED" | "CANCELLED" | "NO_SOLUTION";
  readonly alternatives: readonly DesignSolution[];
  readonly explored: number;
  readonly sectionsExplored: number;
  readonly exhaustive: boolean;
  readonly diagnostics: readonly string[];
  readonly rejectedChecks: Readonly<Record<string, number>>;
  readonly incompleteCandidates: number;
  readonly ranking: readonly Preference[];
}
export interface WorkflowControl {
  readonly signal?: AbortSignal;
  readonly onProgress?: (progress: { explored: number; valid: number }) => void;
}
export interface WallResponse {
  readonly caseId: string;
  readonly shear: number;
  readonly moment: number;
  readonly firstElasticShear: number;
}
export interface WallDemandContext {
  readonly analysisLevel: "moderate" | "severe";
  readonly story: number;
  readonly position: "edge" | "interior";
  readonly wallLength: number;
  readonly largestPanel: number;
  readonly columnCount: number;
  readonly vmCurrent: number;
  readonly vmFirst: number;
  /** Whether the wall is cracked, when the shear check of the building already decided it; unset, the rules decide. */
  readonly cracked?: boolean;
  readonly gravity: {
    readonly direct: number;
    readonly leftPanel: number;
    readonly rightPanel: number;
    readonly transverseTributary: number;
  };
}
