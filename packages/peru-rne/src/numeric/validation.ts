export function assertFinite(value: number, name: string): void {
  if (!Number.isFinite(value)) throw new TypeError(`${name} must be finite.`);
}

export function assertPositive(value: number, name: string): void {
  assertFinite(value, name);
  if (!(value > 0)) throw new RangeError(`${name} must be greater than zero.`);
}

export function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}
