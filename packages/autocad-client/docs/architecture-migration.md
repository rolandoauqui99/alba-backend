# Organización y migración de la API CAD

La automatización general se implementa en `cad-ts`; `autocad-client` es su entrada pública y contiene adaptadores CAD de ingeniería optativos. Los algoritmos permanecen en `analysis-core`, y la infraestructura de reportes en `reporting`.

## Entradas públicas

```ts
import { AutoCad, Layer } from '@app-alba/autocad-client';
import { AutoCadAnalysisGeometry, WallFusionWorkflow } from '@app-alba/autocad-client/analysis';
import { ByLayer } from '@app-alba/analysis-core';
import { exportWallSectionsCsv } from '@app-alba/autocad-client/reports';
```

La raíz no importa análisis ni reportes. `/analysis` no carga `reporting`; el workflow importa el exportador dinámicamente únicamente cuando se pide CSV. `/reports` carga los adaptadores de publicación. `/ui` conserva la API nativa de interfaces. `/core` sigue funcionando como alias obsoleto de la raíz.

Para migrar una importación antigua combinada puede usarse temporalmente `/legacy`, que reexporta CAD, ingeniería y CSV. **La raíz ya no reexporta los símbolos de ingeniería ni CSV**: hay que cambiar estas importaciones externas a las entradas anteriores. Mantener esas reexportaciones en la raíz obligaría a cargar sus dependencias y frustraría la separación.

Las rutas `cad-ts/internal/*` se han cerrado. Los consumidores deben usar los contratos y símbolos públicos. Las fachadas de archivos anteriores conservadas en el código fuente reexportan estos símbolos sin duplicar sus implementaciones.

## Servicios de sesión

| Responsabilidad | API |
|---|---|
| Capas | `session.layers.getAll/create/get/update/setCurrent/remove` |
| Bloques | `session.blocks.list/define/insert/inspect/setAttributes/setDynamicProperties/contents` |
| Etiquetas existentes de TAGENTITY | `session.metadata.tags.set/getMany` |
| XData y registros | `session.metadata` |
| Estilos | `session.styles.text.define`, `session.styles.dimensions.define` |
| Lectura general, creación y edición | `session.entities.read/byLayer/listByLayer/create/edit/clearModel` |
| Polilíneas con bulges y anchos | `session.polylines.create` |
| Sólidos | `session.solids.create/boolean` |
| Superficies y regiones | `session.surfaces.create` |
| Cotas avanzadas | `session.annotations.create` |
| Operaciones de curvas | `session.curves.intersections/offset/split/trim/closestPoint/transform` |
| Selección individual | `session.selection.single` devuelve objeto ActiveX y punto; conserva sus errores/cancelación |
| Selección múltiple | `session.selection.select` devuelve handles y estado `ok/empty/cancelled` |

`layers.get` devuelve el objeto de tabla de capas. `layers.update` permite nombre, color, encendido, congelado, bloqueo, ploteo y tipo de línea. AutoCAD aplica las restricciones al modificar o eliminar capas; la API no las evade. `getAll` conserva la información disponible en el bridge actual.

Las creaciones especializadas comparten un único codificador nativo; las operaciones y tipos admitidos son los existentes. `drawing` conserva las primitivas sencillas; `entities.create` permite también hatch y spline. No es necesario recompilar la DLL para este cambio de organización del cliente.

## Métodos obsoletos

| Anterior | Reemplazo |
|---|---|
| `geometry.getLayers()` | `layers.getAll()` |
| `drawing.createLayer()` | `layers.create()` |
| `geometry.getBlocks()` | `blocks.list()` |
| `drawing.defineBlock/insertBlock()` | `blocks.define/insert()` |
| `drawing.tagEntity()` | `metadata.tags.set()` |
| `geometry.getTagsByHandles()` | `metadata.tags.getMany()` |
| `drawing.defineTextStyle()` | `styles.text.define()` |
| `drawing.defineDimStyle()` | `styles.dimensions.define()` |
| `curves.read/byLayer()` | `entities.read/byLayer()` |
| `geometry.getEntitiesByLayer()` | `entities.listByLayer()` |
| `drawing.clearModel()` | `entities.clearModel()` |
| `advanced.create()` | `entities.create()` o la familia especializada |
| `advanced.boolean()` | `solids.boolean()` |
| `session.select()` | `selection.single()` |

Estos métodos tienen `@deprecated` y delegan en los nuevos propietarios. No se eliminarán sin una futura versión incompatible documentada. Las APIs ActiveX de bajo nivel (`model`, `paper`, objetos COM) permanecen disponibles y mantienen sus retornos.

## Geometría CAD frente a geometría para análisis

```ts
const exact = await session.entities.byLayer('MUROS');
const query = new AutoCadAnalysisGeometry(session);
const polygons = await new ByLayer('MUROS').resolve(query);
```

`CadEntitySnapshot` conserva la representación nativa general. `AutoCadAnalysisGeometry` adapta explícitamente la proyección reducida del bridge al contrato `GeometryQuery` de análisis. No pretende discretizar arbitrariamente cualquier entidad CAD; conserva las limitaciones existentes de lectura para análisis. `session.geometry` permanece como adaptador antiguo de compatibilidad. Los consumidores de dominio usan `GeometryQuery`, sin depender de la clase concreta del cliente.

## Cálculo, dibujo y CSV independientes

```ts
const options = {
  sources: {
    mainWalls: new ByLayer('MUROS_X'),
    transverseWalls: new ByLayer('MUROS_Y'),
    endElements: new ByLayer('COLUMNAS'),
  },
  transformationFactor: 6,
  lengthLimiter: (thickness: number, available: number) =>
    Math.min(available / 2, 6 * thickness),
};

const result = await WallFusionWorkflow.calculate(query, options);

await WallFusionWorkflow.run(query, session.drawing, {
  ...options,
  drawOptions: { layer: 'SECCIONES', offsetX: 25 },
});

await WallFusionWorkflow.run(query, session.drawing, {
  ...options,
  draw: false,
  export: { outputDirectory: 'C:/resultados', analysisId: 'ensayo', lengthUnit: 'm' },
});
```

El factor y el criterio del ejemplo son entradas explícitas de demostración, no una prescripción de diseño. `calculate` no requiere dibujo ni rutas. `run` dibuja por defecto y no exporta si se omite `export`. El directorio `outputDirectory` antiguo todavía solicita explícitamente el CSV y conserva los campos de retorno anteriores. Las opciones nuevas devuelven `report` solamente cuando se exporta. Los algoritmos no conocen nombres de archivo ni formatos CSV.

## Dependencias y distribución local

Los selectores `ByLayer`, `ByTag` y `CombinedSelector` pertenecen a `analysis-core`: trabajan con `GeometryQuery` sin conexión a AutoCAD. La entrada CAD mantiene sus reexportaciones de compatibilidad. `building-analysis` ya no depende de `autocad-client`, y los adaptadores de este último reutilizan las capas públicas de `cad-ts` sin declarar otra dependencia directa de `layers`.

`analysis-core` y `reporting` dejaron de ser dependencias de producción obligatorias de `autocad-client`: son peers opcionales y dependencias de desarrollo del workspace para compilar los adaptadores. No se restauró ni instaló ningún paquete eliminado.

Para distribuir ingeniería incluye explícitamente los paquetes locales `analysis-core`; para CSV incluye también `reporting`, con sus dependencias correspondientes. El grafo de empaquetado general no añade estos peers opcionales automáticamente. El constructor del workspace sí ordena las dependencias de desarrollo locales para compilar desde un checkout limpio.

Los tests verifican delegaciones, alcance por documento, separación de imports con dependencias prohibidas y ausencia de ciclos de ejecución entre los módulos CAD.
