export interface ModelOrigin { x: number; y: number; z: number }
export interface ModelPlacementOptions {
  /** Destination of the source reference, in metres. */
  origin: ModelOrigin;
  /** Original CAD/model reference; defaults are supplied by each model adapter. */
  sourceOrigin?: ModelOrigin;
}
export interface ModelPlacementRecord {
  sourceOrigin: ModelOrigin;
  origin: ModelOrigin;
  translation: ModelOrigin;
}

/** Common rigid translation for any structural system, independent of its elements. */
export class ModelCoordinatePlacement {
  readonly sourceOrigin: ModelOrigin;
  readonly origin: ModelOrigin;
  readonly translation: ModelOrigin;
  constructor(defaultSource: ModelOrigin, options: ModelPlacementOptions) {
    const source = options.sourceOrigin ?? defaultSource;
    if (![source.x, source.y, source.z, options.origin.x, options.origin.y, options.origin.z].every(Number.isFinite))
      throw new Error('Model origins require finite x, y and z coordinates.');
    this.sourceOrigin = { ...source };
    this.origin = { ...options.origin };
    this.translation = {
      x: this.origin.x - source.x,
      y: this.origin.y - source.y,
      z: this.origin.z - source.z,
    };
  }
  point2<T extends { x: number; y: number }>(value: T): T {
    return { ...value, x: value.x + this.translation.x, y: value.y + this.translation.y };
  }
  point3<T extends ModelOrigin>(value: T): T {
    return { ...this.point2(value), z: value.z + this.translation.z };
  }
  record(): ModelPlacementRecord {
    return { sourceOrigin: { ...this.sourceOrigin }, origin: { ...this.origin }, translation: { ...this.translation } };
  }
}
