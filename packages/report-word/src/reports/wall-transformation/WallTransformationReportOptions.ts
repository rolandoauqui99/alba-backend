export interface WallTransformationReportOptions {
  enabled: boolean;
  /** Selecciona el archivo de destino. */
  filePath: string;
  title?: string;
  author?: string;
  /** Deja la lista vacía para incluir todos los muros, ordenados por tag. */
  wallTags?: readonly string[];
  decimals?: number;
  /** Por defecto false: reporte de valores sin imagenes. Activa una figura vectorial grande por muro. */
  includeFigures?: boolean;
  overwrite?: boolean;
}
