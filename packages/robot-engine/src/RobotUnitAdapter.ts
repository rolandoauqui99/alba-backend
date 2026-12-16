import { ConsistentUnitSystem, type ForceLengthUnits } from "@app-alba/engineering-units";
/** Robot API uses SI. Conversion is confined to the integration boundary. */
export class RobotUnitAdapter {
  private readonly source: ConsistentUnitSystem;
  constructor(source: ForceLengthUnits) {
    this.source = new ConsistentUnitSystem(source);
  }
  lengthToNative(n: number) {
    return this.source.toSI(n, "length");
  }
  lengthFromNative(n: number) {
    return this.source.fromSI(n, "length");
  }
  areaToNative(n: number) {
    return this.source.toSI(n, "area");
  }
  inertiaToNative(n: number) {
    return this.source.toSI(n, "inertia");
  }
  forceToNative(n: number) {
    return this.source.toSI(n, "force");
  }
  forceFromNative(n: number) {
    return this.source.fromSI(n, "force");
  }
  momentToNative(n: number) {
    return this.source.toSI(n, "moment");
  }
  momentFromNative(n: number) {
    return this.source.fromSI(n, "moment");
  }
  stressToNative(n: number) {
    return this.source.toSI(n, "stress");
  }
}
