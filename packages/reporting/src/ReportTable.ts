export type ReportRows = readonly (readonly (string|number)[])[];

/** Immutable, typed report data; it has no dependency on CSV, Excel or AutoCAD. */
export class ReportTable {
  readonly rows: ReportRows;
  constructor(rows:ReportRows){
    if(!rows.length||!rows[0]!.length)throw new Error('A report table requires headers.');
    const width=rows[0]!.length;
    if(rows.some(row=>row.length!==width))throw new Error('A report table must be rectangular.');
    if(rows.some(row=>row.some(value=>typeof value==='number'&&!Number.isFinite(value))))throw new Error('A report table cannot contain non-finite numbers.');
    this.rows=Object.freeze(rows.map(row=>Object.freeze([...row])));
  }
}
