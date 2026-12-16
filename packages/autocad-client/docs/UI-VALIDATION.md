# Validación del módulo UI

Fecha local: **26 de octubre de 2026**. Equipo Windows x64, Node.js 24.20.0,
TypeScript 6.0.2, SDK administrado de AutoCAD 2024 y bridge net48 en Release.

## Resultados ejecutados

| Comprobación | Resultado |
|---|---|
| Cliente UI: protocolo, estado, validaciones, ciclo de vida y persistencia | 17 pruebas aprobadas |
| Regresión completa de autocad-client | 107 pruebas aprobadas |
| Controles WinForms nativos fuera de AutoCAD | Aprobada: controles, layouts, edición, validación, tema, diario y disposición |
| Integración dentro de AutoCAD 2024 | 3 pruebas aprobadas |
| Router ActiveX existente | Suite C# aprobada |
| Compatibilidad de instalador/perfiles | 5 pruebas aprobadas |
| Separación binaria API/Tools | Aprobada: API exporta solo STARTBRIDGE, STOPBRIDGE y BRIDGEINFO |
| Ejemplos UI TypeScript | Tipos estrictos y sintaxis compatible con CADRUN aprobados |

La integración real abrió un diálogo no modal, cambió valores de números,
selectores, checkbox, tabla y árbol, lo ocultó y lo cerró. Abrió un modal,
actualizó su contenido y mantuvo el polling sin depender de CAD Idle; el intento
de operar sobre el dibujo fue rechazado explícitamente hasta cerrar el modal.
También abrió, ocultó, actualizó y retiró PaletteSet y Ribbon reales.

Durante esta validación se detectó y corrigió una transición Hide/Show de
PaletteSet durante el docking que se interpretaba erróneamente como cierre.
Las tres pruebas del host pasaron después de cargar la compilación final.

Se probó además el botón del ejemplo `ui-dialog.ts` desde la interfaz real:
la validación terminó, el modal cerró y el callback TypeScript creó una sección
de **0,30 × 0,50 m, área 0,15 m²**, con hatch y texto en Model. Se comprobó la
geometría mediante la API. Los ejemplos usan `ActiveSpace = 1` para Model.

Los registros de ejecución de esta sesión están en `APP-ALBA/tmp/`:
`cad-ui-ts-tests.log`, `cad-ui-all-client-tests.log`, `cad-ui-native-tests.log`,
`cad-ui-host-tests.log`, `cad-ui-build.log` y `cad-ui-dialog-second.log`.

## Alcance y pendientes

- Las pruebas unitarias de TS usan transporte simulado; no se presentan como
  pruebas dentro del host. La suite C# de controles usa widgets WinForms reales,
  pero tampoco sustituye la prueba de PaletteSet o Ribbon en AutoCAD.
- Se ejecutó el host AutoCAD 2024 instalado. No se certifican otras versiones,
  plataformas ni una instalación independiente de Civil 3D.
- La edición de celdas se verificó mediante bindings nativos y actualizaciones;
  no se automatizaron todos los gestos de teclado y ratón para cada control.
- Los perfiles modernos .NET 8/10 siguen el constructor existente y requieren
  compilar y repetir la integración contra el SDK/host correspondiente.
- Temas explícitos se comprobaron en controles WinForms. No se garantiza un tema
  idéntico al de AutoCAD ni el aspecto de todos los controles del sistema.
- Persistencia guarda valores; no posiciones. No hay HTML/React, diff estructural
  de controles después de show, virtualización de tablas masivas ni controles
  adicionales que no aparezcan en las capacidades negociadas.

No se afirma que esta suite cubra todas las combinaciones de cierre, comandos
activos, cambio de documentos y configuraciones de Windows. El módulo conserva
errores explícitos, límites de recursos y propiedad por conexión para extender
las pruebas sin cambiar el contrato existente de automatización.
