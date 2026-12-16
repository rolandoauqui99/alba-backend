# @app-alba/report-excel

Exportación Excel de tablas tipadas de `@app-alba/reporting`. No calcula pesos,
secciones o fuerzas y no importa AutoCAD ni motores estructurales.
`CsiWallForcesSheetWriter` presenta Ve/Me por muro y nivel a partir de tablas.

```js
import { exportProjectWorkbook } from '@app-alba/report-excel';
```

Usa `exceljs`. El coordinador lo carga únicamente si se solicita Excel.
CSV y captura de tablas pertenecen a `@app-alba/reporting` y no requieren ExcelJS.
