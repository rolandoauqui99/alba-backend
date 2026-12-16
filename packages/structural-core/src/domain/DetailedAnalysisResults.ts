export interface SixForces { fx: number; fy: number; fz: number; mx: number; my: number; mz: number }
export interface NodeDisplacement {
  nodeId: string; etabsName: string; levelId: string; wallId: string; role: string;
  x: number; y: number; z: number;
  ux: number; uy: number; uz: number; rx: number; ry: number; rz: number;
}
/** Signed ETABS local forces at an object/analysis-element output station. */
export interface FrameStation {
  frameId: string; etabsName: string; kind: 'wall' | 'lintel' | 'solera' | 'sill'; levelId: string; wallId: string;
  element: string; station: number; elementStation: number; stepType: string; step: number;
  p: number; v2: number; v3: number; t: number; m2: number; m3: number;
}
export interface SupportReaction extends SixForces { nodeId: string; etabsName: string; wallId: string; x: number; y: number; z: number }
export interface WallDrift {
  wallId: string; levelId: string; height: number; deltaX: number; deltaY: number; driftX: number; driftY: number;
}
export interface StorySectionResult extends SixForces { levelId: string; z: number }
export interface DetailedAnalysisResults {
  nodes: NodeDisplacement[];
  frameStations: FrameStation[];
  supportReactions: SupportReaction[];
  drifts: WallDrift[];
  storySections: StorySectionResult[];
  /** Native CSI signs, before the existing horizontal equilibrium convention is applied. */
  baseReaction: SixForces;
  baseReactionPoint: { x: number; y: number; z: number };
}
