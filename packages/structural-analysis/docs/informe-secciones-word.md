# Procedimiento de secciones transformadas en Word

En la interfaz abre **Informes Word → Secciones transformadas**, activa el informe
y elige el archivo `.docx` con **Examinar**. Puedes definir título, autor, tags de
muros, decimales y si se permite sobrescribir. Una lista de tags vacía incluye
todos los muros ordenados. La ruta no se deduce de ninguna otra carpeta.

Guarda la configuración y ejecuta desde la raíz de APP-ALBA:

```powershell
npm run project:run --workspace @app-alba/structural-analysis
```

Para generar únicamente secciones, usa el botón **Secciones** en Ejecución, sin
motores. El informe activa automáticamente su cálculo; **Dibujar secciones**
sigue siendo una opción independiente. También funciona con modelado y análisis,
y con los formatos CSV, Excel o ambos. El ejecutor muestra la ruta final.

La configuración TypeScript equivalente está en `examples/project/09-documents.ts`,
importada por `project.ts`. Si existe una configuración guardada desde la interfaz,
el ejecutor utiliza esa configuración, como en el resto del proyecto.

El documento incluye materiales y cociente modular, criterio de aporte transversal,
figuras de cuatro etapas por muro, longitudes efectivas registradas, columnas
físicas y equivalentes, fórmulas editables y propiedades finales. Las unidades
siguen `execution.reportUnits`. Las coordenadas e inercias se expresan en los ejes
globales del plano; las figuras se orientan en los ejes locales de cada muro.

Los valores provienen de la fusión real. El criterio geométrico se documenta como
tal y requiere la justificación bibliográfica adoptada en el trabajo académico.
No se crean archivos JSON ni imágenes intermedias; las figuras se incrustan en el
Word. No se requiere instalar Word para generar el documento.

## Responsabilidades del módulo

- `WallTransformationTraceRecorder` registra opcionalmente las operaciones del
  cálculo geométrico, sin modificarlas.
- `WallTransformationReportData` valida y selecciona los resultados del informe.
- `WallTransformationFigureRenderer` dibuja las etapas capturadas.
- `WallTransformationWordComposer` compone texto, tablas y ecuaciones editables
  con `docx`. Las figuras se rasterizan con `sharp`.
- `WallTransformationWordExporter` coordina esos colaboradores y escribe de forma
  atómica en la ruta elegida, respetando la opción de sobrescritura.
- `WallTransformationProjectReport` adapta los resultados del proyecto al módulo.

El exportador también está disponible desde el paquete público. Para usarlo fuera
del workflow, calcula las secciones con el argumento booleano final `captureTrace = true`
de `WallFusionService.fuseAll` o `fuseAllWithEndSections`, entrega los resultados,
tags, módulos elásticos en kN/m² y factores de conversión de unidades al exportador.
Si se utiliza `AutoCadSpatialModelSource`, activa `captureTransformationTrace`.
Los gráficos y las tablas no reconstruyen ni aproximan las etapas de la fusión.
