import type { GroundMotionComponent } from './GroundMotion.js';

/** A spectrum: periods and their pseudo-accelerations, s and m/s². */
export interface ResponseSpectrumPoint { period: number; acceleration: number }

/**
 * The pseudo-acceleration response spectrum of a ground motion, ω²·max|u|, of a linear oscillator of damping ratio
 * ξ < 1. Integrated exactly for an excitation linear between samples (the piecewise exact method; Chopra, Dynamics
 * of Structures, Table 5.2.1), its peak read every T/100 at most. T = 0 gives the peak ground acceleration.
 */
export function responseSpectrum(motion: GroundMotionComponent, periods: readonly number[], dampingRatio: number): ResponseSpectrumPoint[] {
  if (!(dampingRatio >= 0 && dampingRatio < 1)) throw new RangeError('El amortiguamiento debe estar entre 0 y 1.');
  const a = motion.accelerations, z = dampingRatio, r = Math.sqrt(1 - z * z);
  return periods.map((period) => {
    if (!(period >= 0)) throw new RangeError('Los períodos no pueden ser negativos.');
    if (period === 0) return { period, acceleration: Math.max(...a.map(Math.abs)) };
    // Unit mass: k = ω². u'' + 2ξωu' + ω²u = p(t), with p = −a. The integration is exact for any step, but the
    // peak is only seen at the end of each: steps of T/100 at most miss less than 0.05% of it (1 − cos(π/100)).
    // The excitation stays linear within each part, so the method stays exact.
    const parts = Math.max(1, Math.ceil(100 * motion.dt / period)), dt = motion.dt / parts;
    const w = 2 * Math.PI / period, wd = w * r, k = w * w;
    const e = Math.exp(-z * w * dt), s = Math.sin(wd * dt), c = Math.cos(wd * dt);
    const A = e * (z / r * s + c);
    const B = e * s / wd;
    const C = (2 * z / (w * dt) + e * (((1 - 2 * z * z) / (wd * dt) - z / r) * s - (1 + 2 * z / (w * dt)) * c)) / k;
    const D = (1 - 2 * z / (w * dt) + e * ((2 * z * z - 1) / (wd * dt) * s + 2 * z / (w * dt) * c)) / k;
    const A1 = -e * w / r * s;
    const B1 = e * (c - z / r * s);
    const C1 = (-1 / dt + e * ((w / r + z / (dt * r)) * s + c / dt)) / k;
    const D1 = (1 - e * (z / r * s + c)) / (k * dt);
    let u = 0, v = 0, peak = 0;
    for (let i = 0; i + 1 < a.length; i++) for (let j = 0; j < parts; j++) {
      const p0 = -(a[i]! + (a[i + 1]! - a[i]!) * j / parts), p1 = -(a[i]! + (a[i + 1]! - a[i]!) * (j + 1) / parts);
      const next = A * u + B * v + C * p0 + D * p1;
      v = A1 * u + B1 * v + C1 * p0 + D1 * p1;
      u = next;
      peak = Math.max(peak, Math.abs(u));
    }
    return { period, acceleration: k * peak };
  });
}
