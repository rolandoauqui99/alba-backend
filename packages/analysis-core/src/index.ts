export { Polygon } from '@rolandoauqui99/geometry-ts';
export { WallFusionCalculator } from './analysis/WallFusionCalculator.js';
export type { WallFusionCalculation, WallFusionCalculationOptions } from './analysis/WallFusionCalculator.js';
export * from './contracts/GeometrySource.js';
export { compareWallTags } from './utils/compareWallTags.js';
export { wallSectionProperties,wallSectionCsvColumns,type WallSectionProperties } from './analysis/WallSectionProperties.js';
export { ContactDetector } from './analysis/ContactDetector.js';
export type { ContactResult } from './analysis/ContactDetector.js';
export { GeometryExtractor } from './analysis/GeometryExtractor.js';
export type { IGeometryInterpreter } from './analysis/IGeometryInterpreter.js';
export { GeometryFuser } from './analysis/GeometryFuser.js';
export type { FusionContactSpec } from './analysis/GeometryFuser.js';
export { PolygonOps } from './analysis/PolygonOps.js';
export { planOutlineArea } from './analysis/PlanOutline.js';
export type { Ring } from './analysis/PolygonOps.js';
export { TransformedSectionBuilder } from './analysis/TransformedSectionBuilder.js';
export type {
  AdjacentTransverse,
  Side,
  TransformedSectionOptions,
  TransformedSectionResult,
} from './analysis/TransformedSectionBuilder.js';
export { TributaryPartitioner } from './analysis/TributaryPartitioner.js';
export type { PanoWallEdge, WallTributaryArea } from './analysis/TributaryPartitioner.js';
export { EndElementDetector } from './analysis/EndElementDetector.js';
export type { WallEnd, EndElementMatch } from './analysis/EndElementDetector.js';
export { WallFusionService } from './analysis/WallFusionService.js';
export { WallTransformationTraceRecorder } from './analysis/WallTransformationTrace.js';
export type { WallTransformationTrace, EffectiveWallTrace, TransformedColumnTrace } from './analysis/WallTransformationTrace.js';
export type { WallFusionResult, SectionPlacement, EndSectionOptions } from './analysis/WallFusionService.js';
export { PanoBoundaryResolver } from './analysis/tributary/PanoBoundaryResolver.js';
export type { ResolvedPanoEdge } from './analysis/tributary/PanoBoundaryResolver.js';
export { ImplicitSlabDetector } from './analysis/tributary/ImplicitSlabDetector.js';
export type {
  ImplicitSlab,
  ImplicitSlabDetection,
} from './analysis/tributary/ImplicitSlabDetector.js';
export { TributaryGeometrySource } from './analysis/tributary/TributaryGeometrySource.js';
export type { TributaryGeometrySet } from './analysis/tributary/TributaryGeometrySource.js';
export { TributaryAreaService } from './analysis/tributary/TributaryAreaService.js';
export type { TributaryCalculationOptions } from './analysis/tributary/TributaryAreaService.js';
export type {
  SlabLoadBehavior,
  TributarySourceSelectors,
  TributaryAnalysisOptions,
  TributarySupportKind,
  TributarySupport,
  TributaryCell,
  SlabTributaryResult,
  TributaryAnalysisResult,
} from './analysis/tributary/types.js';
export { FloorCenterOfMassService } from './analysis/mass/FloorCenterOfMassService.js';
export { BuildingCenterOfMassService } from './analysis/mass/BuildingCenterOfMassService.js';
export { BuildingWeightStrategyFactory } from './analysis/mass/BuildingWeightStrategyFactory.js';
export type {
  BuildingMeteringStrategy,
  BuildingLevelSlab,
  BuildingMassLevel,
  BuildingCenterOfMassOptions,
  BuildingLevelMassResult,
  BuildingCenterOfMassResult,
} from './analysis/mass/buildingTypes.js';
export {
  SeismicFloorWeightStrategy,
  AxialFloorWeightStrategy,
} from './analysis/mass/FloorWeightStrategy.js';
export type {
  FloorWeightStrategy,
  FloorWeightStrategyKind,
  AdjacentLevelDimensions,
  SeismicFloorWeightOptions,
  AxialFloorWeightOptions,
} from './analysis/mass/FloorWeightStrategy.js';
export { FloorMassCalculator } from './analysis/mass/FloorMassCalculator.js';
export { RotationalMassInertia } from './analysis/mass/RotationalMassInertia.js';
export type { RotationalMassInertiaResult } from './analysis/mass/RotationalMassInertia.js';
export type { FloorMassCalculationOptions } from './analysis/mass/FloorMassCalculator.js';
export type { AreaWeightItem, WallCoatingItem } from './analysis/mass/types.js';
export { specificWeightByObject } from './analysis/mass/types.js';
export type { FloorOpenings } from './analysis/mass/types.js';
export * from './analysis/stairs/StairLoads.js';
export { stairContributions, type StairLoadItem, type StairSupport } from './analysis/mass/StairContributions.js';
export { resolveEndWalls, lintelFaces } from './analysis/mass/WallEndContacts.js';
export { wallOwnedFloorGeometry } from './analysis/mass/WallOwnedFloorGeometry.js';
export { sillHeightOf, requiredSillHeight, sillHeightsAreValid, sillHeightFields } from './analysis/mass/SillHeight.js';
export { lintelDepthOf, requiredLintelDepth, lintelDepthsAreValid } from './analysis/mass/LintelDepth.js';
export type { LintelDepths } from './analysis/mass/LintelDepth.js';
export type { SillHeights } from './analysis/mass/SillHeight.js';
export { FloorMassGeometrySource } from './analysis/mass/FloorMassGeometrySource.js';
export type { FloorMassGeometryLoadResult } from './analysis/mass/FloorMassGeometrySource.js';
export type {
  FloorMassSourceSelectors,
  FloorMassElementKind,
  WeightElementContext,
  SpecificWeight,
  SlabMassBehavior,
  FloorCenterOfMassOptions,
  FloorMassContribution,
  FloorCenterOfMassResult,
  TaggedFloorGeometry,
  FloorMassGeometry,
  WallTributaryLoadArea,
} from './analysis/mass/types.js';
export { WallInterpreter } from './analysis/interpreters/WallInterpreter.js';
export type { Wall } from './analysis/interpreters/WallInterpreter.js';
export {
  boundingBox,
  axisProtrusion,
  localAxis,
  toPolygon,
  toRing,
  centroid,
  distance,
  ringArea,
  segmentDistance,
  toSegments,
  ringDistance,
  rotatePoint,
  rotateRing,
  mainAxisAngle,
  readableAngle,
  minWidth,
  maxWidth,
  firstDelimiterDistance,
  computeLocalFrame,
  toLocalBox,
  thicknessOf,
  epsilonFor,
} from './analysis/geometryMath.js';
export type {
  BoundingBox,
  AxisProtrusion,
  Segment,
  ContactSide,
  LocalFrame,
} from './analysis/geometryMath.js';
export {PolygonSectionGeometry,type PolygonSectionResult,type SectionPoint} from './analysis/PolygonSectionGeometry.js';
export {PolygonTorsionSolver} from './analysis/PolygonTorsionSolver.js';
export {sectionMesh,type TriangleMesh} from './analysis/PolygonMesh.js';

export { ByLayer, ByTag, CombinedSelector, byLayers, byTags } from './contracts/GeometrySelectors.js';

export * from './contracts/ScaledGeometryQuery.js';

export {floorMassProperties,buildingMassProperties} from './analysis/mass/MassProperties.js';
export type {BuildingWeightResult} from './analysis/mass/buildingTypes.js';
export type {FloorWeightResult} from './analysis/mass/types.js';

export {BuildingWeightService} from './analysis/mass/BuildingWeightService.js';

export {FloorWeightService} from './analysis/mass/FloorWeightService.js';

export {wallFaces,coatingFaceParts,type WallFace,type WallFaceId} from './analysis/mass/WallFaceGeometry.js';

export {compileTransverseLengthFormula,DEFAULT_TRANSVERSE_LENGTH_EXPRESSION} from './analysis/TransverseLength.js';
export type {TransverseLengthLimiter,TransverseLengthContext} from './analysis/TransverseLength.js';
