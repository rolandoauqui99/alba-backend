# CAD Detailing — APP-ALBA

Paquete independiente: `@app-alba/cad-detailing`. No depende de Electron ni modifica sus pantallas. Dibuja los resultados ya verificados del diseño de columnas de confinamiento, soleras y dinteles. No resuelve ni dimensiona estructuras.

## Arquitectura

```
DesignResultDocument / DesignDetailSource
  → MasonryResultsAdapter + DesignDetailUnitsAdapter existente
  → DetailMember (números coherentes, CAD-neutral)
  → Generadores de planta, perfil, sección y detalles
  → LayoutPlanner → DrawingScene
                    ├─ SvgSceneRenderer (sin AutoCAD)
                    └─ CadTsDrawingAdapter → cad-ts → AutoCAD/Civil 3D
```

- `src/core`: contratos gráficos, generadores, cotas gráficas, distribución y vista previa. Sin SDK, normativa, unidades ni motores de análisis.
- `src/adapters/MasonryResultsAdapter.ts`: lee resultados reales, conserva identificadores y adapta la geometría mediante el conversor existente.
- `src/adapters/DetailPresentation.ts`: unidades de rotulación y tamaños de presentación configurables.
- `src/adapters/CadTsDrawingAdapter.ts`: traduce la escena y actualiza exclusivamente sus bloques.
- `src/cli.ts`: integra la ejecución por consola en APP-ALBA.

## Compilar y ejecutar

Desde la raíz del repositorio:

```powershell
npm run build:details
npm run test:details
```

Después de la primera compilación, para reconstruir solo este paquete:

```powershell
npm run build --workspace @app-alba/cad-detailing
```

Usa el archivo `confinamiento.resultados.json` exportado por el diseño (`schema: masonry-result/1`, con unidades explícitas). No admite archivos de requisitos sin armado ni alternativas no verificadas.

Preparar vistas sin AutoCAD:

```powershell
npm run details:draw -- --input "C:\ruta\confinamiento.resultados.json" --id "N1-C1" --drawing-unit mm --output "C:\ruta\Detalles"
```

Enviar a AutoCAD con el bridge de `cad-ts` cargado y STARTBRIDGE activo:

```powershell
npm run details:draw -- --input "C:\ruta\confinamiento.resultados.json" --id "N1-C1" --cad --output "C:\ruta\Detalles"
```

En modo CAD lee INSUNITS y solicita el punto de inserción (WCS Z=0), salvo que se configure. Un DWG sin unidades o con una unidad no soportada produce error; no se adivina su escala. Siempre se generan `details.scene.json` y `details.svg`; una escritura CAD exitosa agrega `details.cad.json` con los handles y el resumen de actualización.

`--input` puede repetirse para varios elementos. `--alternative 0,2,0` elige, por orden de archivo, alternativas verificadas. `--id` identifica el conjunto: **reutiliza el mismo ID para actualizarlo**; otro ID crea un conjunto independiente.

## API de composición

```ts
import { readDrawingLengthUnit } from '@app-alba/masonry-design-integration';
import { MasonryDetailWorkflow, defaultDetailOptions } from '@app-alba/cad-detailing/masonry';
import { CadTsDrawingAdapter, defaultDetailLayers } from '@app-alba/cad-detailing/cad-ts';
import { SvgSceneRenderer } from '@app-alba/cad-detailing';

const drawingUnit = await readDrawingLengthUnit(
  () => session.doc.call<number>('GetVariable', 'INSUNITS'),
);
const options = defaultDetailOptions('N1-C1', drawingUnit);
const scene = new MasonryDetailWorkflow().prepareDocuments([document], drawingUnit, options);
const svg = new SvgSceneRenderer().render(scene); // Misma escena, sin SDK en el renderizador.
await new CadTsDrawingAdapter().draw(session, scene, {
  insertion: { x: 40, y: 0 },
  layers: defaultDetailLayers(),
});
```

`prepare` recibe fuentes `DesignDetailSource` en memoria. `prepareDocuments` recibe exportaciones completas y admite tanto búsqueda automática como verificación manual. Para detalles aportados por otras aplicaciones, el núcleo público recibe `DetailMember[]`; no exige el esquema de albañilería.

## Vistas y configuración

- **Planta local:** posición de barras y estribos respecto al elemento.
- **Elevación/perfil:** estaciones reales, barras proyectadas, prolongaciones inicial/final, estribos de juntas y cimentación cuando existen en el resultado, y empalmes explícitos.
- **Sección:** contorno, barras con su diámetro físico, estribo con dobleces, ejes, cotas y recubrimiento.
- **Detalles:** gancho desarrollado con ángulo, diámetro interior y cola reales. Las conexiones se dibujan únicamente si se aportan sus trayectorias explícitas.
- **Planta de conjunto:** se genera solo con posiciones reales. Para soleras/dinteles, `placement.origin` es el inicio del eje; para columnas es el centro de la sección. `rotation` está en radianes. Todas las posiciones se expresan en las unidades del DWG.

Las vistas usan escalas gráficas independientes (por defecto planta/perfil 1:25, sección 1:10, gancho 1:2). Las cotas conservan las longitudes físicas originales: no se miden los trazos reducidos. Se representan mediante líneas, marcas y texto CAD editables dentro del bloque; **no son DIMENSION asociativas**. La escala no configura una impresora, layout o viewport.

Con `--config dibujo.json` puedes configurar:

```json
{
  "drawing": {
    "views": ["plan", "profile", "section", "details"],
    "scales": { "plan": 0.04, "profile": 0.04, "section": 0.1, "details": 0.5 },
    "textHeight": 2.5,
    "gap": 12,
    "rowWidth": 360,
    "dimensionOffset": 7,
    "maxPrimitives": 50000
  },
  "displayUnit": "mm",
  "decimals": 1,
  "insertion": { "x": 0, "y": 0 },
  "layers": {
    "steel": { "name": "ACERO_DISENO", "color": "#CC3333" },
    "ties": { "name": "ESTRIBOS_DISENO", "color": 3 }
  },
  "placements": {
    "[\"N1\",\"column\",\"C1\"]": { "origin": { "x": 1000, "y": 2000 }, "rotation": 0 }
  }
}
```

Los tamaños de este ejemplo son **coordenadas DWG en mm**; cambia coherentemente los tamaños si usas metros. El preset convierte estos tamaños automáticamente a la unidad declarada cuando no se sobrescriben. `displayUnit` afecta exclusivamente etiquetas. `masonryDetailId(level, kind, elementId)` devuelve la clave estable para suministrar ubicaciones desde otra integración.

El layout considera contornos y textos; coloca vistas sin superponer sus rectángulos envolventes. Si una vista excede el ancho solicitado, lo informa y conserva su escala, sin reducirla silenciosamente.

## Actualizaciones y seguridad del dibujo

Se escribe un bloque propietario con prefijo determinista derivado del ID del conjunto y un hash de su contenido. La inserción nueva y el borrado de las anteriores se ejecutan en una única transacción nativa y un grupo Undo. Una falla de la transacción conserva el dibujo anterior. Las llamadas concurrentes que comparten la conexión se serializan para ese conjunto/documento. No se borran objetos ajenos ni se utilizan etiquetas estructurales TAGENTITY. Cambiar capas, resultados o escalas reemplaza la inserción anterior. Las definiciones históricas de bloque pueden permanecer sin referencias para preservar Undo; no se ejecuta PURGE global.

## Alcance de datos

El módulo no inventa posiciones de edificio, hormigón de cimentación, empalmes, geometría de nudos ni formas de anclaje longitudinal que el diseño no contenga. Las extensiones longitudinales se muestran rectas con los valores disponibles; el gancho transversal se muestra como detalle desarrollado, sin imponer una esquina de cierre que no esté definida. Un booleano de empalme no define su geometría: el núcleo exige registros explícitos `splices`, asociados al ID de una barra y a sus estaciones reales. Las conexiones requieren trayectorias suministradas en `connections`. El adaptador actual de albañilería no las genera de la nada.

El módulo cubre los tres tipos actualmente producidos por masonry-design y sus secciones rectangulares. Otros tipos de cimentación o secciones requieren resultados y adaptadores propios; no se presentan como detalles calculados.

## Verificación

`tests/detailing.test.mjs` utiliza resultados reales de diseño verificado de los tres elementos, comprueba escalas, geometría de barras y ganchos, layout sin colisiones, independencia de unidades/SDK y generación SVG. `tests/cad-ts.test.mjs` utiliza la clase **CadSession real** de cad-ts sobre transporte simulado: verifica el protocolo, capas, reemplazo sin duplicados, aislamiento de objetos ajenos, transacción y concurrencia. No sustituye una validación dentro de una instalación real de AutoCAD.


## Ejecutar desde CADRUN

Después de compilar el módulo, carga `APP-ALBA/scripts/cadrun/detalles-diseno.ts` mediante CADRUN. Solicita la ruta del resultado JSON, la alternativa si hay varias y el punto de inserción. Lee INSUNITS del dibujo activo y reutiliza la identidad del elemento/nivel para actualizar sus detalles. El archivo es un punto de entrada al módulo completo, no una implementación paralela. Las solicitudes interactivas no tienen un timeout que interrumpa la selección del usuario.


## Demostración comercial validada en AutoCAD

`examples/demo-peru.mjs` diseña una columna, una solera y un dintel con un catálogo comercial explícito, conserva sus resultados verificados y genera sus detalles. Ejecuta `node packages/cad-detailing/examples/demo-peru.mjs` para preparar los archivos. Con `--cad` crea o reutiliza exclusivamente `DEMO-DETALLES-PERU.dwg`, dibuja, repite la actualización para comprobar que no duplica la inserción, lee las entidades nativas, guarda el DWG y aplica Zoom Extents.

La demostración genera 12 vistas y una única inserción del conjunto; los recuentos nativos actuales se guardan en el comprobante de ejecución. El comprobante está en `artifacts/live-peru/native-receipt.json`; el DWG y los JSON verificados están en esa misma carpeta. El archivo de trabajo del usuario no se modifica. Las etiquetas comerciales se conservan solo si coinciden con el diámetro numérico; un catálogo personalizado no se renombra por proximidad a otro diámetro.


## Detallado técnico y estilos

La escena incluye cotas semánticas (valor físico independiente de la escala), marcas B01/B02 y E01, llamadas A-A, cuadros de barras, recubrimientos, zonas de estribos, prolongaciones y longitudes de desarrollo **requeridas por el informe verificado**. La longitud recta del cuadro corresponde al tramo más sus prolongaciones suministradas; no es una longitud de corte para barras dobladas. Se dibujan dobleces de estribos con el diámetro interior real y un detalle independiente del gancho especificado. Los círculos de barras mantienen su diámetro exacto y reciben relleno SOLID.

AutoCAD recibe DIMENSION editables, HATCH y geometría nativa en capas independientes de concreto, acero, estribos, ejes, cotas, textos, títulos, símbolos, cuadros y líneas ocultas. Los pesos predeterminados son 0.50 mm para acero, 0.35 para concreto, 0.30 para estribos y 0.13 para cotas/ejes. Ejes y ocultas utilizan CENTER y HIDDEN. Los grosores son propiedades CAD de impresión, no dimensiones del elemento.

`DrawingOptions` configura alturas, escalas por vista y tipo de elemento (`elementScales`), símbolos, cotas (`textHeight`, `arrowSize`, `extensionOffset`), separaciones y apariencia del SVG. `CadRenderOptions` configura `layers`, `lineweights` (centésimas de mm de AutoCAD), `linetypes`, `textStyle` y `dimensionStyle` (nombres existentes en el DWG). En el JSON del CLI estas últimas opciones van en `cad`, por ejemplo:

```json
{
  "drawing": {
    "textHeight": 2.5,
    "elementScales": { "column": { "profile": 0.05, "section": 0.2 } },
    "dimensionStyle": { "textHeight": 2.1, "arrowSize": 1.5, "extensionOffset": 1 }
  },
  "cad": { "lineweights": { "steel": 50, "concrete": 35 }, "linetypes": { "axes": "CENTER" } }
}
```

El núcleo también acepta `beam` y `wall` mediante `DetailMember`: el muro tiene sección en planta, elevación vertical y barras transversales explícitas (`transverseBars`). Un estribo es opcional; no se añade a un muro que no lo tenga. Estos contratos no diseñan muros ni sustituyen un adaptador de sus resultados. `identification.axis`, ubicaciones, empalmes y trayectorias de conexiones se suministran explícitamente. No se deducen del nombre del muro. Sin esos datos el detalle no pretende definir nudos o anclajes de fabricación ausentes del diseño.

Convenciones de presentación consultadas: [CRSI, placing bars](https://www.crsi.org/reinforcing-basics/reinforced-concrete/placing-bars/) y [Rebar Institute, detailer](https://rebar.org/detailer/). El generador no incorpora sus reglas de diseño; utiliza marcas, cuadros y llamadas como convenciones gráficas.
