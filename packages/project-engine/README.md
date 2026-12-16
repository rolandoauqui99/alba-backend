# @app-alba/project-engine

El proyecto completo de ALBA sin interfaz gráfica: el documento del proyecto, sus
etapas, el diseño de cada elemento, la memoria de cálculo y las exportaciones.
Sirve para construir una interfaz propia sobre él, llamándolo desde código o por
HTTP.

Software propietario: ver [LICENSE](LICENSE).

## Formas de uso

### 1. Por HTTP (cualquier interfaz, cualquier lenguaje)

```powershell
npm run serve --workspace @app-alba/project-engine
```

| Ruta | Uso |
|---|---|
| `GET /api/runtime` | Versión y plataforma |
| `POST /api/call/<método>` | Ejecuta un método. Cuerpo: arreglo JSON con sus argumentos. Responde una línea JSON por cada avance y una final con `{"result": ...}` |
| `POST /api/file/<tipo>` | Arma un archivo: `calculation-report` (Word), `workbook` o `table-workbook` (Excel) |

Encabezados: `x-alba-session` (8 a 64 letras, números o guiones; agrupa las
llamadas de un mismo proyecto) y `Authorization: Bearer <clave>` si se definió
`ALBA_TOKEN`. Variables: `ALBA_HOST`, `ALBA_PORT` (5190), `ALBA_TOKEN`,
`ALBA_DATA_DIR`, `ALBA_WEB_ROOT` (carpeta de una interfaz web propia, opcional).

Los métodos (`BACKEND_CHANNELS`) y sus argumentos están en
`src/shared/contracts.ts` (`AlbaDesktopApi`):

- **Cálculo:** `calculateBuildingMetering`, `verifyBuildingAxial`,
  `calculateBuildingStructuring`, `calculateBuildingVerification`,
  `verifyLocalShear`, `prepareStructuralModel`, `runStructuralAnalysis`,
  `diaphragmStiffness`, `runTimeHistory`, `runPushover`, `floorMotion`,
  `runMasonryDesign`, `runMasonryDesignBatch`, `importMasonryDemands`.
- **Integraciones** (requieren el programa instalado; el servidor las desactiva):
  AutoCAD, ETABS/SAP2000, Revit, SAFE y Construction Cost.

### 2. Desde Node/TypeScript

```ts
import { createAlbaBackend, packageRuntimePaths, parseProjectDocument,
  calculationReport, REPORT_CHAPTERS } from '@app-alba/project-engine';

const backend = createAlbaBackend({ paths: packageRuntimePaths({ userData: './datos' }), integrations: false });
const result = await backend.call('runStructuralAnalysis', [/* argumentos */], (avance) => console.log(avance));
```

Los módulos de diseño se importan por su ruta, por ejemplo
`@app-alba/project-engine/design/project/slabs/slabDesign`.

## Contenido

| Carpeta | Contenido |
|---|---|
| `design/project` | Documento del proyecto (`ProjectDocument`), etapas y trabajos, geometría, niveles, materiales, cargas y casos sísmicos |
| `design/project/slabs` | Losas aligeradas: paños, continuidad, dimensionamiento, diseño y traslapes |
| `design/project/stairs*`, `stairBox`, `stairGeometry` | Escaleras |
| `design/project/complementary` | Alféizares, parapetos y dinteles (verificación fuera del plano y arriostre) |
| `design/project/confinement*`, `hoopGeometry`, `bondBeams` | Columnas y vigas de confinamiento: propuesta, diseño, detalle y planos |
| `design/project/foundations` | Cimentaciones |
| `design/project/metering`, `schedule` | Metrados, cantidades para presupuesto y planillas de acero |
| `design/project/cadExport`, `bim`, `safe` | Planos para AutoCAD, modelo BIM para Revit y exportación a SAFE |
| `design/workspace/calculationReport` | Memoria de cálculo: capítulos, secuencias de diseño y procedimientos |
| `design/workspace/tables` | Tablas de resultados como datos (`prepare(...).data()`) |
| `services`, `backend`, `workers` | Análisis con OpenSees, verificación, documentación, exportaciones y procesos de cálculo |
| `server` | Servidor HTTP |

Las vistas, diálogos, editores gráficos y la escena 3D no están incluidos. Donde la
aplicación mostraba un componente (un ícono, un enlace en una tabla), aquí queda su
dato: el nombre del ícono o el texto.

## Origen

Este paquete se genera desde la aplicación de escritorio con
`tools/extract-from-app.mjs`. Para actualizarlo después de cambios en ALBA, vuelva
a ejecutar ese script (ver su encabezado) y compile.
