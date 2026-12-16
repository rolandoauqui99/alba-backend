const HUE_STEP = 6;
const SATURATION = 0.7;
const LIGHTNESSES = [0.42, 0.58, 0.74];
/** How close to the farthest colour a random choice may stay: enough to vary, not enough to look alike. */
const NEAR_BEST = 0.85;

type Lab = readonly [number, number, number];

function hexColor(hue: number, lightness: number): string {
  const amplitude = SATURATION * Math.min(lightness, 1 - lightness);
  const channel = (n: number) => {
    const k = (n + hue / 30) % 12;
    return Math.round(255 * (lightness - amplitude * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0');
  };
  return `#${channel(0)}${channel(8)}${channel(4)}`;
}

/** CIELAB, D65: a space where equal distances look about equally different, which the colour wheel is not. */
function labOf(hex: string): Lab {
  const [r, g, b] = [1, 3, 5].map((start) => {
    const value = parseInt(hex.slice(start, start + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  const pivot = (value: number) => value > 0.008856 ? Math.cbrt(value) : 7.787 * value + 16 / 116;
  const x = pivot((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047), y = pivot(0.2126 * r + 0.7152 * g + 0.0722 * b), z = pivot((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

const labDistance = (a: Lab, b: Lab): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export function colorDistance(first: string, second: string): number {
  return labDistance(labOf(first), labOf(second));
}

/**
 * As many colours as asked, from the palette given: shuffled, and, when there are more to colour than colours, again in
 * another order for each round, so that no colour is used twice before every other has been used once.
 */
export function paletteColors(count: number, palette: readonly string[], random: () => number = Math.random): readonly string[] {
  if (!palette.length) return [];
  const colors: string[] = [];
  while (colors.length < count) {
    const round = [...palette];
    for (let index = round.length - 1; index > 0; index--) {
      const other = Math.floor(random() * (index + 1));
      [round[index], round[other]] = [round[other]!, round[index]!];
    }
    colors.push(...round.slice(0, count - colors.length));
  }
  return colors;
}

/**
 * Each new colour is the one farthest from everything already taken, so they stay apart however many there are.
 * Given a source of randomness, any colour nearly that far will do: another combination, as well separated.
 */
export function distinctColors(count: number, taken: readonly string[], random?: () => number): readonly string[] {
  const offset = random ? random() * HUE_STEP : 0;
  const candidates = LIGHTNESSES.flatMap((lightness) => Array.from({ length: 360 / HUE_STEP }, (_, step) => {
    const color = hexColor(step * HUE_STEP + offset, lightness);
    return { color, lab: labOf(color) };
  }));
  const placed = taken.map(labOf), chosen: string[] = [];
  for (let index = 0; index < count; index++) {
    const scored = candidates.map((candidate) => ({ ...candidate, distance: Math.min(Infinity, ...placed.map((lab) => labDistance(lab, candidate.lab))) }));
    const farthest = Math.max(...scored.map(({ distance }) => distance));
    const eligible = scored.filter(({ distance }) => distance >= (random ? NEAR_BEST * farthest : farthest));
    const pick = eligible[random ? Math.floor(random() * eligible.length) : 0]!;
    chosen.push(pick.color);
    placed.push(pick.lab);
  }
  return chosen;
}
