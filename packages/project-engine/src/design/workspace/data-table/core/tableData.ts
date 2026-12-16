/** A table as it is seen: the headings and values of the columns shown, rows filtered and in order. */
export interface TableData {
  headers: readonly string[];
  rows: readonly (readonly (string | number | null)[])[];
}

/** Tab-separated text: what a spreadsheet takes when pasted. */
export function tableText({ headers, rows }: TableData): string {
  const cell = (value: string | number | null) => String(value ?? '').replace(/[\t\r\n]+/g, ' ');
  return [headers, ...rows].map((row) => row.map(cell).join('\t')).join('\n');
}
