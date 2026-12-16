import type { FloorMassContribution } from './types.js';

export interface RotationalMassInertiaResult {
    /** Vertical axis the inertia is taken about (normally the floor center of mass). */
    about: { x: number; y: number };
    /** Σ W·(k² + d²), in weight·length²; divide by g for mass·length². */
    rotationalInertia: number;
    /** Part from each element's own extent, Σ W·k²; the rest is the parallel-axis term Σ W·d². */
    ownInertia: number;
    /** √(J / W): the floor radius of gyration about the axis. */
    radiusOfGyration: number;
}

/**
 * Polar (torsional) inertia of a floor's seismic weight about a vertical axis.
 * Each contribution keeps the representation used for the center of mass:
 * plan polygons carry their own k², loads lumped at a point carry none.
 */
export class RotationalMassInertia {
    static calculate(
        contributions: readonly FloorMassContribution[],
        about: { x: number; y: number },
    ): RotationalMassInertiaResult {
        if (!Number.isFinite(about.x) || !Number.isFinite(about.y)) throw new RangeError('The inertia axis must be a finite point.');
        let weight = 0;
        let ownInertia = 0;
        let transferInertia = 0;
        for (const item of contributions) {
            const k2 = item.gyrationRadiusSquared ?? 0;
            const d2 = (item.centroid.x - about.x) ** 2 + (item.centroid.y - about.y) ** 2;
            weight += item.weight;
            ownInertia += item.weight * k2;
            transferInertia += item.weight * d2;
        }
        const rotationalInertia = ownInertia + transferInertia;
        return {
            about: { ...about },
            rotationalInertia,
            ownInertia,
            radiusOfGyration: weight > 0 ? Math.sqrt(rotationalInertia / weight) : 0,
        };
    }
}
