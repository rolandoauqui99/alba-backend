# Pórticos de concreto armado

Ruta independiente de la idealización de albañilería: geometría → propiedades → conectividad → condiciones y cargas → motor.

## Ejecutar el ejemplo

Desde la raíz APP-ALBA, después de compilar:

```powershell
node scripts/modules.mjs build --scope @app-alba/structural-analysis
npm run concrete:run --workspace @app-alba/structural-analysis -- --mode=prepare
```

El archivo de entrada lee exclusivamente el dibujo activo de AutoCAD/Civil 3D, con el bridge conectado, y exporta a `artifacts/concrete-example`. No define geometría de prueba en código. El parámetro `--cad` ya no es necesario; los comandos anteriores que lo incluyen siguen leyendo CAD.

Para un dibujo real con el bridge conectado:

```powershell
node packages/structural-analysis/examples/concrete/ejecutar-concreto.ts --cad --mode=prepare
node packages/structural-analysis/examples/concrete/ejecutar-concreto.ts --cad --engine=etabs --mode=model
node packages/structural-analysis/examples/concrete/ejecutar-concreto.ts --cad --engine=sap2000 --mode=analyze
```

Los modos CSI inicializan un modelo nuevo en la aplicación conectada: guarda previamente el modelo que necesites conservar. `prepare` solo lee CAD y escribe el modelo JSON. `model` con OpenSees entrega ese modelo intermedio, sin ejecutar análisis. La ruta de salida es configurable mediante `--output=...`.

## Preparar la planta y la configuración

Edita `examples/concrete/ejecutar-concreto.ts`:

- El ejemplo selecciona explícitamente `unitContext: {force:"tf",length:"m"}` en el adaptador CSI. El núcleo no impone unidades ni tiene `properties.units`. Para otra selección, cambia coherentemente todos los datos. Unidades del ejemplo: tonf y m. E y f'c en tonf/m², peso específico en tonf/m³, cargas uniformes en tonf/m y momentos en tonf·m. Los valores del ejemplo son datos ilustrativos, no una prescripción normativa.
- Columnas: polilíneas cerradas de segmentos rectos, simples y sin huecos (rectangulares, L, T, etc.). La variable `columnLayer` usa `COLUMN`. El centroide de área define el eje vertical entre `bottom` y `top`.
- Vigas: contornos rectangulares cerrados en las capas indicadas por `beamLayers` (`BEAMX` y `BEAMY`). `beams` admite un objeto fuente o una lista, conservando la capa de cada grupo para las reglas de propiedades. Las líneas abiertas de dos puntos requieren una sección de catálogo.
- Los tags se leen de los metadatos del dibujo. Por defecto, un tag faltante es un error. `missingTagPolicy: "handle"` permite usar `COLUMN:<handle>` o `BEAM:<handle>` cuando falte el tag, sin modificar el DWG. El ejemplo lo habilita explícitamente para CAD. Las cargas por tag deben usar esos identificadores si no hay etiquetas propias.
- Para extremos dibujados en las caras de columnas, configura `beamEndSnapDistance` por nivel. Un extremo que podría asociarse a más de una columna produce error. El programa no inventa una conexión.
- Cada nivel tiene sus propios selectores, cotas inferior/superior y capas. Reutilizar selectores replica expresamente la planta. Para plantas dibujadas en diferentes posiciones, usa selectores que entreguen coordenadas en una referencia común.
- Con `sectionSource: "cad"`, las columnas toman del contorno su área, centroide, ejes principales, inercias y áreas de corte, reutilizando @rolandoauqui99/geometry-ts mediante analysis-core. Solo se asigna el material. Las vigas toman el ancho de su contorno rectangular y el peralte de `depth`. Las líneas de eje requieren una sección de catálogo explícita; el catálogo es opcional para la ruta CAD.
- `depth` corresponde al eje local 2 y `width` al 3. I22 = depth·width³/12; I33 = width·depth³/12. Las vigas usan el eje 2 orientado hacia Z; las columnas verticales parten del eje 2 hacia X, antes del giro.
- Las reglas tienen prioridad explícita. Se resuelve cada propiedad por separado; contradicciones a igual prioridad y referencias inexistentes producen error. No se asigna una sección por defecto silenciosa.

Los cortes en intersecciones conservan `physicalId`, tag, handle y nivel. Los cruces a distinta elevación no se conectan; los solapes colineales se rechazan. Los ejes que cruzan a la misma elevación se consideran conectados.

## Posición del modelo

El flujo comparte `ModelCoordinatePlacement` con albañilería. Por defecto, coloca en (0,0,0) la referencia mínima X/Y de los ejes de columnas y la base; si no hay columnas usa los nodos físicos. Puedes definir `placement: { origin: {x:0,y:0,z:0}, sourceOrigin: {x:...,y:...,z:...} }` o conservar expresamente el sistema CAD con `placement: false`. El traslado es común a OpenSees, ETABS y SAP2000.

Los selectores de apoyos y cargas por posición/cota se evalúan en las coordenadas originales, antes del traslado. El modelo completo se coloca después: nodos físicos, maestros y geometría de barras. Los contornos locales de sección, las propiedades, las fuerzas y los momentos nodales aplicados no cambian por una traslación. Los momentos resultantes globales se expresan respecto al nuevo origen. `model-placement.json` registra referencia CAD, referencia de destino y desplazamiento para reconstruir las coordenadas originales. El DWG no se modifica.

## Condiciones y cargas

`supports` selecciona nodos físicos por cota, posición o tags, y asigna seis restricciones UX, UY, UZ, RX, RY, RZ. `diaphragms` configura diafragmas rígidos horizontales por cota. El nodo maestro es auxiliar, no una masa calculada.

Las cargas nodales usan [Fx,Fy,Fz,Mx,My,Mz] globales. `distribution: total` reparte el total entre los nodos físicos seleccionados; `each` aplica el valor a cada uno. Las cargas `uniform` se asignan por tag a cada tramo, en ejes globales. `selfWeight` genera carga distribuida a partir de área física y peso específico, sin duplicar el multiplicador automático CSI.

En CAD, el ejemplo conserva los dos niveles de 3 m y las fuerzas laterales ilustrativas; debes ajustarlos a tu proyecto. El caso G parte del peso propio; puedes añadir cargas uniformes mediante los tags o identificadores de las vigas. La distancia de conexión de extremos a centros se configura explícitamente en 0.30 m para este dibujo.

Si no se selecciona geometría, el error indica nivel y capas. Si un selector de nodos no coincide, el error identifica la regla de apoyo, diafragma o carga, junto con las elevaciones disponibles y la tolerancia. No se omiten condiciones ni cargas silenciosamente.

## Salidas y alcance

- `concrete-model.json`: nodos, barras, propiedades resueltas, apoyos, diafragmas y cargas.
- `assignments.json`: auditoría de material, sección, orientación, modificadores y reglas por barra.
- `concrete-results.json`: desplazamientos, reacciones y fuerzas por barra, con comprobación global de equilibrio. OpenSees devuelve fuerzas locales en extremos; CSI devuelve estaciones a lo largo de las barras.
- ETABS/SAP guardan además el archivo nativo del modelo.

Este flujo es de **pórticos elásticos tridimensionales con columnas poligonales y vigas rectangulares**. No incluye diseño de armaduras, fisuración automática, P-Delta, rótulas plásticas, placas/losas shell ni cálculo automático de acciones sísmicas. Las uniones son continuas. Las vigas conservan su eje físico del CAD; sus excentricidades se conectan mediante offsets rígidos, sin crear barras artificiales de gran rigidez. Los modificadores los especifica el usuario.

Se verificó OpenSees nativo contra un voladizo Timoshenko y carga uniforme, y con el edificio de dos niveles. En ETABS 21.2 se verificaron las 58 barras, los diafragmas y las columnas poligonales Section Designer del DWG. SAP2000 cuenta con pruebas de contrato; la prueba nativa no pudo completarse porque la aplicación no inició dentro del tiempo disponible.

## Secciones obtenidas del CAD

El ejemplo usa `sectionSource: "cad"`. No debes definir ancho ni largo de las columnas. Ajusta las capas, los niveles, materiales, apoyos y cargas del ejemplo a tu dibujo. Al repetir los mismos selectores en dos niveles se repite la planta. Para vigas dibujadas hasta las caras, ajusta `beamEndSnapDistance` según la geometría.

`csi.sectionDefinition` permite elegir dos rutas:

- `"general"`: envía A, AS2, AS3, I22, I33 y J como propiedades numéricas. Puede usar los valores calculados desde CAD o una sección de catálogo `type: "general"` con `properties` introducidas por el usuario. `width` y `depth` definen dimensiones de presentación. La sección General no representa gráficamente su contorno en L.
- `"section-designer"`: envía el contorno sólido real en coordenadas centroidales principales. ETABS lo importa mediante sus tablas Section Designer; SAP2000 usa `SDShape.SetPolygon`. El motor calcula sus propiedades. Se vuelven a leer los vértices y se comprueban el área y las inercias. AS2, AS3 y J conservan los valores del programa, que pueden diferir de los de @rolandoauqui99/geometry-ts. El ejemplo selecciona esta ruta. No se añade armadura.

Las propiedades nativas quedan en `concrete-results.json`, bajo `sectionProperties`, y los modificadores configurados se aplican por barra. OpenSees sigue usando las propiedades del modelo neutral. El contorno local se transforma a los ejes de Section Designer (X=−local 3, Y=local 2), manteniendo el giro de la columna para recuperar la orientación del CAD. Después de asignar el giro, se reconstruye el contorno en coordenadas globales con la matriz de transformación nativa y se compara con el CAD. Esto detecta reflexiones o giros incorrectos aunque área e inercias coincidan.

Ejemplo de catálogo General (valores ilustrativos en m² y m⁴):

```ts
sections: {
  MANUAL: {
    type: "general", material: "C210", width: 0.9, depth: 0.9,
    properties: { A: 0.42, AS2: 0.30, AS3: 0.20, I22: 0.04, I33: 0.013, J: 0.01 },
  },
},
assignments: [
  { id: "manual", priority: 0, select: { role: "column" }, sectionSource: "catalog", section: "MANUAL", rotationDegrees: 0 },
],
```

J es la constante de torsión de Saint-Venant, no el momento polar Ix+Iy. En el modelo neutral y la ruta General desde CAD, para polígonos no rectangulares se aproxima con la ecuación de Prandtl en mallas refinadas. Se exige cambio relativo menor de 3.5% entre mallas; este criterio no constituye una cota rigurosa del error. La regla permite indicar `torsion` con un J verificado externamente en m⁴. Si no converge, se rechaza la sección. No se incluyen alabeo, excentricidad del centro de corte, arcos ni huecos.

## Uniones excéntricas y secciones compartidas

El centroide de una columna L puede estar fuera de sus alas. `beamConnection: "rigid-offsets"` (predeterminado) conserva los extremos físicos de la viga. La pertenencia o contacto del extremo con el contorno identifica la columna; `beamEndSnapDistance` también permite una asociación cercana explícita. Dos candidatos producen error. El nudo de referencia se coloca en la intersección común de los ejes de las vigas, si existe dentro de la columna; para vigas paralelas colineales se usa la proyección del centroide. La columna conserva su eje centroidal mediante offsets propios. Si los ejes no concurren o su intersección cae fuera de la columna, se mantiene el centroide como referencia y las excentricidades individuales. `beamConnection: "centroid"` conserva la idealización anterior que mueve el eje al centroide, omitiendo la excentricidad.

La unión se idealiza rígida entre el eje de columna y la cara de la viga. Esta es una hipótesis del modelo elástico; no constituye una verificación ni un diseño de la unión. ETABS/SAP2000 usan offsets globales de inserción, cardinal 10 (centroide), con transformación de rigidez activa. Los end offsets longitudinales automáticos permanecen desactivados para no duplicar la zona rígida. OpenSees usa conexiones rígidas exactas con nodos auxiliares y restricciones Lagrange; la recuperación de reacciones transfiere los residuos de las restricciones al apoyo con el término r×F.

Las longitudes, el peso propio y las cargas distribuidas corresponden al tramo físico. Los offsets no incorporan masa ni carga distribuida. La comprobación de equilibrio incluye la posición real de las cargas y sus momentos.

El registro de secciones reutiliza definiciones iguales dentro de una tolerancia geométrica de 1e-8 m, sin depender del nombre del elemento, nivel, orden de vértices o ruido numérico. En Section Designer reconoce giros de 90° y reflejos: cada elemento conserva su propia orientación y reflejo, y los modificadores locales se permutan si se intercambian los ejes. Una geometría o material diferente conserva una definición independiente. Las asignaciones efectivas se exportan en `sectionAssignments` de `concrete-results.json`.

Cuando los ejes concurren, las líneas de referencia de las vigas mantienen la dirección del CAD. Si no concurren, la referencia puede diferir del eje físico; se conservan los offsets explícitos sin deformar la geometría original.

ETABS/SAP2000 reciben el diafragma sobre los nudos físicos, sin exportar el maestro auxiliar del modelo neutral. Así se evita que el mallado automático conecte ese maestro a una viga coincidente y genere restricciones verticales artificiales. Su desplazamiento en los resultados se reconstruye con la cinemática rígida del diafragma.
