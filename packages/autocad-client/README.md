# @app-alba/autocad-client

Cliente TypeScript del bridge de AutoCAD y operaciones geométricas construidas
sobre entidades obtenidas desde AutoCAD.

La raíz del paquete contiene únicamente la API general. Ingeniería se importa
desde `@app-alba/autocad-client/analysis` y CSV desde
`@app-alba/autocad-client/reports`. Consulta la
[organización y guía de migración](docs/architecture-migration.md).

La nueva fachada `AutoCad` permite automatizar objetos ActiveX: propiedades,
métodos, iteración de entidades, transformaciones, capas, bloques y tablas.
Consulta [la guía de automatización](docs/automation.md) y el ejemplo
[`examples/automation.ts`](examples/automation.ts). Requiere actualizar el bridge.

Para ejecutar archivos desde AutoCAD/Civil 3D usa `CADRUN`. Los nuevos servicios
de selección, curvas, sesiones por documento, transacciones, bloques, eventos,
metadatos y geometría avanzada se explican en [servicios avanzados](docs/servicios-avanzados.md).
El ejemplo [`examples/desde-cad.ts`](examples/desde-cad.ts) está preparado para ese comando.

```ts
import { AutoCad } from '@app-alba/autocad-client';

const cad = new AutoCad();
await cad.connect();

try {
  const walls = await cad.entities.byLayer('MUROS');
  console.log(walls);
} finally {
  await cad.close();
}
```

La entrada integral está en `../structural-analysis/examples/ejecutar-proyecto.ts`;
su configuración de dibujos está en `../structural-analysis/examples/project/06-drawings.ts`.
El ejemplo `examples/workflows/areas-y-secciones.mjs` muestra el uso independiente.

## Angulo del hatch

En `TributaryAreaDrawer`, usa `hatch: { enabled: true, pattern: 'ANSI31', angleDegrees: 30 }`.
En `CadDrawing`, usa `drawing.hatch(contorno, 'ANSI31', 1, { angle: Math.PI / 6 })`.
La llamada directa recibe radianes; el trazador de areas convierte sus grados al protocolo.
El angulo rota el patron respecto de su orientacion
original; no es necesariamente el angulo absoluto de sus lineas. `SOLID` es un
relleno uniforme y su rotacion no tiene efecto visual.

## Planta junto a las areas tributarias

En las opciones de dibujo configura:

```js
{
  position: { offsetX: 25, offsetY: 0 },
  plan: {
    enabled: true,
    layers: [{name:'MUROS_X'}, {name:'MUROS_Y'}, {name:'DINTELES'}, {name:'COLS'}, {name:'ALFEIZARES'}],
    layer: {name:'PLANTA_TRIBUTARIA',color:7},
  },
}
```

Indica solo las capas que quieras copiar. Se reproducen sus lineas y polilineas
con el mismo desplazamiento de las areas; no las secciones transformadas.
La replica se dibuja en su propia capa de salida, distinta de las capas originales;
sus copias no reciben tags. No se agrupa en bloques. La validacion impide elegir
una capa original como salida de la replica.
`TributaryAreaWorkflow.run` recibe los clientes y resuelve la lectura. Si llamas
directamente al dibujante, usa `TributaryAreaDrawer.draw(drawing, resultado, opciones, query)`.
Las coordenadas de `query` deben usar la misma unidad que `resultado`; el flujo
integral del proyecto aplica automaticamente sus unidades y limites de seleccion.
Omitir `plan` o desactivar `enabled` conserva el dibujo anterior.

## Objeto de capa reutilizable

Todas las entradas de capas aceptan el mismo contrato `LayerDefinition` de
`@app-alba/layers`, reexportado por este cliente:

```ts
import { Layer } from '@app-alba/autocad-client';
import { ByLayer } from '@app-alba/autocad-client/analysis';
const muros = new Layer('MUROS_X','red');
await drawing.createLayer(muros);
await drawing.polyline(puntos,true,{layer:muros});
const geometria = await new ByLayer(muros).resolve(query);
```

Se puede usar igualmente `{name:'MUROS_X',color:'red'}`. Los nombres antiguos
como string siguen funcionando por compatibilidad. Consulta el paquete
`@app-alba/layers` para el contrato genérico y su resolución.

## Propiedades de las secciones transformadas a CSV

La función reutilizable es `WallFusionWorkflow.run(query, drawing, options)`.
Se llama con clientes conectados mediante `STARTBRIDGE`:

```ts
import { WallFusionWorkflow, ByLayer } from '@app-alba/autocad-client/analysis';
import { defaultTransverseLengthLimiter } from '@app-alba/structural-analysis';

const report = await WallFusionWorkflow.run(query, drawing, {
  transformationFactor: concrete.elasticModulus / masonry.elasticModulus,
  lengthLimiter: defaultTransverseLengthLimiter,
  sources: {
    mainWalls: new ByLayer('MUROS_X'),
    transverseWalls: new ByLayer('MUROS_Y'),
    endElements: new ByLayer('COLS'),
    output: 'OUTPUT_X',
  },
  outputDirectory: 'C:/Proyectos/ALBA/artifacts/wall-fusion',
  analysisId: 'planta-01',
  lengthUnit: 'm',
  draw: false,
  drawOptions: { offsetX: 0, offsetY: -10, layer: 'OUTPUT_X', layerColorIndex: 7 },
});
// report.filePath, report.wallCount, report.results
```

Genera **un único CSV con todos los muros**, una fila por muro, en
`wall-sections-planta-01.csv` dentro de la carpeta indicada. El ejemplo usa los layers `MUROS_X`,
`MUROS_Y` y `COLS`; los muros principales de `MUROS_X` son las filas exportadas.
Pasa los selectores en `sources` para cada llamada; cada análisis puede usar
layers distintos dentro del mismo script. `draw: false` permite exportar sin dibujar.
Cada análisis puede pasar `drawOptions` con `offsetX`, `offsetY`, `layer` y
`layerColorIndex`. Si se omiten, los offsets son cero, el layer es `sources.output`
y el color del layer es 7. Las opciones de dibujo no alteran las propiedades
geométricas exportadas al CSV.

Para analizar ambas direcciones y producir **un solo CSV**, pasa
`directions: 'both'`. Se calculan primero `mainWalls` con `transverseWalls`,
y después se intercambian sus roles. Se usa una conexión y se consultan los
selectores una sola vez. La fusión y la exportación reutilizan los mismos
módulos que el análisis de una dirección; no se concatenan archivos CSV.

```ts
const report = await WallFusionWorkflow.run(query, drawing, {
  transformationFactor: concrete.elasticModulus / masonry.elasticModulus,
  lengthLimiter: defaultTransverseLengthLimiter,
  sources: {
    mainWalls: new ByLayer('MUROS_X'),
    transverseWalls: new ByLayer('MUROS_Y'),
    endElements: new ByLayer('COLS'),
    output: 'OUTPUT',
  },
  directions: 'both',
  outputDirectory: 'C:/Proyectos/OUT',
  analysisId: 'analisisXY',
  lengthUnit: 'm',
  drawOptions: { offsetX: 0, offsetY: -10, layer: 'OUTPUT_X' },
  reverseDrawOptions: { offsetX: 10, offsetY: -10, layer: 'OUTPUT_Y' },
});
// Un archivo wall-sections-analisisXY.csv con todos los muros X e Y.
```

`reverseDrawOptions` sobreescribe las opciones de dibujo para la segunda
dirección. Si se omite, ambas se dibujan con `drawOptions`, lo que permite
mostrar el plano completo en una misma posición. `directions: 'main'` (por
defecto) mantiene el análisis de una sola dirección. Si un handle aparece en
ambos selectores, el modo `both` lo rechaza para evitar filas duplicadas.

La coordinación reutilizable está en `WallFusionWorkflow.run(query, drawing,
options)`, exportada desde `@app-alba/autocad-client`. El ejemplo solo conecta
AutoCAD, establece valores predeterminados y delega en ese módulo. Su llamada
de ejemplo ahora ejecuta `analisisXY`, reemplazando las dos llamadas duplicadas.

`analysisId`, `lengthUnit` y `outputDirectory` son parámetros obligatorios del
módulo. Una carpeta relativa se resuelve desde el directorio de ejecución.
La carpeta se crea si no existe. Un CSV existente se sobrescribe por defecto;
puedes pasar `overwrite: false` al módulo para impedirlo.
La función devuelve la ruta absoluta del CSV. El CSV se guarda antes del dibujo, por
lo que permanece disponible si posteriormente falla el dibujo.

El CSV contiene el tag del muro y los resultados de la clase `Polygon` de
`@rolandoauqui99/geometry-ts`, con estas columnas:

```text
muro,A,xc,yc,Ix,Iy,J,rx,ry,p,kx,ky
```

Todas se obtienen llamando a los métodos de esa clase. No se implementan
fórmulas propias de propiedades geométricas. `kx/ky` son los factores de
corrección por cortante. Se omiten `xSpan/ySpan` del reporte.
`xc/yc` son los centroides geométricos locales: X sigue el lado más largo del muro original y Y es
perpendicular, girado 90 grados antihorario. El origen es la esquina inferior
izquierda de la envolvente de la sección transformada en esos ejes. Se calculan
con `Polygon` sobre el contorno girado y restando sus mínimos locales.
Las demás propiedades conservan los ejes globales del plano, antes del
desplazamiento de dibujo. Los mínimos y máximos no se exportan.
Las inercias `Ix/Iy` son centroidales según la biblioteca, y `J` es polar.

No se incluyen metadatos del análisis, handles ni una segunda tabla
local. La columna `tag` usa el handle cuando falta el tag. Las filas se ordenan
por tag (o handle si no hay tag), con handle como
desempate. `analysisId` se utiliza para el nombre del archivo. La unidad y
el factor de transformación continúan siendo parámetros del flujo, pero no
se escriben en el CSV. No hay conversión de unidades.

Se unen los contornos sólidos de cada muro antes de construir `Polygon`.
La versión instalada de esa clase admite un único contorno sin huecos:
si la unión produce partes separadas o huecos, se detiene la exportación
indicando el handle del muro. Una geometría inválida o un resultado no finito
tampoco genera un archivo. No se descartan partes ni se sustituyen los
cálculos de la biblioteca por fórmulas propias.

El formato usa coma, punto decimal, UTF-8 con BOM y finales CRLF. Se escapan
comillas, comas y saltos de línea en los tags; los tags que podrían interpretarse
como fórmulas reciben un apóstrofo inicial. Si Excel no
separa las columnas automáticamente, importa el archivo seleccionando coma
como delimitador.

La función pública reutilizable `exportWallSectionsCsv` está implementada en
`src/export/WallSectionCsvExporter.ts` y exportada por `@app-alba/autocad-client`.
Puede usarse desde cualquier módulo Node.js del proyecto (scripts, backend o
proceso principal de Electron), sin conectarse a AutoCAD ni dibujar. Recibe los
resultados calculados y la carpeta; devuelve ruta absoluta, cantidad de muros
e identificador del análisis. El cálculo y la serialización permanecen en
`src/analysis/WallSectionCsv.ts`, con `wallSectionProperties` y `wallSectionsCsv`
disponibles si solo se necesita calcular o generar el contenido en memoria.

Para reutilizar la exportación de un análisis ya calculado:

```ts
import { exportWallSectionsCsv } from '@app-alba/autocad-client/reports';
const report = await exportWallSectionsCsv(results, {
  outputDirectory: 'C:/Proyectos/ALBA/artifacts/wall-fusion',
  fileName: 'planta-01.csv', // Opcional; por defecto wall-sections-<analysisId>.csv.
  analysisId: 'planta-01',
  generatedAt: new Date().toISOString(),
  lengthUnit: 'm',
  transformationFactor,
  tags: mainWallTags,
});
console.log(report.filePath, report.wallCount);
```

## Areas tributarias

`TributaryAreaService.analyze(query, options)` obtiene muros y dinteles mediante
los selectores por layer/tag, detecta los paños cerrados y calcula las regiones.
`TributaryAreaDrawer.draw(drawing, result, options)` las dibuja. La entrada integral
en `../structural-analysis/examples/ejecutar-proyecto.ts` configura ambas operaciones.

Con `labels.enabled: true` los textos quedan centrados horizontal y verticalmente
en el centroide de cada región. La altura predeterminada es `0.10`, configurable
con `labels.height`. La alineación requiere el bridge compilado con soporte de
`alignment: 'middle-center'`; después de actualizar un DLL cargado hay que
reiniciar AutoCAD y volver a cargarlo.

Las opciones de `drawOptions` se agrupan por responsabilidad (importa
`HatchPatterns` desde `@app-alba/autocad-client`):

```ts
drawOptions: {
  position: { offsetX: 0, offsetY: 0 },
  boundary: { enabled: true, layer: 'AREAS', colorIndex: 7 },
  labels: {
    enabled: true,
    showSupportTag: false,
    decimals: 2,
    unit: 'm²',
    height: 0.08,
    alignToLongestSide: true,
  },
  hatch: {
    enabled: true,
    pattern: HatchPatterns.SOLID,
    colors: [1, 2, 3, 4, 5, 6],
    scale: 1,
    angleDegrees: 0,
  },
}
```

El texto completo usa justificación central horizontal y vertical; el
centroide es su punto de alineación, no el comienzo de la cadena.
Por defecto se orienta según el lado más largo de la región, manteniendo la
lectura entre -90 y 90 grados; `labels.alignToLongestSide: false` lo deja horizontal.
`labels.unit` es el sufijo visible (`'m2'`, `'m²'`, etc.); `''` lo oculta. Solo cambia
el texto mostrado, sin convertir el valor calculado ni modificar el CSV.

`hatch.colors` usa índices ACI (1..255), repitiendo la paleta para las regiones
siguientes; una paleta de un color da relleno uniforme. `hatch.layer` permite
separar los rellenos del contorno y `labels.layer` permite separar los textos.
Por defecto se usan los sufijos `_HATCH` y `_AREAS` del layer del contorno.
Los rellenos se envían al fondo del dibujo y no crean contornos duplicados.

`HatchPatterns` ofrece `SOLID`, `ANSI31`, `ANSI32`, `DOTS`, `CROSS`, `NET` y
`AR_CONC` (valor `AR-CONC`), verificados en la instalación local. También se puede
pasar el nombre de otro patrón predefinido disponible en AutoCAD. Un patrón
no instalado produce un error del bridge. `scale` controla la separación del
patrón y `angleDegrees` su giro; para `SOLID` no tienen efecto visual.

Si se omite `hatch`, no se rellena; si se omite `labels`, no se dibuja texto.
`boundary.enabled: false` permite ocultar el contorno. Los offsets de `position`
se aplican a rellenos, contornos y etiquetas por igual. Esta estructura
reemplaza las opciones planas anteriores; el ejemplo ya está migrado.
Los colores por entidad y el orden de fondo requieren el DLL actualizado.

También exporta un único CSV con columnas `muro,area_tributaria`, sumando las
áreas ya calculadas de todos los paños por handle de soporte (muro o dintel
si aparece en los resultados). Dos soportes con el mismo tag no se fusionan.
Sin tag se muestra el handle. Las áreas conservan la unidad cuadrada del
dibujo: si el plano está en metros, se exportan m². No se recalcula geometría.

En la llamada `analizarAreasTributarias(options)` del ejemplo puedes configurar
`analysis` (sources, comportamiento de losa y tolerancias), `outputDirectory`,
`analysisId`, `fileName`, `overwrite`, `draw` y `drawOptions`. Todos son parámetros
TypeScript. El ejemplo guarda en `C:/Proyectos/OUT`, con nombre
`tributary-areas-areas-tributarias.csv`; cambia esos parámetros para cada análisis.

Para exportar un resultado existente desde cualquier módulo Node.js del proyecto:

```ts
import { exportTributaryAreasCsv } from '@app-alba/autocad-client/reports';

const report = await exportTributaryAreasCsv(result, {
  outputDirectory: 'C:/Proyectos/OUT',
  analysisId: 'planta-01',
  overwrite: true,
});
// report.filePath: .../tributary-areas-planta-01.csv
```

`exportTributaryAreasCsv` reutiliza el mismo guardado CSV que las secciones de
muros. `tributaryAreasCsv(result)` genera solo el contenido en memoria y
`tributaryAreaRows(result)` devuelve las filas agregadas. Los avisos del análisis
permanecen en `result.warnings` y no se escriben como filas de datos.

## Centro de masa en planta

`examples/workflows/centro-masa-planta.ts` calcula el centro de masa usando
muros, dinteles, losas, tarrajeo en ambas caras y vigas soleras. Para una losa
unidireccional se configura `selfWeightPerArea`; para una bidireccional se usa
el espesor y el peso especifico del concreto.

El metrado se selecciona inyectando `SeismicFloorWeightStrategy` o
`AxialFloorWeightStrategy`. La estrategia sismica usa la semisuma de las
alturas de los niveles adyacentes (`altura de muro + espesor de losa`) y aplica
`alpha` a la sobrecarga. La estrategia axial usa la altura total indicada y el
100% de la sobrecarga. En ambos casos la sobrecarga se distribuye mediante las
areas tributarias de los muros.

Para edificios de varios pisos, `BuildingCenterOfMassService` recibe niveles
ordenados de abajo hacia arriba. Cada nivel puede tener un `wallHeight`
distinto y todos comparten `slabThickness`. El resultado contiene el centro de
masa por planta y el centro de masa combinado del edificio.

```powershell
npm run example:center-of-mass
```
