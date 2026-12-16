# Interfaces nativas desde TypeScript

El módulo `ui` forma parte de la API. No requiere Tools para crear ventanas,
paletas o Ribbon. Tools solo es necesario si se desea lanzar el script mediante
el comando `CADRUN`.

## Compilar e instalar

Desde la raíz de APP-ALBA:

```powershell
npm run build --workspace cad-ts
npm run build --workspace @app-alba/autocad-client
npm run build:autocad-plugin
```

El constructor detecta el perfil del host instalado. Para elegir el SDK:

```powershell
npm run build:autocad-plugin -- -AutoCADDirectory 'C:\Program Files\Autodesk\AutoCAD 2024'
```

En el perfil 2024 se genera:

```text
bridges/AutoCAD.Plugin/bin/x64/Release/autocad-2024-net48/AutoCadRealtimeBridge.Plugin.dll
```

Carga esa DLL con `NETLOAD` y ejecuta `STARTBRIDGE`. Si una DLL anterior estaba
cargada, guarda y reinicia AutoCAD antes de reemplazarla. No basta volver a usar
NETLOAD. La interfaz funciona dentro del proceso CAD; Node ejecuta la lógica TS.
No se necesitan WebView2, un servidor web, React ni nuevos paquetes NuGet.

## Diálogo sencillo

```ts
import {AutoCad} from '@app-alba/autocad-client';

const cad = new AutoCad();
try {
  await cad.connect();
  const session = await cad.currentDocument();
  const result = await session.ui.showForm<{name: string; width: number}>({
    title: 'Nueva sección',
    controls: [
      {type: 'text', id: 'name', label: 'Nombre', required: true},
      {type: 'number', id: 'width', label: 'Ancho', value: 0.3, min: 0.01},
      {type: 'button', id: 'accept', text: 'Aceptar', action: 'submit'},
      {type: 'button', id: 'cancel', text: 'Cancelar', action: 'cancel'},
    ],
  });
  if (result) console.log(result.name, result.width);
} finally {
  await cad.close();
}
```

`showForm` es modal por defecto; devuelve los valores o `null` al cancelar.
Para un diálogo persistente o con manejadores, usa `createDialog`:

```ts
const dialog = session.ui.createDialog<{width: number; height: number}>({
  title: 'Dimensiones',
  modal: true,
  controls: [
    {type: 'number', id: 'width', value: 0.3, min: 0.01},
    {type: 'number', id: 'height', value: 0.5, min: 0.01},
    {type: 'button', id: 'create', text: 'Crear', action: 'submit'},
  ],
});
dialog.validate(async values => {
  // External services/files are allowed; do not call CAD while a modal is open.
  return values.height < values.width ? {height: 'Peralte insuficiente'} : {};
});
dialog.on('create', async values => {
  // The modal is closed before drawing operations run here.
  await session.model.addPolyline([
    [0, 0], [values.width, 0],
    [values.width, values.height], [0, values.height],
  ], true);
});
await dialog.show();
await dialog.waitForClose();
await dialog.dispose();
```

Para un diálogo no modal usa `modal: false` u omite esa propiedad. Sus botones
pueden tener `action: 'event'` (predeterminado) y operar sobre CAD mientras la
ventana permanece abierta. En modales solo se permiten botones `submit` o
`cancel`: el SDK impide acceso al dibujo mientras el modal esté abierto.

## Paletas, eventos y estado

```ts
const UI = session.ui;
const palette = UI.createPalette<{width: number}>({
  title: 'Herramientas', dock: 'right', width: 360, syncDocument: true,
});
palette.addTab({title: 'Geometría', controls: [
  {type: 'number', id: 'width', label: 'Ancho', value: 0.3},
  {type: 'button', id: 'draw', text: 'Dibujar'},
  {type: 'label', id: 'status', text: 'Lista'},
]});
palette.on('draw', async values => {
  console.log(values.width);
  await palette.update({controls: {status: {text: 'Acción ejecutada'}}});
});
palette.onEvent(event => {
  if (event.kind === 'selection-changed') console.log(event.handles);
  if (event.kind === 'change') console.log(event.controlId, event.values);
});
palette.onError(error => console.error(error));
await palette.show();
await palette.setValues({width: 0.4});
console.log(palette.state.snapshot());
await palette.waitForClose();
await palette.dispose();
```

Las pestañas se agregan antes de `show()`. `setValues` y `update` modifican los
widgets existentes; no reconstruyen la ventana. Los snapshots se copian para que
un callback no pueda alterar el estado interno por referencia.

La paleta queda vinculada al documento de origen. Con `syncDocument: true`
recibe cambios de selección y activación. En `document-activated`, `documentId`
es el documento vinculado y `message` contiene el ID del documento que se acaba
de activar. Activar otro dibujo no redirige silenciosamente las operaciones.
Al cerrar el documento vinculado se cierra la interfaz.

## Controles y composición implementados

| Tipo | Funcionalidad nativa |
|---|---|
| `text` | Texto de una o varias líneas, requerido y longitud máxima |
| `number` | NumericUpDown, rango, incremento y 0–8 decimales |
| `checkbox` | Valor booleano |
| `select`, `radio` | Opciones con valor y etiqueta |
| `slider` | Enteros Int32, límites e incremento de teclado |
| `button` | Acción `event`, `submit` o `cancel` |
| `label`, `separator` | Texto de estado y separador |
| `table` | DataGridView con columnas de texto, número y checkbox; edición opcional |
| `tree` | TreeView jerárquico; selección por ID |
| `column`, `row`, `group`, `grid` | Contenedores componibles |
| `tabs`, `split` | Pestañas y paneles con divisor |

Los componentes se componen mediante arrays y objetos TypeScript reutilizables.
Todos los controles tienen ID único. Los IDs usan letras, números, guiones,
puntos y guion bajo, empezando por una letra; las etiquetas admiten Unicode.
`width` y `height` de UI son píxeles, independientes de las unidades del dibujo.
Las opciones de un selector usan valores string. El `step` es el incremento del
control, no una regla de divisibilidad del valor.

La validación nativa cubre las reglas básicas. Los validadores TS síncronos o
asíncronos se registran con `validate` y devuelven `{id: mensaje}`; `_form`
presenta un error general. El botón queda ocupado mientras se valida, y los
callbacks solo se ejecutan al aceptar. Un diálogo cancelado no ejecuta su acción.

`theme: 'light' | 'dark'` cambia el contenido WinForms; `system` conserva el tema
de Windows. No se promete cambiar la barra de título, los paneles nativos de
AutoCAD ni seguir automáticamente `COLORTHEME`.

## Ribbon

```ts
const ribbon = session.ui.createRibbon({
  title: 'Mi SDK',
  panels: [{title: 'Dibujo', items: [
    {id: 'draw', text: 'Dibujar', onClick: async () => { /* CAD API */ }},
    {id: 'menu', text: 'Opciones', items: [
      {id: 'refresh', text: 'Regenerar', onClick: async () => {
        await session.doc.call('Regen', 1);
      }},
    ]},
  ]}],
});
await ribbon.show();
await ribbon.update({controls: {draw: {enabled: false, text: 'Ocupado'}}});
// When finished:
await ribbon.dispose();
```

Los callbacks permanecen en Node; el protocolo envía únicamente datos. Los iconos
son archivos locales de imagen con ruta absoluta, cargados por WPF. Si el Ribbon
del host no está disponible, `capabilities().ribbon` es `false`; abre `RIBBON`
en AutoCAD para usar el ejemplo. No se simulan pestañas dentro de otra ventana.

## Persistencia opcional

```ts
import {JsonUISettingsStore} from '@app-alba/autocad-client/ui';
import {resolve} from 'node:path';
session.ui.settings = new JsonUISettingsStore(resolve('ui-settings.json'));
// Add this to the dialog/palette definition:
// persistenceKey: 'my-section-editor'
```

Se guardan valores al cerrar la interfaz y se restauran al abrir. No se escriben
archivos sin configurar un almacén. `UISettingsStore` permite implementar otro
destino. La persistencia no incluye posiciones de ventanas ni snapshots de CAD.

## Protocolo, hilos y recursos

```text
CadSession.ui -> esquema/estado/validadores TS -> WebSocket existente
             -> CadUiSession -> WinForms / PaletteSet / Ribbon
             <- diario de eventos con cursor <- eventos nativos
```

El servicio se anuncia como `ui` en el protocolo de automatización 2 y negocia
su propia versión 1. Sus operaciones son `capabilities`, `create`, `show`,
`hide`, `update`, `poll`, `respond`, `close` y `destroy`. Los IDs pertenecen a
una conexión; otra conexión no puede acceder a sus interfaces.

Crear el dispatcher inicial requiere el hilo CAD. Los mensajes de actualización
usan un Control.BeginInvoke del hilo UI, que sigue disponible en el bucle modal.
El polling del diario no toca objetos CAD ni espera Idle. Los eventos transportan
snapshots y los callbacks TS se ejecutan fuera del hilo de AutoCAD. Las operaciones
de dibujo conservan su dispatcher, bloqueo documental y transacciones existentes.

Solo se admite un modal del SDK abierto por host. Otra conexión debe esperar a
que cierre antes de inicializar su UI. Un cliente no puede usar el modal como
vía para modificar directamente el dibujo. El envío `submit` valida, confirma,
cierra el modal y después permite que el callback TS acceda a CAD.

`show()` confirma la presentación, no espera el cierre. Mantén el script activo
con `waitForClose()`; ese método también espera los manejadores de la acción
aceptada. `close()` cierra; `dispose()` destruye recursos. `cad.close()` destruye
las interfaces de todos sus scopes antes de cerrar el transporte. Al desconectar,
el servidor también elimina sus interfaces y suscripciones.

Límites actuales: 32 interfaces por conexión, 250 controles por interfaz, 12 niveles
de composición, 2 000 filas por tabla y diario de 2 048 eventos. Una pérdida de
eventos produce un error explícito. No hay HTML/React, CSS, inserción estructural
de controles después de `show`, celdas de tabla con selectores ni garantía de
compatibilidad con todas las versiones históricas de AutoCAD/Civil 3D.

## Ejemplos y pruebas

Desde APP-ALBA, con la API cargada y STARTBRIDGE:

```powershell
node packages/autocad-client/examples/ui-dialog.ts
node packages/autocad-client/examples/ui-palette.ts
node packages/autocad-client/examples/ui-ribbon.ts
```

También funcionan con `CADRUN` si se carga Tools. Los ejemplos no guardan el DWG.

```powershell
npm test --workspace cad-ts
dotnet run --project bridges/tests/AutoCAD.UI
$env:AUTOCAD_UI_INTEGRATION='1'
npm run test:ui:integration --workspace cad-ts
```

La segunda prueba crea controles WinForms reales fuera del host, sin mostrarlos.
La integración abre y cierra interfaces dentro de AutoCAD. No debe ejecutarse en
un servidor sin sesión gráfica. Los resultados locales y las limitaciones de
plataforma se registran en `UI-VALIDATION.md`.

Referencias de Autodesk: [diálogos y extensión de UI](https://help.autodesk.com/cloudhelp/2022/ENU/OARX-DevGuide-Managed/files/GUID-7AE1E920-2F7F-497B-A6C3-FB22987974B6.htm),
[estados de PaletteSet](https://help.autodesk.com/cloudhelp/2022/ENU/OARX-ManagedRefGuide/files/OARX-ManagedRefGuide-Autodesk_AutoCAD_Windows_StateEventIndex.html).
