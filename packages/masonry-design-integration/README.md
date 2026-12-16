# Adaptadores de diseño para APP-ALBA

Este paquete conecta `@rolandoauqui99/masonry-design` con `peru-rne` y resultados normalizados de `structural-core`, sin importar SDKs de programas externos.

- `RneE070RulesAdapter`: demandas de muros y confinamiento.
- `RneE060RulesAdapter`: requisitos y verificación de dinteles secundarios.
- `RneMasonryRules`: selección por tipo físico de elemento mediante composición.
- `AnalysisResultsAdapter`: conversión centralizada, asociación elemento/muro/nivel y conservación de registros concurrentes.
- `ManualTemplateService`: plantilla editable explícitamente sin verificar.
- `createMasonryDesign`: composición de requisitos, generación, verificación y ranking.

La importación de muros requiere declarar sismo moderado/severo, Vm y aportes gravitatorios. No usa el axial de la barra equivalente como carga de una columna de confinamiento. Para dinteles requiere resultados de estación con signos, ejes locales, signo del momento y declaración de combinaciones últimas concurrentes. Rechaza envolventes independientes Max/Min, casos sin convergencia y asociaciones ambiguas. `sourceRecordId` conserva estaciones coincidentes de distintos elementos/pasos.

Las unidades de origen y destino se declaran explícitamente. El núcleo recibe números coherentes F–L (momentos F·L y tensiones F/L²), sin metadatos ni conversiones. `createMasonryDesignInUnits({force:"N",length:"mm"})` prepara las constantes dimensionales de la norma. `createMasonryDesign(parameters)` permite inyectarlas directamente como números. `AnalysisResultsAdapter(targetUnits)` convierte acciones y estaciones al destino. `defaultDesignConfiguration(context)` convierte un ejemplo de referencia, nunca los datos de un usuario. Los resultados y configuraciones son serializables. El contrato actual es `masonry-design/2`; los archivos v1 requieren migración explícita.

Desde la raíz de APP-ALBA: `npm run build:masonry`, `npm run test:masonry`.

Documentación de alcance, uso y referencias: `../../../libs/masonry-design/README.md`.


## Frontera de detallado CAD

Los archivos de configuración usan `masonry-configuration/1` y los resultados `masonry-result/1`: ambos guardan `units` fuera del núcleo numérico. El worker devuelve el contexto de su solicitud y Electron lo conserva al exportar. Los archivos sin contexto se rechazan. La vista actual usa N–mm y rechaza documentos de otro sistema hasta que se conviertan explícitamente; la clave anterior de preferencias se conserva y se informa que requiere migración.

El adaptador prepara geometría para el futuro dibujante; no crea entidades CAD ni cambia el diseño:

```ts
import {
  createDesignDetailSource,
  DesignDetailUnitsAdapter,
  readDrawingLengthUnit,
} from '@app-alba/masonry-design-integration';

// artifact es el resultado exportado: { schema, units, configuration, output }.
// Solo una alternativa VERIFIED puede prepararse para detallado.
const source = createDesignDetailSource(
  artifact.output.result.alternatives[0],
  artifact.units,
);
const drawingUnit = await readDrawingLengthUnit(
  () => session.doc.call<number>('GetVariable', 'INSUNITS'),
);
const geometry = new DesignDetailUnitsAdapter().convert(source, drawingUnit);
// geometry.section, geometry.element y geometry.reinforcement están en drawingUnit.
```

Se convierten longitudes, diámetros físicos/nominales, áreas, coordenadas, anclajes, zonas y estaciones. Los identificadores, ángulos y conteos se conservan. No se incluyen solicitaciones ni verificaciones en la geometría convertida: permanecen intactas en el resultado de origen. Las etiquetas de diámetros podrán usar una unidad de presentación distinta de las coordenadas del DWG.

`INSUNITS=0` (sin unidades) o una unidad no soportada produce un error explícito. Leer INSUNITS no reescala entidades existentes ni puede detectar un DWG dibujado con una escala distinta de la declarada. El usuario debe mantener coherentes sus coordenadas y esa declaración.

Los esquemas fuente y geometría son diferentes para impedir una conversión doble accidental. Las operaciones crean copias independientes. El adaptador no asigna punto de inserción, escala de papel, capas ni estilos: esas responsabilidades corresponderán al dibujante y a la presentación.


## Catálogo comercial peruano

`defaultDesignConfiguration` conserva su catálogo ilustrativo editable por compatibilidad; los catálogos guardados no se reemplazan ni se renombra un armado ya calculado. Para un proyecto nuevo configura explícitamente:

```ts
import {defaultDesignConfiguration,peruReinforcementCatalog} from '@app-alba/masonry-design-integration';
const context = {force:'N',length:'mm'} as const;
const configuration = defaultDesignConfiguration(context);
configuration.catalog = peruReinforcementCatalog(context, {
  available: ['6 mm','8 mm','3/8"','12 mm','1/2"','5/8"','3/4"','1"'],
  longitudinal: ['8 mm','3/8"','12 mm','1/2"','5/8"','3/4"','1"'],
  transverse: ['6 mm','8 mm','3/8"'],
});
```

El diseñador enumera exclusivamente las barras disponibles para el uso seleccionado, verifica sus áreas, espaciamientos, anclajes y requisitos normativos, y ordena las alternativas verificadas según las prioridades del proyecto. No calcula diámetros libres ni redondea 9.525 mm a 10 mm. No sustituye un resultado existente por otro diámetro sin volver a diseñar/verificar.

Los diámetros nominales y áreas se basan en la hoja de producto del fabricante [Aceros Arequipa F171/04/JUL26](https://acerosarequipa.com/sites/default/files/fichas/2026-10/HT_Fierro_Corrugado_Binorma%20F171_04_JUL%2026_compressed.pdf). Se conservan las áreas tabuladas (por ejemplo 71 mm² para 3/8 y 129 mm² para 1/2), en lugar de sustituirlas por valores de un diámetro métrico vecino. Las unidades se convierten en esta fábrica, nunca en el núcleo.

La entrada `1/4"` es distinta de `6 mm`: nominalmente son 6.35 y 6 mm. Queda deshabilitada por defecto porque no figura en la tabla de corrugados utilizada como referencia. Para habilitarla, el consumidor debe confirmar el producto del proveedor y declarar `confirmedQuarterInch: {diameterMm:6.35,areaMm2:31.67}` junto con su disponibilidad. Ese dato no acredita por sí solo el tipo de acero, su adherencia ni su fy: el material declarado en el proyecto debe corresponder al producto real. No se equipara automáticamente una barra lisa con una corrugada.

Las listas longitudinal/transverse expresan la selección comercial del proyecto; no autorizan una barra que la norma rechace. La fábrica no impone fy ni restricciones normativas nuevas. El rango completo de diámetros del fabricante y sus existencias pueden cambiar; la lista de disponibilidad se declara para cada proyecto.
