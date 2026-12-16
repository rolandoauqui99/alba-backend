# Automatización de AutoCAD desde TypeScript

La [guía de organización y migración](architecture-migration.md) documenta las
entradas públicas y los reemplazos de métodos obsoletos.

`AutoCad` es la única fachada de conexión y reúne objetos ActiveX y servicios nativos.
El bridge ejecuta las llamadas en el hilo de interfaz de AutoCAD; el cliente no
necesita instalar ni registrar bibliotecas COM de Autodesk en Node.js.

## Preparación

1. Compila el cliente con `npm run build --workspace @app-alba/autocad-client`.
2. Compila el bridge con `powershell -NoProfile -File bridges/AutoCAD.Plugin/build-plugin.ps1`.
   El script elige el perfil de una instalación local; `-AllInstalled` genera cada perfil disponible.
3. En AutoCAD/Civil 3D, carga la DLL correspondiente con `NETLOAD` y ejecuta `STARTBRIDGE`.
   Si estaba cargada una versión anterior, guarda tus documentos y reinicia la aplicación:
   `NETLOAD` no sustituye un ensamblado .NET ya cargado.
4. Ejecuta `node packages/autocad-client/examples/automation.ts` desde APP-ALBA.
   El ejemplo crea un documento separado y lo deja abierto sin guardarlo.

La automatización ActiveX requiere AutoCAD compatible en Windows. No convierte
AutoCAD en una aplicación Linux ni inicia automáticamente AutoCAD. La detección
de versiones del bridge continúa siendo por perfiles, no mediante una DLL universal.

## Uso básico

```ts
import {AutoCad, APoint, AutoCadObject} from '@app-alba/autocad-client';

const cad = new AutoCad();
try {
  await cad.connect();
  const line = await cad.model.addLine(new APoint(0, 0), new APoint(5, 0));
  await line.set({Layer: '0', Color: 1});
  console.log(await line.snapshot('Handle', 'Length', 'StartPoint', 'EndPoint'));
  await line.move([0, 0], [0, 2]);

  for await (const text of cad.iterObjects({types: ['Text', 'MText']})) {
    console.log(await text.get<string>('TextString'));
  }

  const layers = await cad.doc.get<AutoCadObject>('Layers');
  const layer = await layers.call<AutoCadObject>('Add', 'RESULTADOS');
  await layer.set({Color: 3});
  await line.setLayer({name: 'RESULTADOS'});
} finally {
  await cad.close();
}
```

Las coordenadas siguen las unidades del dibujo; el cliente no convierte metros
a milímetros. Los ángulos de ActiveX y de los métodos nuevos se expresan en radianes.
`APoint` es inmutable y admite suma, resta, producto escalar/vectorial y distancias.

## Acceso a la API del programa

| Operación | Uso |
| --- | --- |
| Aplicación/documento/espacios | `cad.app`, `cad.doc`, `cad.model`, `cad.paper`, `cad.utility` |
| Leer propiedades | `object.get('Area')`, `object.snapshot('Layer', 'Handle')` |
| Cambiar propiedades | `object.set({TextString: 'Nuevo texto'})` |
| Invocar un método ActiveX | `object.call('Update')` |
| Varias llamadas, un mensaje | `object.callMany('SetText', [[1, 0, 'A'], [1, 1, 'B']])` |
| Recorrer entidades filtradas | `cad.iterObjects({types: 'Line', pageSize: 100})` |
| Buscar | `cad.findOne({types: 'Text'}, async o => await o.get('TextString') === 'M1')` |
| Recuperar por handle | `cad.fromHandle('A99')` |
| Transformar | `move`, `rotate`, `scale`, `copy`, `mirror`, `offset` |
| Límites geométricos | `object.boundingBox()` |
| Borrar entidad / liberar referencia | `object.delete()` / `object.release()` |
| Capas y colores | `object.setLayer(layer)`, `object.setColor({r: 20, g: 90, b: 180})` |
| Crear entidades | `addLine`, `addCircle`, `addText`, `addMText`, `addPolyline`, `addPolyline3D` |
| Tablas / bloques | `cad.model.addTable(...)`, `cad.model.insertBlock(...)` |
| Selección interactiva | `cad.select('Seleccione una entidad: ')` |
| Presentaciones | `cad.iterLayouts()` |
| Servicios de la sesión | `cad.drawing`, `cad.geometry`, `cad.documents`, `cad.plot` |

`get`/`set`/`call` usan los nombres oficiales ActiveX. Un método no cubierto por
un ayudante puede invocarse directamente: bloques, atributos, cotas, propiedades
de texto y colecciones conservan el modelo de objetos de AutoCAD. No se utiliza
un proxy de propiedades síncronas: cada lectura remota requiere `await`.

## SAFEARRAY y parámetros de salida

```ts
import {APoint, CadArray, cadOut} from '@app-alba/autocad-client';

const polyline = await cad.model.call('AddLightWeightPolyline',
  CadArray.double(0, 0, 4, 0, 4, 3));
const result = await line.callWithOutputs('GetBoundingBox', [cadOut, cadOut]);
console.log(result.args[0], result.args[1]);
```

`CadArray.double`, `.int`, `.short` y `.variant` conservan el tipo de arreglo
requerido por COM. `APoint` produce un arreglo de tres `double`.
Los objetos retornados son referencias remotas reutilizables dentro de su conexión.

## Rendimiento y ciclo de vida

- `snapshot` reduce varias lecturas a un mensaje. `set` agrupa setters y `callMany`
  agrupa llamadas (máximo 10 000); se ejecutan secuencialmente y **no son una transacción**.
  Si una operación falla, las anteriores pueden haberse aplicado.
- La iteración usa páginas de hasta 1 000 objetos. Los filtros son coincidencias
  parciales de `ObjectName`, sin distinguir mayúsculas. No borres/reordenes la colección
  durante la iteración; recoge primero las referencias y modifícalas después.
- Las raíces `cad.doc/model/paper/utility` siguen el documento activo en cada solicitud.
  Para conservar una referencia a un documento concreto usa el objeto retornado por
  `Documents.Add/Item` y obtén su `ModelSpace` con `get`.
- `release` libera la referencia de la conexión, sin borrar la entidad del DWG.
  No uses referencias después de cerrar su documento o reconectar el cliente.
- Las solicitudes caducan a los 60 segundos por defecto. Para selección interactiva
  prolongada usa `new AutoCad({requestTimeoutMs: 0})`. Un timeout no confirma que la
  operación se haya cancelado: no se reintentan modificaciones automáticamente.

## Alcance frente a pyautocad

Se incorpora la base que hace extensible a pyautocad: acceso a objetos ActiveX,
propiedades/métodos, coordenadas, búsqueda y recorrido de entidades. No se declara
paridad completa: faltan ayudantes de alto nivel equivalentes a sus utilidades de
tablas de archivos, formatos de texto y caché. Los flujos existentes de áreas
tributarias y secciones transformadas se conservan y siguen siendo independientes.

## Migración a una sola API

Los clientes separados de dibujo, consulta, documentos y ploteo fueron retirados,
sin alias de compatibilidad. Su construcción se sustituye por una sola instancia:

```ts
const cad = new AutoCad();
await cad.connect();
try {
  const walls = await cad.geometry.getGeometryByLayer({name: 'MUROS_X'});
  // Los workflows reciben cad.geometry y cad.drawing.
  await cad.drawing.polyline(walls[0]!.points, true, {layer: {name: 'RESULTADO'}});
} finally {
  await cad.close();
}
```

El protocolo 2 acepta únicamente solicitudes de automatización. Los servicios
`drawing`, `geometry` y `plot` usan esa misma conexión, dispatcher y gestión de
errores. Las operaciones de base de datos conservan las transacciones nativas;
en particular `cad.drawing.batch` sigue siendo atómico. Esto difiere de
`object.set`/`object.callMany`, cuyas llamadas ActiveX son secuenciales.
`CadWebSocketTransport` es transporte de bajo nivel, no una API alternativa de AutoCAD.
Los documentos se gestionan mediante ActiveX y se retiró el dispatcher de documentos anterior.
Recompila y vuelve a cargar el bridge: el cliente rechaza servidores anteriores al protocolo 2.

Referencias: [API de pyautocad](https://pyautocad.readthedocs.io/en/latest/api.html),
[uso de pyautocad](https://pyautocad.readthedocs.io/en/latest/usage.html),
[objeto Line de Autodesk](https://help.autodesk.com/cloudhelp/2024/ENU/AutoCAD-ActiveX-Reference/files/GUID-2A2C2B78-3B64-4083-A8EC-984DB223053F.htm).

## Pruebas

```powershell
npm test --workspace @app-alba/autocad-client
dotnet run --project bridges/tests/AutoCAD.Automation/AutoCAD.Automation.csproj
```

Las pruebas TypeScript verifican serialización, referencias, iteración, errores y
el transporte WebSocket. Las del router usan objetos .NET de prueba y verifican
reflexión, parámetros de salida y límites de lotes. No sustituyen la validación
de interoperabilidad COM dentro de una instalación real de AutoCAD.

Para una prueba real que crea un documento separado sin guardarlo:

```powershell
node packages/autocad-client/scripts/smoke-automation.mjs --run
```

Validación realizada el 23/10/2026 en Civil 3D 2024 con el bridge actualizado:
13 grupos de comprobaciones correctos por WebSocket (documentos/capas, entidades,
RGB, identidad por handle, parámetros de salida, transformaciones, áreas,
tablas/lotes, iteración/búsqueda/layouts, borrado/liberación, servicios nativos de
geometría/tags/hatch, commit/rollback de lotes y consultas de ploteo). Se dejó el
documento `Drawing4.dwg` sin guardar para inspección. Los resultados no certifican otras versiones.

El ejecutor opcional `dotnet run --project bridges/tests/AutoCAD.Automation -- --live-host`
permite diagnosticar ActiveX por entrada/salida JSON sin cargar otra DLL dentro de
AutoCAD. Después de compilarlo, `smoke-automation.mjs --run --direct-host` usa ese
ejecutor; esta variante no verifica el transporte WebSocket ni el dispatcher de interfaz.
