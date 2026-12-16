/** A rectangle of the world shown on screen, whatever draws it, with y growing down the screen. */
export interface ViewBox { x: number; y: number; width: number; height: number }
/** Where the view is on screen, in pixels; without left and top, at the same place. */
export interface ViewSize { width: number; height: number; left?: number; top?: number }

const measurable = (...values: number[]) => values.every((value) => Number.isFinite(value) && value > 0);

/** World units per screen pixel, for a view that shows all of its box ("meet"). */
export function unitsPerPixel(box: Readonly<Pick<ViewBox, 'width' | 'height'>>, size: Readonly<ViewSize> | undefined): number | undefined {
  if (!size || !measurable(box.width, box.height, size.width, size.height)) return undefined;
  return Math.max(box.width / size.width, box.height / size.height);
}

/**
 * The same scale on a view of another size or place, and every point of the world stays on the same
 * pixel of the screen: moving any panel shows more or less of it, it neither zooms nor moves it.
 */
export function resizedView(box: Readonly<ViewBox>, previous: Readonly<ViewSize>, next: Readonly<ViewSize>): ViewBox {
  const pixel = unitsPerPixel(box, previous);
  if (pixel === undefined || !measurable(next.width, next.height)) return box;
  const left = box.x - (previous.width * pixel - box.width) / 2 + ((next.left ?? 0) - (previous.left ?? 0)) * pixel;
  const top = box.y - (previous.height * pixel - box.height) / 2 + ((next.top ?? 0) - (previous.top ?? 0)) * pixel;
  return { x: left, y: top, width: next.width * pixel, height: next.height * pixel };
}
