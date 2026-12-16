# Tablas y publicación de informes

`@app-alba/reporting` administra tablas tipadas mediante `ReportTable`, su
captura por ejecución con `ReportSession` y su publicación con `ReportPublisher`.
No depende de AutoCAD ni de un motor de análisis.

Los cálculos entregan números y textos; Excel consume esas filas directamente.
En modo Excel no se codifican ni se leen CSV intermedios. En modo CSV o ambos,
el adaptador conserva el BOM, escape de texto, precisión y nombres existentes.
Las funciones CSV antiguas siguen disponibles como adaptadores de compatibilidad.

Las sesiones se aíslan con `AsyncLocalStorage`: dos exportaciones concurrentes
no comparten tablas ni el ajuste de escritura de archivos.

Compilación: `npm run build --workspace @app-alba/reporting`.
Pruebas: `npm test --workspace @app-alba/reporting`.
