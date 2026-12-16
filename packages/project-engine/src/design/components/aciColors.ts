/**
 * The AutoCAD Color Index as screen colours. 1–9 are the standard colours; 10–249 run through 24 hues, 15° apart,
 * each in five shades of brightness, full and half saturated (even and odd indices); 250–255 are greys.
 * AutoCAD's own table rounds a few of these differently; this one is for picking, not for plotting.
 */
const STANDARD: readonly string[] = ['#ff0000', '#ffff00', '#00ff00', '#00ffff', '#0000ff', '#ff00ff', '#ffffff', '#808080', '#c0c0c0'];
const GREYS: readonly string[] = ['#333333', '#505050', '#696969', '#828282', '#bebebe', '#ffffff'];
const BRIGHTNESS = [1, .8, .6, .5, .3] as const;

const hex = (value: number) => Math.round(value * 255).toString(16).padStart(2, '0');
function hsv(hue: number, saturation: number, value: number): string {
  const f = (n: number) => { const k = (n + hue / 60) % 6; return value - value * saturation * Math.max(0, Math.min(k, 4 - k, 1)); };
  return `#${hex(f(5))}${hex(f(3))}${hex(f(1))}`;
}

/** The screen colour of an ACI index, 1–255. */
export function aciColor(index: number): string {
  if (!Number.isInteger(index) || index < 1 || index > 255) throw new RangeError('El color ACI va de 1 a 255.');
  if (index < 10) return STANDARD[index - 1]!;
  if (index >= 250) return GREYS[index - 250]!;
  const hue = Math.floor((index - 10) / 10) * 15, shade = (index - 10) % 10;
  return hsv(hue, shade % 2 ? .5 : 1, BRIGHTNESS[Math.floor(shade / 2)]!);
}

/** The ACI index whose colour is the one given, if any. */
export function aciIndexOf(color: string): number | undefined {
  const wanted = color.toLowerCase();
  for (let index = 1; index <= 255; index += 1) if (aciColor(index) === wanted) return index;
  return undefined;
}
