interface Resultant { fx: number; fy: number; mz: number }

/**
 * Imbalance between the applied load and the base reaction, as a fraction of the load on the building.
 * A component with no applied load still carries rounding of the solve, so it is measured against
 * the whole force, and moments against that force acting across the plan.
 */
export function resultantError(nodes: readonly { x: number; y: number }[], applied: Resultant, reaction: Resultant): number {
  const force = Math.hypot(applied.fx, applied.fy);
  const xs = nodes.map(node => node.x);
  const ys = nodes.map(node => node.y);
  const plan = nodes.length ? Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) : 0;
  return Math.max(
    Math.hypot(applied.fx - reaction.fx, applied.fy - reaction.fy) / Math.max(force, 1),
    Math.abs(applied.mz - reaction.mz) / Math.max(Math.abs(applied.mz), force * plan, 1),
  );
}
