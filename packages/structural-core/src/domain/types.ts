export type AnalysisDirection = 'x' | 'y';

export interface Point2 {
  x: number;
  y: number;
}

export interface ElasticMaterial {
  /** E and G use the consistent force/area scale selected by the integration boundary. */
  elasticModulus: number;
  shearModulus: number;
  /** Specific weight (force/volume), distinct from mass density. */
  weightPerVolume?: number;
  poissonRatio?: number;
  thermalCoefficient?: number;
  /** Concrete strength (force/area). Required by concrete integration adapters. */
  compressiveStrength?: number;
}

export interface WideColumnWallInput {
  id: string;
  /** Fused/transformed section used to calculate A, I, centroid and shear area. */
  sectionPolygon: readonly Point2[];
  /** Original wall footprint: lintel faces, display dimensions and gross shear area L*t. */
  physicalPolygon?: readonly Point2[];
  material: ElasticMaterial;
}

export interface LintelInput {
  id: string;
  levelId: string;
  wallAId: string;
  wallBId: string;
  width: number;
  depth: number;
  material: ElasticMaterial;
}

export interface WideColumnSection {
  wallId: string;
  direction: AnalysisDirection;
  area: number;
  bendingInertia: number;
  shearCorrection: number;
  effectiveShearArea: number;
  /** Directional A*k values from @rolandoauqui99/geometry-ts; independent of the selected analysis-area policy. */
  effectiveShearAreas?: { x: number; y: number };
  /** Selected in-plane analysis area; otherwise use effectiveShearArea. */
  analysisShearArea?: number;
  /** Inertia of the section about its other axis. */
  weakAxisInertia?: number;
  /** Selected values for the other axis; otherwise the in-plane ones times the stiffness ratio. */
  analysisWeakAxis?: { inertia: number; shearArea: number };
  /** Outline of the transformed section, for what is only calculated on demand. */
  contour?: readonly Point2[];
  /** Selected torsion constant; otherwise the in-plane inertia times the stiffness ratio. */
  analysisTorsion?: number;
  centroid: Point2;
  axisMinimum: number;
  axisMaximum: number;
  localCentroid: number;
  negativeArm: number;
  positiveArm: number;
  /** Physical AutoCAD dimensions for section display and the gross shear-area policy. */
  displayLength: number;
  displayThickness: number;
  material: ElasticMaterial;
}

export interface SpatialWallInput extends WideColumnWallInput {
  /** The storeys it occupies, from the base up; absent, all. */
  levels?: readonly string[];
  direction: AnalysisDirection;
}

export interface SpatialLintelInput extends LintelInput {
  role?: 'sill';
  equivalentSection?: SpatialFrameSection;
  /** The slab beside it that collaborates with it: its section, a T or an L, follows from it. */
  slab?: import('../geometry/LintelSlabSection.js').LintelSlabFlanges;
  /** Display only: bottom of the equivalent body relative to the floor axis. */
  displayBottomOffset?: number;
  direction: AnalysisDirection;
  /** Physical centerline endpoints at the two supporting wall faces. */
  startFace?: Point2;
  endFace?: Point2;
}

/** Local frame properties: 2 is vertical for horizontal members, as in CSI. */
export interface SpatialFrameSection { area: number; as2: number; as3: number; i22: number; i33: number; torsion: number }

/**
 * A frame member of the typical floor, repeated in every storey: a column at a plan point; a beam between two plan
 * points at each level (each end on a column point, or on a wall it names); a brace from its start at the floor
 * below to its end at the level. Section axes: 2 is the depth (a column's along `angle`), I33 bends across it.
 */
export interface SpatialFrameInput {
  id: string;
  role: 'column' | 'beam' | 'brace';
  start: Point2;
  end?: Point2;
  startWallId?: string;
  endWallId?: string;
  /** A column's local 2-axis in plan, radians from X. */
  angle?: number;
  section: SpatialFrameSection;
  material: ElasticMaterial;
  /** The storeys it occupies, contiguous; absent, all. */
  levels?: readonly string[];
}

export interface SpatialFrameMember {
  kind: 'spatial-frame';
  id: string;
  frameId: string;
  /** rigid-link: from a wall's node to a beam's end on it, the wall's rigid zone. */
  role: 'column' | 'beam' | 'brace' | 'rigid-link' | 'stair';
  levelId: string;
  startNodeId: string;
  endNodeId: string;
  section: SpatialFrameSection;
  material: ElasticMaterial;
  angle?: number;
  /** Moments released at both ends: a brace, an axial bar. */
  pinned: boolean;
}
export interface SpatialSillInput extends SpatialLintelInput { height: number; tag: string }
export interface SpatialSillFrame {
  id: string;
  role: 'sill' | 'sill-link' | 'wall-continuation';
  levelId: string;
  wallId?: string;
  startNodeId: string;
  endNodeId: string;
  material: ElasticMaterial;
  width: number;
  depth: number;
  section: SpatialFrameSection;
  /** Stiffness amplification kept separate from the unmodified section properties. */
  stiffnessFactor?: number;
  wallSection?: WideColumnSection;
  direction: AnalysisDirection;
  releaseStart?: boolean;
  releaseEnd?: boolean;
}

export interface SpatialLevelInput {
  /** Physical wall height, excluding the slab; required for external wall rigidity. */
  wallHeight?: number;
  id: string;
  elevation: number;
  centerOfMass: Point2;
  /** Seismic mass lumped at the center of mass; static analysis ignores it, modal analysis requires it. */
  mass?: SpatialLevelMass;
}

/** Diaphragm mass in model units: translational (force·time²/length) and about the vertical axis (· length²). */
export interface SpatialLevelMass {
  translational: number;
  rotational: number;
}

/** Physical solera section; stiffness is amplified only for its rigid-arm representation. */
export interface SoleraInput {
  /** Explicit physical depths by level; takes precedence over the legacy floor-wide depth. */
  depthsByLevel?:Readonly<Record<string,number>>;
  /** Omitted: inherit the physical thickness of each supporting wall. */
  width?: number;
  /** Omitted: inherit slabThickness. */
  depth?: number;
  material: ElasticMaterial;
  stiffnessFactor?: number;
}

export interface SpatialLevelLoad {
  levelId: string;
  fx: number;
  fy: number;
  /** Moment applied at the floor center of mass. */
  mz?: number;
}

export interface SpatialLoadCaseInput {
  id: string;
  levelLoads: readonly SpatialLevelLoad[];
}

/**
 * A strip of a stair, as the model takes it: its centre line from where it rests on one wall to where it rests on
 * another, point by point, each at its height in the storey as a share of it (0 its floor, 1 the next one).
 */
/**
 * What an end of a stair's strip rests on in the model: a wall, at any height of its storey; a lintel at a floor (its
 * ids, one a storey: the one at that floor carries it, as the central beam of axis A in San Bartolomé, 2006); or the
 * ground, at the base of the building.
 */
export type SpatialStairSupportInput = { wallId: string } | { lintelIds: readonly string[] } | { ground: true };
export interface SpatialStairStripInput {
  points: readonly { x: number; y: number; rise: number }[];
  start: SpatialStairSupportInput;
  end: SpatialStairSupportInput;
}
/**
 * A stair in the model, in every storey it stands in: each strip a chain of bars as wide as it and as thick as its
 * waist (San Bartolomé, 2006: 1,14 × 0,12 m), resting on its walls through links that carry no torsion; where it
 * rests between floors the wall is split there. Its weight is the metering's, in the diaphragms' masses: the bars add stiffness.
 */
export interface SpatialStairInput {
  id: string;
  levels: readonly string[];
  width: number;
  waist: number;
  material: ElasticMaterial;
  strips: readonly SpatialStairStripInput[];
}

export interface SpatialWideColumnAnalysisInput {
  /** All geometry, forces, moments and moduli must use dimensionally consistent numbers; adapters own units. */
  id: string;
  baseElevation?: number;
  walls: readonly SpatialWallInput[];
  lintels?: readonly SpatialLintelInput[];
  /** The stairs that are part of the structure. */
  stairs?: readonly SpatialStairInput[];
  sills?: readonly SpatialSillInput[];
  slabThickness?: number;
  levels: readonly SpatialLevelInput[];
  loadCases: readonly SpatialLoadCaseInput[];
  geometryTolerance?: number;
  /** Connections on the same wall side closer than this distance share a tap (m). */
  rigidArmTapTolerance?: number;
  /** Fraction of in-plane I and Av retained outside the wall plane. */
  outOfPlaneStiffnessRatio?: number;
  /** Stiffness multiplier used by explicit solera/rigid-arm frame elements. */
  rigidArmStiffnessFactor?: number;
  solera?: SoleraInput;
  /** Columns, beams and braces of frames, in the same model as the walls. */
  frames?: readonly SpatialFrameInput[];
}

export interface SpatialNode {
  id: string;
  x: number;
  y: number;
  z: number;
  role: 'wall-center' | 'rigid-arm-face' | 'diaphragm-master' | 'sill' | 'frame' | 'shell' | 'stair';
  levelId: string | 'BASE';
  wallId?: string;
}

export interface SpatialWallPierElement {
  /** Original story head when a frame is split at a sill connection or rigid zone. */
  storyEndNodeId?: string;
  /** Amplification only on the wall portion inside an upper sill (WWW-FR4). */
  stiffnessFactor?: number;
  /** Physical wall height, independent of analytical node elevations. */
  wallHeight?: number;
  kind: 'spatial-wall-pier';
  id: string;
  wallId: string;
  levelId: string;
  startNodeId: string;
  endNodeId: string;
  section: WideColumnSection;
  direction: AnalysisDirection;
  outOfPlaneStiffnessRatio: number;
}

export interface SpatialRigidSoleraArm {
  kind: 'spatial-rigid-solera-arm';
  id: string;
  wallId: string;
  lintelIds: readonly string[];
  levelId: string;
  direction: AnalysisDirection;
  centerNodeId: string;
  faceNodeId: string;
  center: Point2;
  face: Point2;
  length: number;
  width: number;
  depth: number;
  material: ElasticMaterial;
  stiffnessFactor: number;
  /**
   * Without torsional stiffness: a member arrives here across the wall, and a wall gives it no fixity out of its plane,
   * as San Bartolomé models it (I1 = 0), or the member would be built into the wall.
   */
  torsionFree?: boolean;
}

/** What a torsion-free rigid element keeps of its torsional stiffness: next to none, never zero for the solver. */
export const TORSION_FREE_FACTOR = 1e-6;

export interface SpatialLintelFrameElement {
  role?: 'sill';
  equivalentSection?: SpatialFrameSection;
  /** The slab that collaborates with it, which its equivalent section was made from. */
  slab?: import('../geometry/LintelSlabSection.js').LintelSlabFlanges;
  displayBottomOffset?: number;
  kind: 'spatial-lintel';
  id: string;
  levelId: string;
  direction: AnalysisDirection;
  startWallId: string;
  endWallId: string;
  startNodeId: string;
  endNodeId: string;
  /** Omitted when the connection coincides with the wall-centroid node. */
  startArmId?: string;
  endArmId?: string;
  /** Nodes along it, from its start, where something rests on it (a stair): the engines build it in pieces between them (lintelPieces). */
  throughNodeIds?: readonly string[];
  clearLength: number;
  width: number;
  depth: number;
  area: number;
  bendingInertia: number;
  material: ElasticMaterial;
  releases: {
    inPlaneMomentStart: boolean;
    inPlaneMomentEnd: boolean;
  };
}

/**
 * A quadrilateral of a wall modelled as a shell: its four nodes in order round it, its thickness and its material.
 * Elastic: its membrane and plate behaviour as the engine's shell gives them.
 */
export interface SpatialShellPanel {
  kind: 'spatial-shell';
  id: string;
  wallId: string;
  levelId: string;
  nodeIds: readonly [string, string, string, string];
  thickness: number;
  material: ElasticMaterial;
}

/**
 * Where a wall's actions of a storey are taken in a model of shells: across it at the foot of the storey, through the
 * nodes on that line, from the elements just above it (its panels and any frame of its edges there). Its actions are
 * those of the transformed section's centroid, as an equivalent pier has them, at the elevation of the cut.
 */
export interface SpatialWallCut {
  wallId: string;
  levelId: string;
  direction: AnalysisDirection;
  elementIds: readonly string[];
  nodeIds: readonly string[];
  centroid: { x: number; y: number; z: number };
}

/** The walls of a model as shells: their panels, and where each wall's actions of each storey are taken. */
export interface SpatialShellSystem {
  panels: readonly SpatialShellPanel[];
  cuts: readonly SpatialWallCut[];
}

export interface SpatialFloorConstraint {
  levelId: string;
  masterNodeId: string;
  constrainedNodeIds: readonly string[];
  coupledDofs: readonly ['ux', 'uy', 'rz'];
  mass?: SpatialLevelMass;
}

export interface SpatialNodalLoad {
  caseId: string;
  levelId: string;
  nodeId: string;
  fx: number;
  fy: number;
  mz: number;
}

export interface SpatialStructuralModel {
  /** Asks for a modal spectral analysis besides the static cases. */
  modalSpectral?: import('./ModalSpectral.js').ModalSpectralDefinition;
  sillFrames?: readonly SpatialSillFrame[];
  id: string;
  baseElevation: number;
  nodes: readonly SpatialNode[];
  wallPiers: readonly SpatialWallPierElement[];
  rigidArms: readonly SpatialRigidSoleraArm[];
  lintels: readonly SpatialLintelFrameElement[];
  /** Frame members; absent in a building of walls alone. */
  frames?: readonly SpatialFrameMember[];
  /** The walls as shells, instead of as equivalent piers with their rigid arms; absent, as piers. */
  shells?: SpatialShellSystem;
  floorConstraints: readonly SpatialFloorConstraint[];
  loads: readonly SpatialNodalLoad[];
  loadCaseIds: readonly string[];
  fixedNodeIds: readonly string[];
}

export interface SpatialLevelResponse {
  levelId: string;
  ux: number;
  uy: number;
  rz: number;
}

/** Design actions at the lower end of one equivalent wall pier. */
export interface WallStoryAction {
  wallId: string;
  levelId: string;
  direction: AnalysisDirection;
  /** In-plane shear magnitude. */
  shear: number;
  /** In-plane bending-moment magnitude. */
  moment: number;
  /** In-plane shear with its sign: positive where the wall carries the force of a load along +X or +Y. */
  signedShear?: number;
  /** In-plane moment with its sign: positive where that same shear, from the top, bends the wall. */
  signedMoment?: number;
  /** Axial-force magnitude. */
  axial: number;
  /** Axial force with its sign, for an engine whose responses can be combined. */
  signedAxial?: number;
  station: 'bottom';
}

export interface SpatialStaticCaseResult {
  details?: import('./DetailedAnalysisResults.js').DetailedAnalysisResults;
  /** Wall drifts of a modal case, combined mode by mode. */
  modalDrifts?: readonly { wallId: string; levelId: string; height: number; driftX: number; driftY: number }[];
  /** Storey displacements and drifts of a modal case, combined mode by mode; a static case is read from its levels. */
  storyDisplacements?: readonly import('../seismic/StoryDisplacements.js').StoryDisplacementRow[];
  caseId: string;
  appliedResultant: { fx: number; fy: number; mz: number };
  baseReaction: { fx: number; fy: number; mz: number };
  equilibriumError: number;
  converged: boolean;
  levels: readonly SpatialLevelResponse[];
  wallActions: readonly WallStoryAction[];
  /** Every element's end forces, where the engine gives them: signed in a static case, magnitudes in a modal one. */
  elementForces?: readonly import('../results/ElementForces.js').ElementEndForces[];
}

export interface SpatialStaticAnalysisResult {
  /** Present when the model asked for it; the cases above remain the static ones. */
  modal?: import('./ModalSpectral.js').ModalSpectralResult;
  engine: 'opensees' | 'etabs' | 'sap2000' | 'robot' | 'simplified';
  modelId: string;
  cases: readonly SpatialStaticCaseResult[];
  diagnostics: readonly string[];
}

export type ComparedWallQuantity = 'shear' | 'moment' | 'axial';

export interface WallActionComparison {
  caseId: string;
  wallId: string;
  levelId: string;
  quantity: ComparedWallQuantity;
  openSees: number;
  etabs: number;
  absoluteDifference: number;
  relativeDifference: number;
  withinTolerance: boolean;
}

export interface StructuralEngineComparison {
  modelId: string;
  relativeTolerance: number;
  absoluteTolerance: number;
  wallActions: readonly WallActionComparison[];
  maximumRelativeDifference: number;
  allWithinTolerance: boolean;
  diagnostics: readonly string[];
}
/** Effective elastic properties and local axes, in the consistent numerical model. */
export interface FrameMechanicalProperties extends SpatialFrameSection {
  material: ElasticMaterial;
  /** Unit local axes 1,2,3 expressed in global XYZ. */
  localAxes?: readonly (readonly [number, number, number])[];
}
