# @app-alba/report-word

Procedimiento de secciones transformadas en Word. El exportador coordina datos,
figuras y composición mediante clases con responsabilidades separadas:
`WallTransformationReportData`, `WallTransformationFigureRenderer` y
`WallTransformationWordComposer`.

```js
import { WallTransformationWordExporter } from '@app-alba/report-word';
```

Recibe geometría y trazabilidad ya calculadas; no abre AutoCAD ni motores.
Usa `docx` y `sharp`. El coordinador del proyecto lo carga solo al habilitar Word.

El formato predeterminado contiene solo valores, tablas y la ecuacion editable
de transformacion: Em, Ec, n, dimensiones del muro, aportes transversales,
longitud no arriostrada y longitud de aporte, y propiedades A, AS2, AS3, I22, I33. Se omiten
explicaciones generales, integrales teoricas, secciones vacias y graficos.
El proyecto suministra `frameSections` por handle mediante la misma politica usada
por el modelo: areas de corte seleccionadas e inercias con sus factores reales.
Sin `frameSections`, el uso independiente muestra las propiedades geometricas
completas en ejes CSI, sin reducciones de rigidez del modelo. No se incluye el
cuadro de columnas transformadas; se conserva n = Ec/Em. Los valores
pequenos no nulos usan notacion cientifica para no aparecer como cero.

```ts
await new WallTransformationWordExporter().export(input, {
  enabled: true,
  filePath: 'C:/Reportes/secciones.docx',
  includeFigures: false, // Predeterminado: sin imagenes.
});
```

`includeFigures: true` agrega una sola vista grande del contorno final por muro,
con centroide C y ejes globales X/Y. Se inserta como SVG vectorial a todo el
ancho util, con respaldo PNG de 3600px para lectores sin soporte SVG. Se elimina
el antiguo montaje de cuatro figuras pequenas. La opcion esta disponible en
la interfaz dentro de Informes Word / Secciones transformadas.

## Configuración real de ETABS y SAP2000

`CsiConfigurationWordExporter` recibe un `CsiConfigurationSnapshot` obtenido con
`CsiConfigurationReader` de `@app-alba/csi-engine`. No usa las entradas del proyecto
como prueba de lo que quedó asignado. El lector consulta el catálogo de la versión
conectada y todas sus tablas de configuración no vacías; excluye resultados.
Los errores de lectura quedan en el catálogo y en el informe. No desbloquea,
reanaliza, cambia unidades ni guarda el archivo CSI.

El Word conserva las unidades reales por campo. Las tablas anchas se dividen en
grupos de seis campos con el mismo número de registro. `maxRowsPerTable: 0`
incluye todos los registros; un límite positivo se indica expresamente en Word.
El JSON complementario siempre conserva todos los registros leídos.

Las imágenes se toman de ventanas reales mediante el proveedor de captura elegido
por el consumidor. `CsiEvidenceRecorder` de `@app-alba/reporting` vincula sus rutas,
fechas y SHA-256 a la huella de la configuración consultada. El exportador rechaza
capturas modificadas o de otra configuración/producto/modelo. No fabrica ventanas
ni reproduce una imagen antigua para aparentar que es actual.

La librería **no abre automáticamente todos los diálogos** de cada versión CSI:
esa navegación depende del proveedor de captura. Sin evidencias, el Word indica
que no contiene capturas; con `requireScreenshots: true`, exige evidencias válidas.

En APP-ALBA se configura en **Informes Word → Configuración del motor CSI**.
Al activarlo, el reporte se genera al terminar el modelado o análisis del motor
seleccionado. También puede consultarse un modelo ya abierto sin repetirlo:

```powershell
npm run project:report:csi --workspace @app-alba/structural-analysis -- --engine=etabs
```

Para SAP2000 usa `--engine=sap2000`. Esta orden adjunta exclusivamente una instancia
existente. No crea un modelo en blanco ni ejecuta AutoCAD o el análisis.
