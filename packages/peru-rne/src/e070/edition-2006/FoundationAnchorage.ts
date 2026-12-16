import { rule } from '../../core/rules.js';
import type { RuleResult } from '../../core/types.js';

/**
 * E.070 (2006) 21.4: the foundation, of plain or reinforced concrete, deep enough to anchor the straight part of the
 * vertical reinforcement of the confinement columns in tension, plus its cover. The lengths come from E.060 in the
 * caller's units; the check is their ratio.
 */
export function checkFoundationAnchorage(available: number, development: number): RuleResult {
  const ratio = development > 0 ? available / development : 1, passes = ratio >= 1;
  return rule('21.4', 'Anclaje del refuerzo vertical de las columnas', passes ? 'pass' : 'fail',
    passes ? 'El cimiento y el sobrecimiento anclan el refuerzo en tramo recto.' : 'No alcanza el peralte para anclar en tramo recto: aumenta el sobrecimiento o el cimiento.',
    { value: ratio, unit: 'ratio' }, { value: 1, unit: 'ratio' });
}
