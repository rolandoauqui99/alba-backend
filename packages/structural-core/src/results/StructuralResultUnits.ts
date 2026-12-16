import type { SpatialStaticAnalysisResult, StructuralEngineComparison } from '../domain/types.js';
import { StructuralModelUnits } from '../units/StructuralModelUnits.js';
import type { DetailedAnalysisResults, SixForces } from '../domain/DetailedAnalysisResults.js';

/** Converts solver results from internal kN-m to the requested display units. */
export class StructuralResultUnits {
  public constructor(private readonly units: StructuralModelUnits) {}

  public analysis(result: SpatialStaticAnalysisResult | null): SpatialStaticAnalysisResult | null {
    if (!result) return null;
    return {
      ...result,
      cases: result.cases.map((loadCase) => ({
        ...loadCase,
        ...(loadCase.details ? { details: this.details(loadCase.details) } : {}),
        appliedResultant: this.resultant(loadCase.appliedResultant),
        baseReaction: this.resultant(loadCase.baseReaction),
        levels: loadCase.levels.map((level) => ({
          ...level,
          ux: this.units.fromLength(level.ux),
          uy: this.units.fromLength(level.uy),
        })),
        wallActions: loadCase.wallActions.map((action) => ({
          ...action,
          axial: this.units.fromForce(action.axial),
          shear: this.units.fromForce(action.shear),
          moment: this.units.fromMoment(action.moment),
          ...(action.signedShear === undefined ? {} : { signedShear: this.units.fromForce(action.signedShear) }),
          ...(action.signedMoment === undefined ? {} : { signedMoment: this.units.fromMoment(action.signedMoment) }),
          ...(action.signedAxial === undefined ? {} : { signedAxial: this.units.fromForce(action.signedAxial) }),
        })),
      })),
    };
  }

  public comparison(result: StructuralEngineComparison | null): object | null {
    if (!result) return null;
    return {
      ...result,
      absoluteTolerance: {
        force: this.units.fromForce(result.absoluteTolerance),
        moment: this.units.fromMoment(result.absoluteTolerance),
      },
      wallActions: result.wallActions.map((action) => {
        const convert = action.quantity === 'moment'
          ? (value: number) => this.units.fromMoment(value)
          : (value: number) => this.units.fromForce(value);
        return {
          ...action,
          openSees: convert(action.openSees),
          etabs: convert(action.etabs),
          absoluteDifference: convert(action.absoluteDifference),
        };
      }),
    };
  }

  private resultant(value: { fx: number; fy: number; mz: number }): { fx: number; fy: number; mz: number } {
    return {
      fx: this.units.fromForce(value.fx),
      fy: this.units.fromForce(value.fy),
      mz: this.units.fromMoment(value.mz),
    };
  }

  private sixForces(value: SixForces): SixForces {
    return { fx: this.units.fromForce(value.fx), fy: this.units.fromForce(value.fy), fz: this.units.fromForce(value.fz),
      mx: this.units.fromMoment(value.mx), my: this.units.fromMoment(value.my), mz: this.units.fromMoment(value.mz) };
  }

  private details(value: DetailedAnalysisResults): DetailedAnalysisResults {
    const point = (p: { x: number; y: number; z: number }) => ({ x: this.units.fromLength(p.x), y: this.units.fromLength(p.y), z: this.units.fromLength(p.z) });
    return {
      nodes: value.nodes.map(row => ({ ...row, ...point(row), ux: this.units.fromLength(row.ux),
        uy: this.units.fromLength(row.uy), uz: this.units.fromLength(row.uz) })),
      frameStations: value.frameStations.map(row => ({ ...row, station: this.units.fromLength(row.station), elementStation: this.units.fromLength(row.elementStation),
        p: this.units.fromForce(row.p), v2: this.units.fromForce(row.v2), v3: this.units.fromForce(row.v3),
        t: this.units.fromMoment(row.t), m2: this.units.fromMoment(row.m2), m3: this.units.fromMoment(row.m3) })),
      supportReactions: value.supportReactions.map(row => ({ ...row, ...point(row), ...this.sixForces(row) })),
      drifts: value.drifts.map(row => ({ ...row, height: this.units.fromLength(row.height),
        deltaX: this.units.fromLength(row.deltaX), deltaY: this.units.fromLength(row.deltaY) })),
      storySections: value.storySections.map(row => ({ ...row, z: this.units.fromLength(row.z), ...this.sixForces(row) })),
      baseReaction: this.sixForces(value.baseReaction),
      baseReactionPoint: point(value.baseReactionPoint),
    };
  }
}
