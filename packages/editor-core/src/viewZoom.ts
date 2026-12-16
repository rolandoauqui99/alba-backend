/** How close a view may come to a model, and how far it may move away, relative to the model's size. */
export const ZOOM_LIMITS = { closest: 1e-3, farthest: 20 } as const;

/** The smallest and largest width a view of the model may show, in its units. */
export interface ZoomSpanRange { min: number; max: number }

export function zoomSpanRange(modelSpan: number): ZoomSpanRange {
  const span = Number.isFinite(modelSpan) && modelSpan > 0 ? modelSpan : 1;
  return { min: span * ZOOM_LIMITS.closest, max: span * ZOOM_LIMITS.farthest };
}

/** The factor that scales what is shown as asked, as far as the range allows; 1 when it allows nothing. */
export function limitedZoomFactor(shown: number, factor: number, range: ZoomSpanRange): number {
  if (!(shown > 0)) return factor;
  return Math.min(range.max, Math.max(range.min, shown * factor)) / shown;
}
