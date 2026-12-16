/** Transport-neutral readback contract. No CSI client, UI or document dependency. */
export interface CsiConfigurationTable {
  key: string;
  name: string;
  fields: { key: string; name: string; unit: string }[];
  rows: (string | null)[][];
}
export interface CsiConfigurationSnapshot {
  engine: 'etabs' | 'sap2000';
  version: string;
  modelPath: string;
  capturedAt: string;
  units: string;
  locked: boolean;
  fingerprint: string;
  tables: CsiConfigurationTable[];
  catalog: { key: string; status: 'empty' | 'excluded' | 'read' | 'failed'; reason?: string }[];
  warnings: string[];
}
export interface CsiScreenshotEvidence {
  filePath: string;
  caption: string;
  capturedAt: string;
  sha256: string;
}
export interface CsiEvidenceManifest {
  engine: CsiConfigurationSnapshot['engine'];
  modelPath: string;
  fingerprint: string;
  screenshots: CsiScreenshotEvidence[];
}
export interface CsiConfigurationReportOptions {
  enabled: boolean;
  outputDirectory: string;
  /** Empty selects all nonempty configuration tables offered by this CSI version. */
  tableKeys?: readonly string[];
  /** 0 includes every record in Word; the JSON always includes every record. */
  maxRowsPerTable?: number;
  /** Evidence is accepted only for the exact engine, model and configuration fingerprint. */
  evidenceManifestPath?: string;
  requireScreenshots?: boolean;
}
