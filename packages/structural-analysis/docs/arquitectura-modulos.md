# Separación de responsabilidades

La reorganización conserva las fórmulas, unidades, geometría, cargas y formatos
de informe. Las pruebas existentes verifican las mismas propiedades, pesos,
primeros momentos, conectividad, llamadas a motores y resultados de referencia.

| Responsabilidad | Propietario |
|---|---|
| Contratos y operaciones de geometría, áreas y metrado | `@app-alba/analysis-core` |
| Transporte, consultas, dibujo y ploteo de AutoCAD | `@app-alba/autocad-client` |
| Tablas tipadas, sesiones y adaptación CSV | `@app-alba/reporting` |
| Contrato genérico de capa y objeto reutilizable | `@app-alba/layers` |
| Ensamblado, propiedades de muros, metrado axial, cargas y contratos estructurales | `@app-alba/structural-core` |
| Agrupación de pesos por muro | `structural-core/metering/WallWeightAggregation.ts` |
| Configuración neutral del modelo | `structural-core/workflows/ProjectModelingConfiguration.ts` |
| Mecánica compartida por productos CSI | `@app-alba/csi-engine` |
| Operaciones específicas de SAP2000 | `Sap2000ModelAdapter`, mediante `CsiPlatformAdapter` |
| Adaptador y análisis modal OpenSees | `@app-alba/opensees-engine` |
| Composición de documentos Word y figuras | `@app-alba/report-word` |
| Presentación de tablas en Excel | `@app-alba/report-excel` |
| Selección y construcción de motores | `AnalysisEngineFactory` |
| Ejecución, comprobación y publicación de resultados de motores | `ProjectEngineAnalysisService` |
| Coordinación de preparación del proyecto | `ProjectAnalysisWorkflow` |

Los paquetes de cálculo y reportes no importan el cliente de AutoCAD ni motores.
La aplicación compone estos servicios con los adaptadores correspondientes.
Las dependencias entre paquetes son unidireccionales.

## Modelado común

La interfaz tiene un panel **Modelado común**, accesible también al preparar
secciones sin motores. Ahí se configuran el área de corte, propiedades de muros
y representación de brazos rígidos. La entrada TypeScript está en
`examples/project/10-modeling.ts`; la propiedad pública es `project.modeling`.

Los archivos gráficos antiguos se normalizan al leerlos: sus valores de
`etabs.modeling` pasan a `modeling`, sin sustituirlos por los predeterminados.
No se reescribe el archivo hasta guardar desde la interfaz. Las llamadas
TypeScript antiguas continúan funcionando mediante `resolveProjectModeling`;
si se proporcionan ambas ubicaciones, prevalece la configuración neutral.
Los nombres públicos anteriores de las propiedades CSI se mantienen como alias.

ETABS y SAP2000 son estrategias hermanas sobre la base CSI. SAP2000 ya no
hereda de `Etabs3DStaticStrategy`. Las operaciones particulares se delegan al
adaptador y se conservan los puntos de entrada anteriores.

## Informes

La agregación de pesos necesaria para la verificación axial pertenece al metrado,
no al formateo de informes. Los exportadores consumen los resultados calculados.
`ReportTable` conserva números e identificadores como datos; los exportadores
CSV y Excel no efectúan cálculos estructurales. Las rutas CSV anteriores se
mantienen como identificadores de tablas y como archivos cuando se elige CSV.
La exportación Excel no necesita serializar tablas a CSV.

## Capas

`LayerDefinition<TColor>` contiene `name` y un `color` opcional. El objeto de valor
`Layer` permite reutilizar esa definición en selectores, consultas, entidades,
bloques, lotes, secciones, áreas y filtros de ploteo. El adaptador de AutoCAD
convierte la referencia a un nombre al generar el protocolo; el color se aplica
al crear la capa. Los strings anteriores son una entrada de compatibilidad de
`LayerReference`, no un segundo modelo de capa.

La interfaz gráfica usa objetos y convierte los archivos anteriores al leerlos,
sin reescribirlos hasta guardar. La réplica de planta usa otra capa, validada
contra las capas originales, y no crea tags ni bloques.

## Compatibilidad y comprobaciones

Las rutas anteriores de `autocad-client` son fachadas de reexportación y
comparten las mismas clases del núcleo. No se mantienen algoritmos duplicados.
Hay pruebas de límites arquitectónicos, identidad de las fachadas, migración de
configuración, sesiones concurrentes, propiedades de secciones y resultados.
Los adaptadores y coordinadores siguen dependiendo de sus contratos y servicios;
la separación reduce el acoplamiento sin pretender eliminar toda dependencia.

## Composición y patrones

`AnalysisEngineFactory` es un registro de constructores. El ejecutor solicita
solo los motores seleccionados y cierra los recursos de cada adaptador al terminar,
también ante errores. Los motores y los renderizadores Word/Excel se importan
al solicitarlos. Para nuevos consumidores del coordinador se recomienda
`@app-alba/structural-analysis/project`; el índice principal conserva la API anterior.

El cálculo usa clases de servicios donde hay políticas o coordinación y funciones
puras para las operaciones matemáticas. Strategy define los motores; Adapter
encapsula AutoCAD y CSI; la base CSI comparte su procedimiento; las fachadas
anteriores reexportan implementaciones únicas. No se mantienen copias de algoritmos.

Las herramientas de módulos también separan responsabilidades: `WorkspaceGraph`
descubre dependencias y ciclos, `ModuleBuilder` compila una vez por paquete,
`DependencyAuditor` comprueba imports declarados, `ModulePackager` crea archivos
y `StandaloneVerifier` instala consumidores fuera del repositorio.
La auditoría estática no reemplaza las pruebas de instalación o ejecución.

Véase [distribución local](../../../docs/paquetes-locales.md) para crear e instalar
archivos `.tgz`. Los puentes de programas externos conservan sus requisitos propios.
