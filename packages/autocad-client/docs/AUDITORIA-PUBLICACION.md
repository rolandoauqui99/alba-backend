> Estado actualizado: los diez hallazgos se corrigieron para la distribución independiente `cad-ts`, preparada en `su carpeta de cad-ts`. El detalle de cambios y evidencia está en `docs/AUDIT-FIXES.md` de esa distribución. Se verificaron 43 pruebas JS, router y transporte C#, compilación API/Tools, consumo externo del paquete y geometría/UI en AutoCAD 2024. Otras versiones requieren validación en su host.

# Auditoría de la API AutoCAD / Civil 3D

Fecha: 2026-10-27. Alcance: automatización CAD general 2D/3D, cliente TypeScript, bridge .NET, UI genérica, Tools y distribución. No se modificó la implementación durante esta auditoría.

## Dictamen

La arquitectura tiene una base correcta y aprovechable. No hace falta reescribirla ni convertir cada función auxiliar en una clase. No recomiendo publicar todavía el paquete actual como una versión estable: hay bloqueos concretos de seguridad, validación, ciclo de vida y distribución.

El alcance inicial debe ser **automatización de entidades AutoCAD 2D/3D que también pueda ejecutarse dentro de Civil 3D**. Esto no equivale a una API nativa de alineamientos, corredores o superficies TIN de Civil 3D. Esas funciones pertenecen a un adaptador posterior, con sus propias referencias y capacidades.

## Qué conservar

- `cad-core`: implementación general, sin dependencia de algoritmos de albañilería ni metrado.
- `CadSession`: composición de capas, entidades, curvas, bloques, selección, transacciones, ploteo, eventos, metadata y UI.
- Contratos pequeños como `CadNativeClient`, `CadDocumentHost` y `CadSelectionHost`: los servicios no necesitan recibir toda la aplicación.
- Acceso ActiveX dinámico como vía avanzada y servicios nativos tipados para operaciones frecuentes.
- Transacciones reales con bloqueo del documento y confirmación explícita; no prometer rollback de un conjunto arbitrario de setters COM.
- Herramientas en `AutoCadAutomation.Tools.dll`, dependiente de la API en una sola dirección.
- `forDocument/currentDocument`, eventos por cursor y protección de estado de la UI.
- Perfiles de DLL por SDK/runtime; evitar una supuesta DLL universal.

Los archivos antiguos en `autocad-client/src/cad` son principalmente reexportaciones de compatibilidad. Su existencia no demuestra una segunda implementación del transporte ni conexiones duplicadas.

## Hallazgos prioritarios

| ID | Prioridad | Evidencia | Corrección recomendada |
|---|---|---|---|
| A1 | P1, bloqueante | `AutoCadBridge.cs:72-87` acepta WebSockets sin token, sin validar Origin y sin subprotocolo. El enlace es local, pero cualquier cliente capaz de llegar a él obtiene la misma automatización. | Autenticación por instancia, política explícita de Origin y versión del protocolo en el handshake. No depender de que el puerto sea localhost. |
| A2 | P1, bloqueante | `CadDrawing.circle` no valida el radio; `native()` no utiliza el codificador estricto de ActiveX y el transporte usa JSON.stringify directamente. La prueba aislada envió NaN como null. | Validador común antes de serializar, más validación C# de tipos, nulabilidad, finitud y dimensiones. Mantener los fallos antes de ejecutar una mutación. |
| A3 | P1, bloqueante | `CadAutomationRouter.Decode` usa Convert.ToDouble en arrays, lo que permite que un elemento null se convierta en cero si se recibe un mensaje manual. | Rechazar null y tipos incompatibles en arrays numéricos, en vez de delegar coerciones a Convert. La API tipada ya rechaza varios casos; el bridge también debe hacerlo. |
| A4 | P1, bloqueante | `AutoCadBridge` mezcla comandos de ciclo de vida, listener, sesiones, deserialización y rutas UI. ListenLoop es async void; HandleSocket se descarta; StopBridge no mantiene ni cierra explícitamente un inventario de sesiones y usa CancellationToken.None. | Un servidor con tareas supervisadas, sesiones registradas, cancelación y cierre acotado; separar transporte, router y propietario de recursos. No se afirma aquí que todos los sockets sobrevivan a HttpListener.Close: falta un contrato comprobado de cierre. |
| A5 | Bloqueante de distribución | `autocad-client` depende de `cad-ts/colors`; `cad-core` depende de `@app-alba/colors/layers`. Ninguno de esos paquetes declara licencia en los manifiestos inspeccionados. No hay puerta prepublish/prepack propia. | Preparar una distribución independiente y licenciada, o publicar y versionar explícitamente todos sus componentes. Comprobar un consumidor externo sin resolución desde el monorepo. |
| A6 | P2 | JSON de respuesta inválido se ignora en CadWebSocketTransport y la solicitud termina como timeout. connectTimeoutMs permite 0; no hay estado/generación explícitos ni límite propio de respuesta documentado. | Errores de protocolo inmediatos, estados y generaciones, límites explícitos y separación entre timeout de conexión, cola y operación. Conservar la política de no repetir mutaciones. |
| A7 | P2 | Puerto 5005 fijo; capabilities informa protocolo y servicios, pero no identifica producto, versión del host, PID ni instancia del bridge. | Endpoint configurable, identidad verificable por instancia y documento. No seleccionar silenciosamente el CAD equivocado. |
| A8 | P2 | CadEntitySnapshot.geometry es kind:string con campos unknown; un sólido devuelve volumen/centroide y una superficie solo tipo nativo, no su geometría completa. | Uniones discriminadas, DTOs de lectura documentados y representación unsupported explícita. Diferenciar resumen geométrico, representación analítica y topología completa. |
| A9 | P2 | line/circle/rectangle/text devuelven void aunque el bridge conoce el handle; polyline sí lo devuelve. | Unificar la identidad devuelta por creación y asociarla al documento. Definir esto antes de congelar el contrato público. |
| A10 | P2 | CadNativeServices resuelve un dibujo antes de atender documents.list; CadDocumentRegistry retiene referencias hasta intentar resolver un ID cerrado. | Permitir listar cero documentos, invalidar registros al cerrar dibujos y probar cambios de documento con handles iguales. |

P1 significa defecto que recomiendo corregir antes de la primera publicación estable. No todos los puntos P2 obligan a ampliar el alcance funcional de la versión inicial.

## Distribución: situación comprobada

La simulación de npm pack del paquete actual incluyó **328 archivos**, de los cuales **172** estaban dentro de `dist/analysis/`. No incluyó DLL ni ejecutable del bridge.

La raíz pública ya evita cargar análisis/reportes, lo cual está bien. Sin embargo, el paquete distribuido aún contiene sus adaptadores y peers opcionales. Separar la carga en ejecución no equivale a separar el producto que se publica.

Recomendación inicial:

1. Un SDK npm de CAD general, UI incluida, sin imports públicos `@app-alba/*` pendientes de distribución. Mantener módulos internos separados; empaquetar sus implementaciones y declaraciones coherentemente si se ofrece un solo paquete.
2. Bridge como artefactos verificables por perfil de AutoCAD/runtime, con instalador y hashes. Publicarlo por separado es válido: no es obligatorio meter todas las variantes dentro de npm.
3. Tools como complemento opcional. No convertir CADRUN/TAGENTITY en dependencias del cliente externo.
4. Cálculo de áreas tributarias, secciones transformadas y reportes como paquete de ingeniería distinto.
5. Adaptador específico de Civil 3D posteriormente, sin forzar sus ensamblados a quien solo usa AutoCAD.

`ws` tiene una responsabilidad real como transporte; no debe eliminarse solo por existir WebSocket global en Node. Lo importante es evitar implementaciones de transporte duplicadas y declarar correctamente las dependencias de tipos expuestas al consumidor.

## Arquitectura propuesta

```mermaid
flowchart LR
  F[CadSession / fachada] --> S[Servicios tipados y acceso ActiveX]
  S --> C[Contrato y validación RPC]
  C --> T[Transporte autenticado]
  T --> B[BridgeServer / ConnectionSession]
  B --> R[Registro de handlers]
  R --> D[Dispatcher del hilo CAD]
  D --> N[Adaptadores Database / ActiveX / UI]
  X[Tools opcional] --> B
  E[Ingeniería independiente] --> F
```

Patrones útiles: Facade en la sesión; Adapter para ActiveX y SDK nativo; Command/Registry para peticiones; propietario de recursos por conexión. Los validadores y operaciones matemáticas puras no necesitan clases artificiales.

## Verificaciones ejecutadas

| Comprobación | Resultado | Alcance |
|---|---|---|
| Compilación TypeScript de cad-core y autocad-client | Aprobada | Fuentes actuales |
| Pruebas seleccionadas de cliente, UI, transporte y límites entre módulos | 53 aprobadas | Objetos y servidores de prueba; no ejecución en CAD real |
| Perfiles/instalación de AutoCAD | 5 aprobadas | Detección y reglas de compatibilidad |
| Router C# de automatización | Aprobado | Objetos administrados simulados, sin Autodesk/COM real |
| Metadatos de DLLs 2024 existentes | Aprobados | API: STARTBRIDGE/STOPBRIDGE/BRIDGEINFO; Tools: seis comandos; dependencia Tools -> API |
| Sonda de validación | Defecto reproducido | NaN nativo serializado a null; ActiveX lo rechaza |
| Sonda de respuesta inválida | Defecto reproducido | Respuesta corrupta termina como timeout, en vez de error de protocolo |
| Integración AutoCAD/Civil 3D real en esta auditoría | No ejecutada | No se certifican versiones adicionales con estas pruebas |

Las sondas usaron un servidor WebSocket local simulado. El resultado NaN -> null demuestra la carencia de validación previa; **no demuestra que AutoCAD haya aceptado o dibujado una entidad con ese valor**.

Evidencias locales: `tmp/autocad-api-audit/client-probes.json`, `tmp/autocad-api-audit-tests.log`, `tmp/autocad-profiles-audit-tests.log`, `tmp/autocad-router-audit-tests.log`, `tmp/autocad-architecture-audit-tests.log`, `tmp/autocad-api-audit-pack.json`.

## Orden de estabilización

Autenticación y servidor -> validación común y errores -> ciclo de vida/identidad -> distribución independiente -> pruebas mínimas en un dibujo temporal del host real -> publicación inicial con compatibilidad comprobada.

Las pruebas reales mínimas deberían cubrir creación/lectura/edición, transacción fallida sin cambios parciales, WCS/OCS y polilínea con bulge, dos documentos, cierre/reconexión, UI, ploteo a escala y API/Tools separados. Mantenerlas controladas, sin ampliar el catálogo de entidades durante la estabilización.

## Referencias de alcance y compatibilidad

- Autodesk, Managed .NET Compatibility: https://help.autodesk.com/cloudhelp/2025/ENU/AutoCAD-Customization/files/GUID-A6C680F2-DE2E-418A-A182-E4884073338A.htm
- Autodesk, Civil 3D APIs: https://forge.autodesk.com/developer/overview/civil-3d
- Autodesk, Civil 3D .NET limitations and COM interop: https://help.autodesk.com/cloudhelp/2026/ENU/Civil3D-DevGuide/files/GUID-DD447A5A-DF8B-4905-8BFC-4CBFA1C7C121.htm

Los perfiles implementados se deben distinguir de las versiones ejecutadas. Las actualizaciones del runtime dentro de una misma versión de AutoCAD refuerzan la necesidad de detectar el perfil real, no solo el año comercial.
