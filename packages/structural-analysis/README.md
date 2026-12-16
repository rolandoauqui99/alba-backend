# Proyecto completo desde AutoCAD

`npm run project:run --workspace @app-alba/structural-analysis` ejecuta directamente
con los módulos ya compilados. Los cambios en `examples/project/*.ts` y en la
configuración guardada desde la interfaz se leen en cada ejecución, sin build.
La configuración guardada tiene prioridad mientras exista `project.config.json`.

Después de modificar el código de las librerías, o en la primera ejecución de un
checkout sin `dist`, usa `npm run build:structural` desde la raíz. Para compilar
y ejecutar en una sola llamada: `npm run project:run:build --workspace @app-alba/structural-analysis`.

La separación entre núcleo geométrico, metrado, reportes y adaptadores está
descrita en [Arquitectura de módulos](docs/arquitectura-modulos.md).
Las propiedades compartidas se configuran en **Modelado común** o en
`examples/project/10-modeling.ts`; las configuraciones anteriores se conservan.

Las secciones pueden dibujarse en [láminas ordenadas por dirección](docs/laminas-secciones.md),
con propiedades CSI y ejes centroidales, desde **Dibujos en AutoCAD**.

El procedimiento de secciones transformadas se puede exportar a Word desde
**Informes Word** en la interfaz o `examples/project/09-documents.ts`.
Véase [configuración y responsabilidades del módulo Word](docs/informe-secciones-word.md).

La verificación axial y el metrado de servicio se configuran en `metering.axial`,
en `examples/project/05-loads.ts` o desde la interfaz. Ingresa f′m; cero deja la
comprobación pendiente. Véase [metrado de servicio y verificación axial](docs/verificacion-axial.md).

## Alféizares integrados

En `examples/project/03-geometry.ts` o en la interfaz, sección Geometría:

```ts
layers: { wallsX: 'MUROS_X', wallsY: 'MUROS_Y', lintels: 'DINTELES',
  columns: 'COLS', sills: 'ALFEIZARES' },
sill: { height: 1.0 },
```

La altura inicial de 1 m es editable. Dibujar cada alféizar como polilínea cerrada
en su capa exclusiva, entre las caras de dos muros, con su tag. Longitud y posición
se leen de AutoCAD; material y espesor se heredan de los muros. Si los espesores
no coinciden o no se encuentran ambos apoyos, el flujo se detiene con un mensaje.
Omitir `layers.sills` conserva el comportamiento anterior.

Las áreas tributarias reutilizan la partición/bisectriz de los dinteles. Cada muro
recibe la mitad física del alféizar y la parte correspondiente de su área tributaria.
El metrado añade `peso_alfeizar` en la fila del muro y mantiene el centroide de cada
mitad para calcular el CM. El tarrajeo automático cubre ambas caras; las partidas
adicionales pueden seleccionar `sill-plan` (proyección horizontal) o `sill-faces`
(dos caras verticales). No duplicar el mismo revestimiento entre tarrajeo automático
y una partida adicional.

Modelo para alféizares integrados, sin juntas de aislamiento:

- Inferior: columna corta de albañilería apoyada en la base. Las mochetas se dividen
  a la altura del alféizar, conservando un único resultado en la base de cada muro
  por nivel y la deriva entre pisos completos. Las articulaciones están únicamente
  en las interfaces mocheta–alféizar; las conexiones rígidas de esta idealización
  se representan explícitamente, con offsets cero, en ambos modos de solera.
- Superiores: viga equivalente en el piso situado **debajo** de la ventana, con
  extremos rígidos dentro de los muros y continuidad de momentos en el vano.
  Se transforma a albañilería la sección de concreto de la viga inferior y su ancho
    de losa (cuatro espesores a cada lado para viga descolgada; tres para viga incluida
    en el espesor de losa), unido al paño del alféizar. Las propiedades
  A, I y factores de corte se obtienen con `@rolandoauqui99/geometry-ts`. Si existe un dintel en
  ese tramo, se integra en la sección equivalente en vez de superponer otra viga.
  El dintel del techo sobre la ventana conserva su tratamiento habitual.
    También se rigidiza la parte inferior de cada mocheta adyacente que coincide con
    la altura del pretil superior. El resto del muro conserva su sección flexible.

  Las secciones generales superiores se muestran con el espesor físico de albañilería,
  desde la cara inferior de la viga hasta la coronación del alféizar. El ancho de losa
  equivalente solo interviene en las propiedades analíticas, no en el ancho del sólido
  extruido. La colocación gráfica usa `StiffTransform=false` para conservar el eje
  analítico en el piso. El sólido sigue siendo una representación rectangular equivalente.

El modelo común incluye estas conexiones en ETABS, SAP2000 y OpenSees. Se puede
configurar un Group `sills` para seleccionarlas. El CR externo sigue siendo una
aproximación por muros independientes y no incorpora este acoplamiento.

La idealización inferior supone apoyo en cimentación; no corresponde a un primer
piso suspendido o sobre sótano. El modelo representa el comportamiento elástico
equivalente; no evalúa por sí solo la resistencia, fisuración o estabilidad fuera
del plano de los alféizares. Referencia: Espinosa Cazarín (UNAM, 2013), apartado
5.2.1, pp. 48–49, basado en Pérez-Gavilán (2012):
https://repositorio.unam.mx/contenidos/277551

  Criterios, casos de referencia y alcance de las verificaciones:
  [Modelado de alféizares](docs/alfeizares.md).


SAP2000 usa patrones Quake con Auto Lateral Load **User Loads** mediante
`cAutoSeismic.SetUserLoad/SetUserLoadValue`. Cada diafragma recibe Fx, Fy, Mz y
las coordenadas globales calculadas por APP-ALBA. Se verifica la lectura de retorno
del tipo, fuerzas, momentos y coordenadas. La excentricidad automática adicional
es cero porque Mz ya incluye la torsión accidental configurada; no se añaden
cargas nodales duplicadas ni se configura un Mass Source. Los casos combinados
conservan los factores de los mismos patrones elementales.

La entrada única es `examples/ejecutar-proyecto.ts`. Reemplaza el ejecutor MJS y
la carpeta anterior de solo modelado; los cálculos viven en módulos reutilizables
bajo `src/`, no en los archivos de entrada.

Desde la raíz de APP-ALBA, con AutoCAD y su bridge activo (`STARTBRIDGE`):

```powershell
npm run project:run --workspace @app-alba/structural-analysis
```

También puedes ejecutar directamente, después de compilar:

```powershell
tsx packages/structural-analysis/examples/ejecutar-proyecto.ts
```

Requiere Node 22.18 o posterior para ejecutar TS sin tsx. ETABS se reutiliza si
está abierto o se inicia si está cerrado. El análisis crea un modelo nuevo en
esa instancia; guarda antes los cambios del modelo activo que quieras conservar.

## Archivos de entrada

Todos están en `examples/project/`, sin conexiones ni ejecuciones al importarlos.
Revisa la configuración en el orden numerado; `project.ts` reúne las entradas al final:

| Archivo | Configuración |
| --- | --- |
| `01-files.ts` | Rutas explícitas para intermedios, resultados finales y reportes detallados de ETABS |
| `02-execution.ts` | Modo de ejecución, motores y unidades de reporte |
| `03-geometry.ts` | Capas, ventana del plano, niveles, losa, dinteles, soleras, tolerancias y origen XYZ |
| `04-materials.ts` | Albañilería, concreto único, f'c y pesos específicos |
| `05-loads.ts` | Sobrecarga, fracción sísmica, Z/U/S/C/R/T, centro de rigidez, torsión y combinaciones |
| `06-drawings.ts` | Secciones X/Y y áreas tributarias: posición, capas, etiquetas y hatch |
| `07-etabs.ts` | Conexión y grupos de resultados, modelado, grillas, apariencia, refuerzo y nombres |
| `project.ts` | Reúne la configuración tipada del proyecto |

## Partidas permanentes por área

`05-loads.ts` permite definir `metering.areaWeights`, sin nombres de acabados
preestablecidos. Cada partida contiene `name`, `weightPerArea` (kN/m²) y
`surfaces`: `internal-tributary` usa las celdas internas calculadas;
`solera-plan` usa la proyección física del muro; `lintel-plan` las mitades de
dintel que pertenecen a ese muro. Cada dintel se divide por la mitad de su longitud
entre los muros de sus extremos, con el mismo criterio de contacto del modelado.
Su área tributaria también se divide por ese plano medio. Las superficies
resultantes se usan en el metrado, las partidas adicionales, el dibujo y los CSV.
No se usan las áreas transformadas ni se altera el tratamiento de las columnas.
En el proyecto, `targets.categories` selecciona `wall-x` o `wall-y`;
`targets.tags` restringe por etiqueta de muro, incluyendo sus superficies
asignadas de dintel. Ambos filtros se intersectan. `levels` limita los niveles;
si se omite, se aplica a todos, incluida la azotea.

Las superficies se unen dentro de cada partida, descontando solapes incluso
entre apoyos. Un solape se atribuye al primer apoyo por orden de etiqueta;
el peso y los primeros momentos totales se conservan. Las partidas distintas
son capas independientes: sus pesos se suman aunque usen el mismo espacio.
No se descuenta automáticamente un acabado ya incluido en otra partida.

Para caras laterales/inferiores puede usarse `additionalAreas: [{tag, area,
centroid: {x, y}}]`: son áreas desarrolladas netas medidas por el usuario (m²),
sin unión geométrica con las proyecciones. El centroide opcional está en
coordenadas originales CAD, en metros; por defecto se usa el centroide físico
del apoyo. Estas partidas permanentes participan al 100% del peso sísmico;
el factor de participación de carga viva no las reduce.

`metrado.csv` reúne el resumen y detalle en una fila por muro y nivel y una
columna de peso por partida adicional, usando el nombre elegido por el usuario.
También incluyen longitud, espesor físicos, área tributaria y las partidas
existentes (muro, tarrajeo, solera, mitad de dintel, losa y carga viva participante).
No contienen volúmenes ni filas independientes de dinteles. El archivo anterior
`<id>-partidas-por-area.csv` se retira al regenerar los reportes. También se
retiran las copias anteriores `metrado-detalle.csv` y `fuerzas-sismicas.csv`: los
datos completos quedan en `metrado.csv` y `fuerzas-sismicas-detalle.csv`.
Las referencias `files.meteringDetail` y `files.forces` apuntan a esos mismos
archivos para conservar compatibilidad de los módulos llamadores.

El centro de masa usa los centroides reales de las porciones de losa, dintel y
áreas de carga, sin concentrar esos pesos en el centro geométrico del muro.
`centros-masa-detalle.csv` agrupa sus pesos y primeros momentos por muro y nivel;
sus coordenadas representan el centro ponderado de todos los pesos asignados
a ese muro, respecto al origen común del plano.

El proyecto calcula peso **sísmico**, sin acumulación gravitacional de pisos.
En `05-loads.ts`, `liveLoadPerArea` y `seismicLiveLoadFactor` corresponden a los
pisos; `roof.liveLoadPerArea` y `roof.seismicLiveLoadFactor` se aplican al último
nivel. Todos son valores editables. La configuración inicial del techo usa
0.10 tf/m² y participación 0.25. El futuro metrado de servicio es otro flujo:
este cambio no lo sustituye ni lo ejecuta.

## Grillas automáticas

`07-etabs.ts` usa `grid.automatic: 'wall-nodes'`: cada frame vertical tiene una
intersección X/Y en su posición analítica final, después de trasladar el modelo.
Puede producir más líneas que una grilla convencional. `'wall-axes'` conserva
solo los ejes longitudinales: X para muros Y e Y para muros X; ese esquema no
genera necesariamente una intersección en cada centro de muro. Las coordenadas
manuales `grid.x/y`, cuando se especifican, sustituyen la generación automática
en esa dirección y se interpretan en coordenadas originales del plano (metros).

Las dimensiones están en metros; las propiedades y cargas usan kN-m después de
las conversiones explícitas de `engineering-units`. `drawingLengthUnit` indica
la unidad original del CAD; `reportUnits` cambia las unidades de resultados.
Todos los CSV del proyecto usan las unidades elegidas en `02-execution.ts`,
incluidos áreas, volúmenes, inercias, módulos, rigideces y flexibilidades.
Los centroides de secciones, elementos del metrado, CM y CR usan un mismo origen:
el mínimo X/Y real de la geometría seleccionada del plano (muros, dinteles, losas
y columnas), antes de `placement`. No es el mínimo particular de cada muro ni
el límite de la ventana `planBounds`. El modelo conserva sus coordenadas y
`placement` originales; solo se expresan localmente las coordenadas de estos CSV.

`planBounds` selecciona entidades completas dentro de una ventana del CAD, en
metros antes de trasladar el modelo. La entrada está configurada para el plano
actual alrededor de X=968..973 e Y=325..329. Ajusta esos límites si mueves el
plano; puedes omitirlos si las capas contienen solamente un plano. Los tags de
muros y dinteles deben ser únicos. Los tags faltantes usan el handle y producen
una advertencia; los repetidos indican los handles que debes revisar.

## Solo visualizar el modelo

Para trabajar sin ETABS, SAP2000 ni OpenSees, selecciona **Secciones, áreas y
metrado — sin motores** (`execution.mode: 'preparation'`). En **Resultados de
preparación** marca `sections`, `tributary` y/o `metering`; debe haber al menos
una opción. `metering` calcula áreas internamente aunque no pidas su informe ni
su dibujo. Los controles de motores, sismo y conexiones quedan deshabilitados;
los controles de metrado y dibujos se habilitan según la selección. Las opciones
de dibujo existentes siguen controlando si además se dibuja en AutoCAD.
El modo y las operaciones se eligen con botones. **Modelado y análisis** activa
secciones, áreas y metrado; **Solo modelado** activa secciones; **Metrado** activa
áreas como dependencia. Los botones **Dibujar** de secciones y áreas son
independientes del cálculo y mantienen la configuración de capas, posición y
estilo de la sección de dibujos. No se puede desactivar una operación requerida
por otra activa. El servidor también valida las dependencias al guardar.

```ts
mode: 'preparation',
preparation: { sections: true, tributary: true, metering: true },
engines: { etabs: false, sap2000: false, openSees: false },
```

Este modo reutiliza las tablas de secciones, áreas, metrado, centros de masa y
verificación axial habilitada. Exporta al Excel/CSV y a las rutas configuradas,
sin calcular fuerzas sísmicas ni ensamblar un modelo. No elimina informes de
corridas anteriores; el Excel nuevo contiene solo lo seleccionado. Las
conexiones de apoyos siguen siendo necesarias para repartir pesos en metrado;
una consulta solo de secciones no exige ensamblar dinteles entre muros.

En `examples/project/02-execution.ts`, configura `mode: 'model'` y activa ETABS o
SAP2000. En la interfaz elige **Solo modelado, sin cargas sísmicas**. Este modo
prepara la geometría, secciones transformadas, materiales, brazos rígidos,
alféizares, diafragmas, grillas y grupos; guarda el modelo para completar sus
cargas manualmente. No calcula áreas tributarias, metrado, CM/CR ni fuerzas
sísmicas; no asigna patrones/casos sísmicos, no ejecuta análisis y no genera
informes. El punto maestro del diafragma es una referencia geométrica, no un
centro de masa calculado. El modo `analysis` conserva el procedimiento completo.
Las conexiones geométricas siguen validándose en ambos modos.

Usa `mode: 'analysis'` para ejecutar los motores habilitados y exportar resultados.
Al terminar, ETABS queda bloqueado con los casos solicitados en estado Finished.
El modelo se guarda antes de analizar; no se vuelve a emitir un Save con ruta
explícita después de RunAnalysis, porque puede descartar los resultados en ETABS.
El proceso verifica bloqueo y estado de los casos antes de declarar el éxito.
El comando de ejecución es el mismo para ambos modos.

## Procedimiento

1. Captura una sola vez las geometrías seleccionadas, elimina coincidencias y
   conserva ese conjunto durante toda la ejecución.
2. Detecta paños y calcula áreas tributarias. Esas mismas celdas se exportan,
   se dibujan y se usan para repartir la sobrecarga en el metrado.
3. Metrado sísmico y centro de masa por piso con los módulos existentes. Se
   conserva el criterio de alturas tributarias entre niveles y la fracción de
   carga viva configurada. La planta configurada se repite en todos los niveles.
4. Calcula V=ZUCS·P/R con `e030_2026.staticAnalysis` y distribuye V por alturas.
   Para sismo moderado se configura R=6, coherente con el módulo E.070 del
   proyecto. Es una respuesta lineal a ese nivel de sismo: no se aplica otra
   reducción de 0.5 ni se multiplica la respuesta por R al exportarla.
5. Fusiona los muros X/Y con sus columnas transformadas con Ec/Em. El modelo,
   el dibujo y el CSV utilizan los mismos resultados de fusión. Las propiedades
   geométricas se obtienen con `@rolandoauqui99/geometry-ts`.
6. Traslada el modelo y sus grillas al origen solicitado, crea los frames,
   diafragmas y patrones/casos SX y SY. Aplica las fuerzas en el centro de masa
   de cada nivel, mediante User Loads o el mecanismo compatible de cargas nodales.
7. Ejecuta ETABS y, opcionalmente, OpenSees. Extrae V/M en el plano en el extremo inferior
   de cada muro en cada nivel. Valida convergencia, equilibrio y cobertura de
   resultados antes de publicar las tablas CSV.

Se conservan SX/SY sin excentricidad adicional como referencia; la entrada activa
también torsión accidental y casos combinados 100/30. El metrado determina el peso sísmico
externamente; este flujo no añade un análisis gravitacional ni diseño de armaduras.
Los parámetros Z/U/S/C y la aplicabilidad del método deben corresponder al proyecto.

## Salidas

Las rutas se eligen en `examples/project/01-files.ts`: `intermediateDirectory`
recibe secciones, áreas tributarias, metrado, fuerzas sísmicas y procedimiento;
`outputDirectory` recibe el modelo ETABS y los resultados finales;
`etabsReportsDirectory` recibe directamente los CSV detallados numerados.
Puedes usar carpetas distintas o la misma. Se crean si no existen. El flujo
no añade subcarpetas a ninguna de estas rutas.

Por defecto: resultados en `artifacts/project/ALBA/` e intermedios en su
subcarpeta `intermedios/`, dentro del proyecto original.

| Archivo | Contenido |
| --- | --- |
| `ALBA-secciones.csv` | Propiedades geométricas de todos los muros X/Y con tags |
| `ALBA-areas-tributarias.csv` | Área acumulada por soporte, incluyendo dinteles |
| `ALBA-metrado.csv` | Contribuciones de peso por nivel, componente y entidad |
| `ALBA-fuerzas-sismicas-detalle.csv` | Pesos, alturas, alpha y fuerza horizontal por nivel (misma magnitud para X/Y en este análisis) |
| `ALBA.edb` | Modelo ETABS con patrones, casos, grillas y resultados |
| `ALBA-cortantes-momentos.csv` | Tabla por muro y nivel: V2/M3 para SX en muros X; V3/M2 para SY en muros Y |
| `ALBA-acciones-detalle.csv` | Todos los muros en cada caso, por nivel, con V/M en su plano y P |

Las acciones son magnitudes en la base del tramo de muro de cada piso, no la
suma de reacciones de cimentación. El detalle incluye la estación `bottom`.
Los CSV se sobrescriben; un fallo de análisis elimina las tablas anteriores de
acciones para no presentarlas como resultados nuevos. Los reportes de preparación
se conservan si falla ETABS, para permitir revisar el procedimiento.
Los dibujos se añaden en capas de salida separadas y no se usan como entradas;
repetir una ejecución con dibujo activo añade otra representación.

## Representación en ETABS

### Reportes detallados en modo analysis

`examples/project/07-etabs.ts` activa `etabs.results.detailed: true`. Los reportes
solo se leen después de ejecutar el análisis; `mode: 'model'` conserva su flujo
sin consultar resultados. La entrada actual sigue en el modo que hayas elegido;
cámbialo a `mode: 'analysis'` para generar las tablas.

Además de los CSV existentes, los archivos numerados se guardan directamente
en `files.etabsReportsDirectory`, la ruta que tú elijas en `examples/project/01-files.ts`:

| Archivo | Contenido |
| --- | --- |
| `01-desplazamientos-pisos.csv` | UX/UY y giro RZ en el nodo maestro de cada diafragma |
| `02-desplazamientos-nodos.csv` | UX/UY/UZ, RX/RY/RZ y coordenadas de todos los nodos modelados |
| `03-derivas-muros.csv` | Diferencias de desplazamiento y deriva a igual X/Y entre extremos del muro |
| `04-derivas-maximas-pisos.csv` | Máximas magnitudes X/Y entre ejes de muro, con el muro que gobierna |
| `05-reacciones-apoyos.csv` | Seis componentes con signo por empotramiento |
| `06-reacciones-globales.csv` | Seis componentes nativas y punto de referencia de los momentos |
| `07-resultantes-entrepiso.csv` | Suma firmada de fuerzas y momentos de sección de todos los muros en la base del entrepiso |
| `08-muros-extremos.csv` | P/V2/V3/T/M2/M3 con signo en base y cabeza de cada tramo de muro |
| `09-dinteles-soleras-extremos.csv` | Las seis componentes en primera/última estación disponible |
| `10-diagramas-estaciones.csv` | Todas las estaciones devueltas por ETABS, sin interpolar |
| `LEEME.txt` | Unidades, signos, referencias y alcance de las tablas |

Cada tabla identifica caso, piso y entidad cuando corresponda. Se conservan
los valores numéricos sin redondear, con unidades en las columnas y etiquetas
ordenadas numéricamente. Los diagramas usan ejes locales CSI; las reacciones y
desplazamientos usan ejes globales de los nodos creados por este modelo. Los CSV
anteriores de V/M conservan magnitudes y su formato previo.

Las derivas son respuestas directas de los casos configurados, sin aplicar
amplificación normativa. El máximo entre los ejes de muro no representa
necesariamente el máximo en un borde de losa no modelado. Las resultantes de
entrepiso transportan los momentos a (X=0,Y=0,Z=corte), incluyendo los brazos
de fuerzas axiales y cortantes. En modo end-offsets no se crean resultados
ficticios de soleras: no existen esos frames. Las estaciones de los dinteles
con offsets corresponden al tramo con resultados disponible en ETABS.

### Centro de rigidez, torsión y aplicación de las cargas

En `05-loads.ts`:

```ts
torsion: {
  application: 'explicit', // Alternativa: 'etabs-center-of-mass'.
  rigidity: { endCondition: 'cantilever' }, // Alternativa: 'fixed-fixed'.
  accidental: { enabled: true, ratio: 0.05 },
  // combinations: [{ id: 'ENV_X', type: 'absolute', design: 'x', terms: [{ caseId: 'SX', factor: 1 }, { caseId: 'TX', factor: 1 }] }],
  // dimensions: { 'Nivel 1': { x: 8, y: 6 } }, // Metros; opcional.
},
```

El centro de rigidez es una aproximación por muros independientes de cada
entrepiso, sin acoplamiento de dinteles ni entre niveles. Para cada muro se usa
`geometry.levels[].wallHeight` de su nivel, excluyendo el espesor de losa, E/G del
material, I de la sección transformada y As según `modeling.wallSections.inPlaneShearArea`.
`K = 1 / (h³/(cEI) + h/(GAs))`, con c=3 para voladizo y c=12 con giros impedidos
en ambos extremos. La elección es una hipótesis de este cálculo aproximado;
no modifica los apoyos ni las liberaciones del modelo ETABS.
`X_CR = Σ(Ky·X)/ΣKy` y `Y_CR = Σ(Kx·Y)/ΣKx`, usando los ejes de los frames.
El área de corte efectiva ya contiene el factor de forma; no se multiplica otra vez.

`explicit` mantiene `LoadAtCM=No`, coordenadas del CM externo y `EccRatio=0`.
En SX/SY, Mz=0. Sus variantes `_ACC_POS` y `_ACC_NEG` reciben Mz=±Fi·eacc,
con eacc=ratio·dimensión perpendicular. Se usa Fi del nivel, no la cortante
acumulada. Las dimensiones por defecto son la envolvente física de las losas
seleccionadas; puedes sobrescribirlas por nivel. No se usa `planBounds` como
dimensión del edificio. La torsión natural de referencia respecto al CR es
`(X_CM-X_CR)·Fy - (Y_CM-Y_CR)·Fx`; se exporta, pero no se suma a Mz en el CM.

`etabs-center-of-mass` activa `LoadAtCM=Yes`, envía Mz=0 y ratios con ambos signos
en los patrones User Loads. ETABS utiliza su propio CM y el ancho entre los puntos
asignados al diafragma, que pueden diferir del metrado externo y de los límites
físicos de la losa. Los CSV previos de APP-ALBA son referencias externas en este modo.
No se crea ni modifica una Mass Source ni se usan User Coefficients: las fuerzas
laterales se siguen calculando en APP-ALBA. Después del análisis se exige que ETABS
devuelva un CM y masa válidos y se comprueba el equilibrio con ese punto de aplicación.
Si no hay CM verificable, se informa el error; no se sustituye silenciosamente por
el CM externo. Este modo requiere la tabla User Loads y solo permite ETABS como motor.
El modo explícito admite el mecanismo compatible de cargas nodales en versiones
sin esa tabla y permite comparar con OpenSees.

Con `100-30` se crean casos estáticos lineales con signos independientes:
±SX_ACC_POS/NEG ±0.30·SY y ±SY_ACC_POS/NEG ±0.30·SX. La excentricidad accidental
solo acompaña a la dirección del 100%. Son casos derivados de los patrones
elementales, no fuerzas duplicadas. La entrada actual genera 6 patrones y 22 casos.
Se conserva R=6 para sismo moderado, sin otro factor 0.5.
La tabla `envolvente-muros.csv` conserva los máximos V/M/P entre todos los casos,
incluidos SX/SY de referencia, e identifica un caso gobernante para cada magnitud.
Sus máximos no representan necesariamente una misma condición concurrente.
El CSV ancho anterior conserva SX/SY; `acciones-detalle.csv` contiene todos los casos.

Referencias: [E.030:2026, artículos 28 y 37](https://cdn-web.construccion.org/normas/files/vivienda/RM_183-2026-VIVIENDA.pdf)
y [User Loads de CSI](https://docs.csiamerica.com/help-files/etabs/Menus/Define/Load_Patterns/User_Seismic_Wind_Loads_on_Diaphragms.htm).

### Un único Excel para todo el proyecto

Se utiliza **ExcelJS** como dependencia del proyecto. `ProjectAnalysisWorkflow`
reúne las mismas tablas tipadas que alimentan los CSV: no lee archivos previos,
no vuelve a analizar la geometría ni repite los cálculos estructurales.

En `examples/project/01-files.ts`, define la ruta completa:

```ts
excelFilePath: 'C:/Proyectos/OUT/ALBA-resultados.xlsx',
```

En `examples/project/02-execution.ts`, elige el formato:

```ts
reportFormat: 'xlsx', // 'csv' o 'both'
```

El archivo `project.ts` pasa esos valores mediante `reports: { format,
excelFilePath }`. Los módulos externos pueden usar la misma opción. Si `reports`
se omite, se conserva el comportamiento anterior de exportar CSV.

El libro comienza con **Resumen** e **Indice**, con enlaces a las hojas de
parámetros, secciones, áreas tributarias, metrado, CM, rigideces/CR, fuerzas,
torsión y casos. Después del análisis incorpora acciones por muro, envolventes,
comparaciones y los reportes detallados disponibles de cada motor. ETABS y
SAP2000 tienen hojas diferenciadas; las tablas vacías se omiten.

Las hojas tienen filtros, encabezados y primera columna inmovilizados, unidades,
anchos ajustados y números reales con formato de presentación. El formato visual
no recorta la precisión almacenada. Los tags y nombres de partidas siguen siendo
texto, incluso si contienen números o signos.

En modo `model` no se genera ni actualiza el libro de resultados. En modo
`analysis`, se actualiza el archivo configurado con la preparación y los
resultados. Si falla un análisis, el libro conserva la preparación y marca el
estado fallido, sin hojas de resultados anteriores. El libro es un informe de
resultados calculados: editar celdas no recalcula el proyecto.

En formato `xlsx` no se escriben CSV nuevos ni se modifican los CSV anteriores;
los modelos conservan sus rutas de configuración. El formato `both` genera
Excel y CSV. Las rutas devueltas en
`files` corresponden a archivos publicados; `files.workbook` identifica el Excel.
Para reemplazarlo, ciérralo si está abierto en Excel. La escritura es temporal y
se reemplaza el libro completo al terminar, evitando archivos parciales.

### Convención de encabezados CSV

Los campos descriptivos usan minúsculas y guion bajo: `muro`, `nivel`, `caso`,
`peso_muro_tf`, `area_tributaria_m2`. Las unidades configuradas aparecen al final;
se conservan los símbolos estructurales habituales: `A`, `Ix`, `Iy`, `As`, `E`,
`G`, `K`, `P`, `V2`, `V3`, `M2`, `M3`, `Fx`, `Fy` y `Mz`.

| Encabezado (ejemplo en m y tf) | Significado |
| --- | --- |
| `xc_m`, `yc_m` | Centroide geométrico de la sección |
| `xcm_m`, `ycm_m` | Centro de masa: por muro en el detalle; por nivel en el resumen |
| `xcr_m`, `ycr_m` | Centro de rigidez del nivel |
| `x_m`, `y_m` | Eje del muro en rigideces; coordenada global del nodo en resultados CSI |
| `ex_m`, `ey_m` | Diferencia firmada CM menos CR en X/Y |
| `peso_x_tf-m`, `peso_y_tf-m` | Primeros momentos del peso; `sum_` indica su sumatoria |
| `gamma_muro_tf/m3` | Peso específico; `gamma_tarrajeo` y `gamma_concreto` siguen el mismo criterio |
| `q_losa_tf/m2`, `q_cv_tf/m2` | Cargas por unidad de área |
| `factor_cv` | Fracción de carga viva participante en el peso sísmico |
| `Mz_natural_cr_tf-m`, `Mz_accidental_tf-m`, `Mz_total_cr_tf-m` | Momentos torsores de referencia |
| `V_plano_tf`, `M_plano_tf-m` | Cortante y momento en el plano del muro |
| `ux_m`, `uy_m`, `uz_m`; `rx_rad`, `ry_rad`, `rz_rad` | Desplazamientos y giros globales |
| `deriva_x`, `deriva_y` | Derivas adimensionales |
| `elemento_csi`, `nodo_csi` | Identificador del elemento/nodo en ETABS o SAP2000 |

Las coordenadas de preparación conservan el origen local común del plano;
los resultados CSI conservan los ejes globales del modelo. El centroide de
sección sin `coordinateOrigin` conserva el origen local propio de la sección.
Los nombres personalizados de partidas y niveles se respetan. El cambio de
encabezados se aplica al regenerar los CSV; los nombres de archivos se conservan.

### CSV del procedimiento en intermediateDirectory

Todos se guardan directamente en la ruta indicada en `01-files.ts`:

| Sufijo del archivo | Detalle |
| --- | --- |
| `-parametros-analisis.csv` | Una sola vez: Z/U/S/C/R, coeficiente, peso total, cortante basal, periodo, exponente y denominador de distribución; entradas constantes de metrado/rigidez agrupadas por informe |
| `-metrado.csv` | Una fila por muro y nivel: longitud, espesor, área tributaria, áreas en planta de muro/solera/dinteles/alféizares asignadas, altura tributaria, cargas unitarias variables y pesos por partida (sin volúmenes) |
| `-centros-masa-detalle.csv` | Cada muro/nivel con P, centroide ponderado local X/Y y productos P·X/P·Y |
| `-centros-masa.csv` | Sumatorias P/P·X/P·Y y CM local por nivel |
| `-rigideces-muros.csv` | Muro/nivel/dirección, altura propia y E/G/I/As usados; rigidez final K. Sin flexibilidades parciales, coordenadas ni productos auxiliares |
| `-centros-rigidez.csv` | Sumatorias de rigidez y primeros momentos locales, CR, CM y diferencias X/Y |
| `-fuerzas-sismicas-detalle.csv` | Solo datos del nivel: Pi, hi, Pi·hi^k, alpha y Fi |
| `-torsion-sismica.csv` | Fuerzas, dimensión perpendicular, excentricidad y momentos natural/accidental/total por caso/nivel |
| `-casos-sismicos.csv` | Solo términos y factores de las combinaciones lineales, sin filas triviales de patrón consigo mismo |

Las unidades se derivan de fuerza/longitud en `02-execution.ts` y se identifican
en cada encabezado. Se conserva la precisión numérica. Para informe se omiten
handles, fórmulas, factores genéricos e identificadores internos duplicados.
Los informes se exportan en Excel, CSV o ambos, sin archivos JSON de resultados.
Los parámetros globales se presentan una sola vez en `parametros-analisis.csv`.
Las entradas de metrado y E/G se trasladan allí únicamente cuando son constantes;
si varían se mantienen por fila. Se omiten columnas de componentes enteramente
nulos o no aplicables. Las contribuciones del CM de igual elemento, componente
y posición se suman antes de exportar, conservando pesos y primeros momentos;
las de peso cero no generan filas. Se conservan todos los niveles y casos:
que dos resultados tengan igual valor no significa que uno deba eliminarse.
En modo explícito, el Mz aplicado en CM es el M_accidental de la tabla de torsión;
se omite la columna duplicada. En modo automático, ese momento es una referencia
externa y ETABS recibe Mz=0 más el ratio accidental.
Por nivel/caso, los muros se agrupan primero en X y luego en Y, ordenados de forma
natural: M1X, M2X, M10X, M1Y, M2Y, M10Y.
Se omiten tablas de combinaciones cuando no hay combinaciones definidas. Los CSV
de resultados usan una sola cabecera rectangular, sin títulos ni separadores
intercalados; se omiten columnas vacías y filas exactamente repetidas, conservando
ceros, todos los casos/niveles y discontinuidades de fuerzas en una estación.
El resumen ancho usa V/M en el plano: V2/M3 para X y V3/M2 para Y.
La tabla geométrica mantiene A, xc, yc, Ix, Iy, J, rx, ry, p, kx y ky; omite xSpan/ySpan.

El peso de losa que recibe cada apoyo se obtiene del peso original de cada paño
por su fracción de área tributaria. Se verifica que la suma de todas las columnas
y elementos conserve el peso sísmico del nivel. Esta distribución es para el
metrado de solicitaciones por apoyo: el CM conserva las posiciones originales
de los componentes. La losa aporta en su propio centroide, mientras la carga
viva conserva la posición de su apoyo según el criterio existente. No se concentra
todo el peso de losa en el eje del muro para calcular el CM. Se exportan por separado
los productos que realmente lo determinan: X_CM=Σ(P·X_local)/ΣP y Y_CM=Σ(P·Y_local)/ΣP.

Los factores originales del metrado se registran en `FloorMassCalculator`
al calcular cada peso; el exportador no vuelve a calcular geometría. Para muros,
la altura vertical tributaria sísmica es la semisuma de las alturas de nivel inferior
y superior (incluyen losa); en azotea solo hay media altura del nivel inferior,
según el criterio de metrado existente.

### Elementos y materiales

### Colores legibles

Configura `etabs.appearance.colors` en `examples/project/07-etabs.ts`:

```ts
appearance: {
  displayUnits: execution.reportUnits,
  colors: {
    walls: 'yellow',
    lintels: '#00c8dc',
    soleras: 'rgb(150, 220, 50)', // También { r: 150, g: 220, b: 50 } o [150, 220, 50].
  },
},
```

Los nombres no distinguen mayúsculas y admiten espacios alrededor. Se aceptan
los nombres comunes black, white, red, green, lime, blue, yellow, cyan, magenta,
orange, purple, gray/grey, silver, navy, teal, olive, maroon, pink, brown, gold,
violet e indigo, además de aliases en español para colores básicos. `green`
es verde RGB(0,128,0); `lime` es verde brillante RGB(0,255,0). `grren` es un error
de escritura y produce un mensaje que indica cómo corregirlo.

`toEtabsColor(...)` es reutilizable desde el paquete y convierte estos valores
al entero CSI. Los componentes RGB deben ser enteros entre 0 y 255. Los valores
numéricos antiguos siguen siendo enteros CSI; no se interpretan como hex web.
Un color inválido se rechaza antes de modificar el modelo en ETABS.

El símbolo `#` se reserva para hexadecimal (`#RRGGBB` o `#RGB`); los nombres se
escriben sin él: `yellow`, `green`, `blue`.

### Propiedades de las secciones de muro

En `examples/project/07-etabs.ts`, el grupo `modeling.wallSections` controla las
propiedades adicionales y el área de corte. Se conservan siempre `Area`, `I22`,
`I33` y el área de corte en el plano: `As2` para muros X, `As3` para muros Y.

```ts
modeling: {
  rigidArmMode: 'stiffness',
  wallSections: {
    inPlaneShearArea: 'effective', // O 'gross'.
    additional: {
      outOfPlaneShearArea: 'residual', // 'effective', 'gross' o 'none'.
      torsion: 'residual',            // false, o una constante torsional explícita en m4.
      radiiOfGyration: true,           // false desactiva R22/R33.
      elasticSectionModuli: false,     // O { s22: ..., s33: ... } en m3.
      plasticSectionModuli: false,     // O { z22: ..., z33: ... } en m3.
    },
  },
},
```

- `effective`: usa A transformada por kx en X, o por ky en Y, de `@rolandoauqui99/geometry-ts`.
- `gross`: usa L*t del muro físico original, sin factor de corte, aletas ni
  ampliaciones de columnas transformadas. No cambia el área axial transformada
  ni las inercias. Las propiedades geométricas del CSV siguen siendo las de
  `@rolandoauqui99/geometry-ts`; la elección de área para análisis se aplica al modelo estructural.
- El área fuera del plano usa el otro eje: As3=A*ky para un muro X y As2=A*kx
  para un muro Y si eliges `effective`. `residual` conserva el área de corte
  seleccionada en el plano multiplicada por la razón residual existente;
  `gross` usa L*t y `none` envía cero.
- Los radios activados son sqrt(I22/Area) y sqrt(I33/Area), usando las inercias
  asignadas. `torsion: 'residual'` conserva la constante residual anterior; no
  se sustituye por el momento polar J. También puedes indicar una constante propia.
- Los módulos S/Z adicionales son valores explícitos, no cálculos automáticos:
  la llamada actual solo admite un S22/S33 por eje. `false` envía cero, igual
  que cualquier propiedad adicional desactivada; los argumentos de SetGeneral
  siguen siendo obligatorios para la API aunque una propiedad esté desactivada.

Los valores de entrada actuales preservan el comportamiento anterior. La
selección de área de corte en el plano se transmite al modelo compartido y a
OpenSees cuando se ejecuta; los controles adicionales de asignación corresponden
a ETABS. Los valores inválidos se rechazan antes de reemplazar el modelo ETABS.

### Personalización de nombres

En `examples/project/07-etabs.ts`, el grupo `names` es opcional:

```ts
names: {
  materials: {
    masonry: 'Albanileria fm 65',
    concrete: 'Concreto fc 175',
  },
  sections: {
    walls: { M1X: 'Muro principal X', M2Y: 'Muro central Y' },
    wallPrefix: 'MURO',
    lintels: 'DINTEL 13x30',
    soleras: 'SOLERA 13x20',
  },
},
```

`walls` usa los tags reales del CAD como claves y asigna el nombre exacto de
la sección. Por defecto, los muros no listados usan exactamente su tag de AutoCAD,
sin prefijo, sin cambiar mayúsculas ni reemplazar caracteres: `M1X` en CAD,
`M1X` como sección/Pier en ETABS y `M1X` en los reportes. Solo si defines
`wallPrefix`, se usa `wallPrefix_TAG`. Los objetos frame conservan identificadores
únicos por muro y nivel; los CSV detallados incluyen ambos identificadores.
Dinteles/soleras comparten sección cuando sus propiedades
coinciden: la primera sección usa el nombre indicado y otras variantes reciben
`_2`, `_3`, etc. Si omites esos nombres, se conservan `ALBA_3D_LINTEL_1`,
`ALBA_3D_RIGID_ARM_1`, etc. Los materiales conservan `ALBANILERIA` y `CONCRETO`
cuando no se especifican nombres propios; ambos elementos horizontales siguen
usando un solo concreto.

Los nombres exactos se conservan, incluyendo espacios internos. Se rechazan
nombres vacíos, duplicados o tags desconocidos antes de inicializar el modelo,
para no sobrescribir una sección distinta. Las opciones de la API de bajo
nivel conservan compatibilidad; el proyecto adapta sus grupos en un solo módulo.

- Los muros son frames verticales equivalentes con propiedades de la sección
  transformada y una rigidez residual fuera del plano.
- Dinteles y soleras usan un único material `CONCRETO`, de tipo Concrete, con
  f'c=175 kgf/cm² en la entrada actual, y secciones rectangulares nativas.
- Modify/Show Rebar: soleras como Beam y dinteles como Column, según lo solicitado.
  Las barras y el material de acero se toman del catálogo existente de ETABS.
- `etabs.modeling.rigidArmMode: 'stiffness'`: frames de solera con modificadores amplificados
  y offsets manuales cero. `'end-offsets'`: conecta dinteles entre centros de
  muros y asigna offsets hasta las caras, sin frames amplificados. Son opciones
  excluyentes; no se garantiza equivalencia numérica para toda geometría.
- Los dinteles conservan sus liberaciones M3. Las dimensiones de solera son
  independientes y configuran los frames; su metrado conserva el criterio
  existente de viga de amarre con el espesor de losa.
- Las grillas automáticas siguen los ejes de los muros trasladados. Las manuales
  `etabs.grid.x/y` se introducen en coordenadas CAD originales, en metros, y reciben
  la misma traslación. `grid: false` las desactiva.

## Grupos de selección en ETABS

En `examples/project/07-etabs.ts`, `etabs.groups` organiza los elementos sin
cambiar sus propiedades estructurales. Se aplica al crear el modelo, tanto en
modo `model` como en `analysis`, antes de ejecutar el análisis.

```ts
groups: {
  categories: {
    walls: { name: 'MUROS', color: 'orange' },
    wallsX: { name: 'MUROS_X' },
    wallsY: { name: 'MUROS_Y' },
    lintels: { name: 'DINTELES' },
    soleras: { name: 'SOLERAS', color: 'blue' },
  },
  byLevel: { name: 'PISO_{level}' },
  byWall: false, // Alternativa: { name: 'MURO_{tag}' }.
  custom: [{
    name: 'MUROS_X_PRIMER_PISO',
    select: { categories: ['wallsX'], levels: ['Nivel 1'] },
  }],
},
```

Recomendación: categorías y niveles como agrupación principal. `byWall` es
opcional y reúne los frames verticales de un tag en todos los niveles. Los
grupos por nivel contienen muros, dinteles y soleras de ese nivel. Un elemento
puede pertenecer a varios grupos. Los grupos personalizados intersectan los
criterios indicados; las entradas dentro de cada lista son alternativas. Puedes
añadir `wallTags: ['M1X', 'M2Y']` usando los tags exactos de AutoCAD. Con un
filtro de tags, solo coinciden los muros y soleras asociados a esos tags.

Los colores identifican al grupo; los colores de las secciones siguen en
`appearance.colors`. Se aceptan los mismos nombres, RGB y códigos de color.
Se rechazan nombres duplicados, el nombre reservado `ALL`, niveles o tags
desconocidos antes de reemplazar el modelo. Cada asignación se verifica con
`GetAssignments`. Se habilita su uso para selección, sin activar opciones de
diseño ni construcción por etapas. No reemplazan a los diafragmas ni a los Pier.

Con brazos rígidos mediante `end-offsets`, las soleras no son objetos frame
independientes: se omiten del agrupamiento y no se crea un grupo vacío.
Usa `false` para desactivar una categoría, `byLevel` o `byWall`; `groups: false`
desactiva todos los grupos configurados. Los cambios aparecen en la siguiente
ejecución del proyecto; editar la configuración no modifica la instancia abierta.

## API y validación

`ProjectAnalysisWorkflow.prepare(query, drawing, options)` realiza la preparación,
exporta el procedimiento y dibuja según configuración. `analyze(prepared,
strategies)` ejecuta los motores y exporta las acciones. La entrada conecta los
clientes y delega; no contiene fórmulas geométricas ni sísmicas.

`Etabs3DStaticStrategy.createModel(...)` sigue disponible si otro módulo necesita
solo modelar. `analyze(...)` crea también patrones y casos y ejecuta el análisis.

```powershell
npm run typecheck:inputs --workspace @app-alba/structural-analysis
node --test packages/structural-analysis/tests/*.test.mjs
```


### Interfaz gráfica de configuración

Desde la carpeta original `APP-ALBA`, abre **`abrir-configuracion.cmd`** con doble
clic o ejecuta `npm run project:ui`. Se abre una interfaz local en
`http://127.0.0.1:5072`, con nueve secciones de formularios:

1. Rutas y archivos.
2. Ejecución: motores, modo y unidades.
3. Geometría: capas, selección, niveles y origen.
4. Materiales: E, G, Poisson, f’c y pesos específicos, en tf y m.
5. Metrado: entrepisos, techo y partidas adicionales.
6. Sismo: factores, rigidez, torsión, casos y excentricidades.
7. Dibujos: desplazamientos, capas, etiquetas y hatch.
8. Modelo: secciones, grillas, colores, refuerzo, nombres y grupos.
9. Conexiones de ETABS y SAP2000.

Las opciones se obtienen de los tipos TypeScript actuales, también los campos
opcionales y las variantes de losas, propiedades, colores y grupos. Los objetos
opcionales se habilitan con **Configurar**; las listas permiten añadir, duplicar,
quitar y ordenar entradas. Los mapas por tag o nivel permiten añadir claves.
Los colores aceptan nombres, hexadecimal, RGB por componentes, tuplas e enteros
CSI, según el tipo existente.

**Validar** revisa tipos y consistencia sin ejecutar el análisis. **Guardar
configuración** escribe `examples/project/project.config.json`. El ejecutor
`examples/ejecutar-proyecto.ts` lee ese archivo para correr exactamente el mismo
flujo, conservando los cálculos y estrategias existentes. Si no existe el JSON,
utiliza los archivos numerados de TypeScript. Mientras exista el JSON guardado,
éste tiene prioridad sobre las ediciones posteriores de los archivos base.

Se pueden exportar e importar configuraciones JSON. **Cargar valores de
TypeScript** pone los valores base en el formulario; solo se aplican al guardar.
La interfaz muestra E, G y f’c en tf/m², cargas por área en tf/m² y pesos
específicos en tf/m³. Las longitudes permanecen en metros. La conversión a las
unidades internas es automática al editar y no modifica valores sin editar;
los pesos específicos repetidos en material/metrado se sincronizan al editarlos.
Las unidades de informes son independientes de estas unidades de entrada.
Guardar o abrir la interfaz no conecta con AutoCAD ni crea/reemplaza modelos.
La ejecución continúa con `npm run project:run --workspace @app-alba/structural-analysis`.

El servidor solo escucha en este equipo y el acceso directo reutiliza una
instancia existente. Para verlo en consola: `npm run project:ui:serve --workspace
@app-alba/structural-analysis`. Si cambias las bases TypeScript mientras el
servidor está abierto, reinícialo para volver a cargarlas.


El panel **Rutas y archivos** se divide en **Salidas comunes**, **ETABS**,
**SAP2000** y **OpenSees**. Los destinos compartidos se editan una sola vez;
las pestañas de motor muestran las ubicaciones resultantes. OpenSees no requiere
un modelo externo: sus resultados van al Excel y a los CSV según el formato elegido.
En SAP2000, la ruta `.s2k` queda dentro de **Archivos auxiliares**, cerrado de
forma inicial. El bridge genera ese archivo de texto e importa las grillas;
no es un plano de entrada que el usuario deba crear. El modelo SAP2000 final es
el `.sdb`. La organización visual conserva las rutas que ya estaban configuradas.


Cada campo editable de ruta tiene **Examinar**. Los directorios abren el selector
nativo de carpetas de Windows; Excel, `.sdb` y `.s2k` abren el selector de destino
con el nombre actual precargado; los ejecutables y DLL de Conexiones abren el
selector de archivos existentes. Se parte de la ubicación actual o de su carpeta
existente más cercana. Cancelar no modifica el formulario. La selección devuelve
la ruta: no crea ni sobrescribe archivos ni ejecuta el modelo. Los cambios se
persisten al pulsar **Guardar configuración**.
