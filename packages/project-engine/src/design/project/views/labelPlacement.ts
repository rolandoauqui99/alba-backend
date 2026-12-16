/** A text to write at a point, the larger its priority the sooner it takes its place. */
export interface Label { key: string; x: number; y: number; text: string; priority: number }
/** Where a label is written, moved from its point when it had to. */
export interface PlacedLabel { key: string; x: number; y: number; text: string }

/** The width of a character of the figures written, over the size of the letters. */
const CHARACTER = 0.58;
/** Where else a label may go, in heights of its letters, when its point is taken: just above it, or just below. */
const SHIFTS = [0, 1.15, -1.15] as const;
/** The same text this near another, in heights of its letters, says nothing more: the top of a bar and the bottom of the next. */
const REPEATED = 2;

/**
 * Labels that do not overlap: the most important first, each at its point or just above or below it; one with no free
 * place is left out, as a drawing would rather leave a value out than write it over another; and one that repeats the
 * text of another beside it, too.
 */
export function placeLabels(labels: readonly Label[], size: number): PlacedLabel[] {
  const taken: { x0: number; x1: number; y0: number; y1: number }[] = [], placed: PlacedLabel[] = [];
  for (const label of [...labels].sort((a, b) => b.priority - a.priority)) {
    const half = label.text.length * CHARACTER * size / 2;
    if (placed.some((other) => other.text === label.text && Math.hypot(other.x - label.x, other.y - label.y) <= REPEATED * size)) continue;
    for (const shift of SHIFTS) {
      const y = label.y + shift * size, box = { x0: label.x - half, x1: label.x + half, y0: y - size / 2, y1: y + size / 2 };
      if (taken.some((other) => box.x0 < other.x1 && other.x0 < box.x1 && box.y0 < other.y1 && other.y0 < box.y1)) continue;
      taken.push(box);
      placed.push({ key: label.key, x: label.x, y, text: label.text });
      break;
    }
  }
  return placed;
}
