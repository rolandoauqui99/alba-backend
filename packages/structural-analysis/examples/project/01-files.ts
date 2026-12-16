/** Edit these absolute paths to choose where each group of files is saved. */
export const files = {
  // Archivo unico con todas las hojas de preparacion y resultados.
  excelFilePath: 'C:\\Proyectos\\PROYECTO\\EXCEL\\resultados.xlsx',
  // ETABS model and final wall-action CSVs.
  outputDirectory: "C:\\Proyectos\\PROYECTO\\ETABS",
  // Sections, tributary areas, metering, centers and seismic forces; shared constants in parametros-analisis.csv.
  intermediateDirectory: "C:\\Proyectos\\PROYECTO\\CSV",
  // Exact destination of the numbered ETABS reports; no subfolder is added by the workflow.
  etabsReportsDirectory: 'C:\\Proyectos\\PROYECTO\\ETABS\\RESULTS',
  

  // SAP2000: destinos exactos, editables e independientes de ETABS.

  sap2000ModelPath: 'C:/Proyectos/OUT/SAP2000/ALBA.sdb',
  sap2000GridFilePath: 'C:/Proyectos/OUT/CSV/ALBA-grillas-sap2000.s2k',
  sap2000ReportsDirectory: 'C:/Proyectos/OUT/SAP2000/ALBA-reportes-sap2000',
};
