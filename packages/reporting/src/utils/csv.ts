import { recordReportRows } from '../export/CsvReportSession.js';

/** CSV with text escaping, finite numbers, UTF-8 BOM and CRLF. */
export function csvTable(rows: readonly (readonly (string | number)[])[]): string {
    const csv = '\uFEFF' + rows.map(row => row.map(value => {
        if (typeof value === 'number') {
            if (!Number.isFinite(value)) throw new Error('Cannot export a non-finite CSV value.');
            return String(Object.is(value, -0) ? 0 : value);
        }
        const text = /^[=+\-@\t\r\n]/.test(value) ? `'${value}` : value;
        return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    }).join(',')).join('\r\n') + '\r\n';
    recordReportRows(csv, rows);
    return csv;
}

/** Compact a rectangular report without hiding zero results or rows from distinct cases/levels. */
export function compactCsvRows(rows: readonly (readonly (string | number)[])[]): (string | number)[][] {
    if (!rows.length) return [];
    const [header, ...data] = rows;
    if (data.some(row => row.length !== header!.length)) throw new Error('A report CSV must be rectangular.');
    const kept = header!.map((_, index) => index).filter(index => !data.length || data.some(row => row[index] !== ''));
    const seen = new Set<string>();
    return [kept.map(index => header![index]!), ...data.filter(row => {
        const key = JSON.stringify(row);
        if (seen.has(key)) return false;
        seen.add(key); return true;
    }).map(row => kept.map(index => row[index]!))];
}
