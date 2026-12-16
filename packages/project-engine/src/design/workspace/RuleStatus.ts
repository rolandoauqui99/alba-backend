export const RULE_LABELS: Readonly<Record<string, string>> = { pass: 'Cumple', fail: 'No cumple', manual: 'Pendiente' };

/** A check's status as the tables write it. */
export function RuleStatus({ status }: { status: string }): string {
  return RULE_LABELS[status] ?? status;
}
