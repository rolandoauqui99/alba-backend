# Servicios avanzados y ejecución desde AutoCAD / Civil 3D

Consulta la [guía de organización y migración](architecture-migration.md) para
los servicios actuales. Las llamadas antiguas conservadas en esta guía siguen
funcionando mediante delegaciones obsoletas; para código nuevo usa `entities`,
`layers`, `styles`, `metadata.tags` y las familias especializadas.

La misma API utiliza el motor base de AutoCAD en ambos programas, en Windows.
El plugin C# trabaja dentro de CAD. Node.js ejecuta TypeScript/JavaScript en un
proceso separado y se comunica con el plugin por WebSocket. No es un intérprete
JavaScript alojado dentro del proceso de AutoCAD.

## Ejecutar un archivo desde CAD

1. Compila con `npm run build --workspace @app-alba/autocad-client` y
   `powershell -NoProfile -File bridges/AutoCAD.Plugin/build-plugin.ps1`.
2. Carga con `NETLOAD` la DLL del perfil de tu instalación. Reinicia CAD si
   ya estaba cargada una versión anterior.
3. Abre un dibujo. Ejecuta `CADRUN` y selecciona un archivo `.ts`, `.mts`, `.js` o `.mjs`.
   El comando inicia el bridge si todavía no está escuchando.

| Comando | Acción |
| --- | --- |
| `CADRUN` | Elegir el script mediante el selector de archivos. |
| `CADRUNFILE` | Introducir su ruta en la línea de comandos; admite espacios. |
| `CADRUNLAST` | Repetir el último archivo, vinculado al dibujo activo actual. |
| `CADSTOP` | Terminar el proceso Node lanzado por estos comandos. |
| `BRIDGEINFO` | Mostrar protocolo, host y ubicación de la DLL cargada. |

Node.js 24 debe estar en `PATH`. Si CAD no lo encuentra, configura `APP_ALBA_NODE`
con la ruta de `node.exe` antes de abrir CAD. El runtime ejecuta TypeScript con
tipos borrables; para sintaxis que Node no admite directamente, compila a JavaScript.
Los imports y dependencias se resuelven desde la ubicación del archivo, como en Node.
La salida se guarda en `%TEMP%/APP-ALBA-CAD/`; CAD muestra la ruta y el código de salida.
`CADSTOP` detiene Node; no deshace operaciones ya confirmadas dentro de CAD.

Ejemplo ejecutable: `packages/autocad-client/examples/desde-cad.ts`.
Crea un contorno en `DEMO_API` en el dibujo desde el que se invoca; no lo guarda.

## 1. Selección por filtros y regiones

```ts
const result = await session.selection.select({
  mode: 'crossing',
  points: [[0, 0], [10, 8]],
  types: ['LINE', 'LWPOLYLINE'],
  layers: [{name: 'MUROS_X'}, {name: 'MUROS_Y'}],
  dxf: [{code: 62, value: 3}],
});
```

Modos: `all`, `window`, `crossing`, `window-polygon`, `crossing-polygon`, `fence`,
`implied` e `interactive`. El resultado distingue `ok`, `empty` y `cancelled`.
Los tipos son nombres DXF y los filtros admiten las reglas nativas de AutoCAD,
incluidos operadores DXF `-4`. Las reglas de ventanas y visibilidad son las de CAD.
La selección espacial/interactiva requiere que el documento vinculado esté activo.
La selección `implied` conserva PickFirst y no acepta filtros adicionales.

## 2. Geometría y sistemas de coordenadas

```ts
const exact = await session.curves.read(['A99', 'AB0']);
const onLayer = await session.curves.byLayer({name: 'CONTORNOS'});
const world = await session.curves.transform(
  [[0, 0, 2]], {type: 'ocs', normal: [0, 1, 0]}, {type: 'wcs'},
);
```

La lectura conserva líneas, vértices/bulges/anchos de polilíneas, normales,
elevación, arcos, círculos, elipses y datos NURBS de splines. Añade datos de
polilíneas 3D, textos, bloques, regiones, sólidos y hatch. `curve` incluye el
dominio de parámetros de las curvas; no equivale necesariamente a su longitud.
Los puntos geométricos son WCS salvo los vértices OCS identificados expresamente.
Los sistemas `wcs`, `ucs` y `ocs` tienen conversión explícita.

Los sólidos se describen mediante volumen/centroide y las superficies mediante
tipo/límites; esto no exporta toda su topología BRep. Los tipos no implementados
se identifican con `geometry.kind: 'unsupported'`.

`cad.geometry` mantiene el contrato de polígonos del análisis de albañilería.
Rechaza polilíneas con bulges para evitar sustituir curvas por cuerdas silenciosamente.
Usa `cad.curves` para conservar la representación exacta.

## 3. Sesiones vinculadas a un dibujo

```ts
const cad = new AutoCad();
await cad.connect();
const session = await cad.currentDocument();
const openDocuments = await cad.documents.list();
const other = cad.forDocument(openDocuments[0]!.id);
```

`CADRUN` establece el documento mediante `APP_ALBA_CAD_DOCUMENT`; `AutoCad` lo
recoge automáticamente. Las raíces `session.doc/model/paper/utility` y los
servicios nativos permanecen vinculados aunque se active otro dibujo. Al cerrar
el dibujo, las solicitudes fallan con `Document session expired`.
Los IDs son de la sesión de CAD; no son rutas ni identificadores persistentes del DWG.
Sin vinculación, un cliente iniciado desde consola sigue el documento activo.

Crear/abrir un dibujo no cambia una vinculación existente. Para trabajar en el
nuevo documento, toma su ID de `cad.documents.list()` y crea otra sesión.
Las sesiones comparten conexión; solo el `AutoCad` propietario debe llamar `close()`.

## 4. Transacciones y deshacer

```ts
await session.transactions.execute([
  {kind: 'move', handle: 'A99', from: [0, 0], to: [1, 0]},
  {kind: 'set', handle: 'AB0', properties: {layer: {name: 'RESULTADO'}, colorIndex: 3}},
  {kind: 'copy', handle: 'A99'},
  {kind: 'erase', handle: 'AB1'},
], {undoGroup: true});
```

Acciones: `draw`, `set`, `move`, `rotate`, `scale`, `copy`, `erase`.
Se validan/ejecutan dentro de una transacción nativa; un error revierte el lote.
`draw.command` admite los comandos tipados de `CadDrawing`.
Los handles devueltos corresponden a las entidades nuevas.
`undoGroup` abre/cierra una marca de deshacer; puede desactivarse si se administra
desde otro contexto. `AutoCadObject.set/callMany` siguen siendo llamadas ActiveX
secuenciales, sin rollback de conjunto.

## 5. Bloques y atributos

```ts
const block = await session.blocks.inspect('B10');
await session.blocks.setAttributes('B10', {CODIGO: 'M1'});
await session.blocks.setDynamicProperties('B10', {'Flip Window': 1});
const contents = await session.blocks.contents('B10', {recursive: true, maxDepth: 16});
```

La inspección devuelve atributos, nombre efectivo, transformación y propiedades
dinámicas con valores permitidos y estado de solo lectura. Las escrituras rechazan
atributos inexistentes, constantes y propiedades no editables. Los contenidos
anidados se exportan a WCS sobre copias; no se explotan ni modifican las definiciones.
`instancePath` distingue instancias de una misma entidad de definición. Los límites
de profundidad o transformaciones no admitidas producen un error explícito.

## 6. Eventos

```ts
const {cursor} = await session.events.subscribe([
  'object-added', 'object-modified', 'object-erased', 'transaction-committed',
]);
const page = await session.events.poll(cursor);
await session.events.unsubscribe();
```

También hay eventos de creación/activación/cierre de documentos, comandos
terminados/cancelados/fallidos y transacciones abortadas. Son notificaciones
inmutables entregadas por polling, no callbacks remotos dentro del evento de CAD.
Los eventos de objetos llevan `provisional: true`: una notificación puede
corresponder a una operación que posteriormente se revierte. Vuelve a consultar
el estado al terminar el comando o la transacción.

La cola conserva 4096 eventos. `lost` informa el desbordamiento y `watch` lo
convierte en error para no perder cambios silenciosamente. `watch` acepta
`AbortSignal`. Se admite una suscripción por conexión; usa el cliente raíz para
escuchar todos los dibujos, o conexiones separadas para observadores independientes.
Los eventos pendientes de cierre pueden consultarse aun cuando la sesión del
dibujo ya expiró. La desconexión retira los handlers nativos.

## 7. XData y registros JSON

```ts
await session.metadata.setXData('A99', 'MI_APLICACION', [
  {code: 1000, value: 'muro'}, {code: 1070, value: 1},
]);
await session.metadata.setRecord('A99', 'MI_APLICACION_DATOS', {
  material: 'albañilería', espesor: 0.13,
});
const data = await session.metadata.getRecord('A99', 'MI_APLICACION_DATOS');
```

XData admite strings, controles, puntos, reales e enteros mediante los códigos
tipados expuestos por el cliente; registra la aplicación sin borrar los datos de
otras aplicaciones. Los Xrecords JSON conservan Unicode en segmentos y rechazan
valores no representables en JSON. Se pueden leer/eliminar registros y listar
claves. Usa nombres propios de tu aplicación para evitar colisiones.

## 8. Entidades y edición avanzada

`session.advanced.create()` admite:

- Polilíneas con bulges, anchos, normal y elevación. Los vértices son OCS XY;
  la elevación se proporciona aparte.
- Regiones desde curvas cerradas, cajas, esferas, cilindros y extrusión de regiones.
- Superficies a partir de entidades admitidas por `Surface.CreateFrom`.
- Splines por puntos de ajuste y tangentes.
- Hatch con contornos exteriores e islas coplanares en XY.
- Cotas alineadas, radiales y diametrales.

`advanced.boolean()` opera sobre regiones o sólidos y conserva por defecto el
operando secundario. `curves` permite intersecciones, offset, división, recorte por
parámetros y punto más cercano. Dividir/recortar conserva la fuente salvo que
`eraseSource` sea `true`. Dimensiones y ángulos usan unidades del dibujo y radianes.

## Validación y alcance

Se compiló contra el SDK 2024 y se probaron los ocho grupos en Civil 3D 2024:
geometría exacta, rollback, aislamiento entre documentos, XData/Unicode, bloques
anidados, eventos, regiones/sólidos/superficies, huecos de hatch y edición de curvas.
Se ejecutó un archivo TS desde `CADRUNFILE`. Un bloque dinámico `Window - Metric`
de una copia de la muestra instalada de Autodesk permitió modificar y verificar
la propiedad `Flip Window` de 0 a 1.

Esto no certifica el 100 % de AutoCAD ni otras versiones. No implementa las APIs
específicas de Civil 3D (TIN, corredores, alineamientos, etc.). La selección
interactiva con el ratón requiere validación manual; las pruebas automatizadas
usaron selección no interactiva. La compatibilidad de cada perfil debe validarse
en su instalación de AutoCAD/Civil 3D.

Pruebas reales reproducibles, cada una con documentos propios:

```powershell
node packages/autocad-client/scripts/smoke-eight-services.mjs --run
node packages/autocad-client/scripts/smoke-cad-runner.mjs --run
node packages/autocad-client/scripts/smoke-dynamic-block.mjs --run
```

Referencias de diseño: [selección .NET](https://help.autodesk.com/cloudhelp/2017/ENU/AutoCAD-NET/files/GUID-DE15FB0E-8669-4D58-9261-DB4CF86F89F3.htm),
[eventos de documentos](https://help.autodesk.com/cloudhelp/2022/ENU/OARX-DevGuide-Managed/files/GUID-E619BB54-D531-4640-BB74-B61E6CA13238.htm),
[guía para handlers](https://help.autodesk.com/cloudhelp/2024/CSY/OARX-DevGuide-Managed/files/GUID-FE7D58D5-28A0-4C98-A876-D4D48F06D0B2.htm).
