# Resultados de ETABS y SAP2000

El Excel contiene **ETABS Muros X Ve Me** y **ETABS Muros Y Ve Me**. Cada muro
ocupa una fila y cada nivel agrupa dos columnas: Ve y Me, con las unidades de
informe. Los encabezados de nivel están combinados como en la tabla académica.
SAP2000 utiliza el mismo formato en **SAP2000 Muros X Ve Me** y
**SAP2000 Muros Y Ve Me**, con archivos en su propia carpeta de resultados.

Se toman máximos absolutos independientes entre todos los casos convergidos,
incluidos los accidentales y las combinaciones direccionales que se hayan
analizado. Las acciones corresponden a la base del muro de cada entrepiso:
X utiliza V2/M3; Y utiliza V3/M2. Ve y Me pueden proceder de casos distintos;
no se presentan como un par simultáneo ni como Vu/Mu de diseño. Los niveles sin
ese muro quedan vacíos. El formato no modifica las cargas ni el análisis.

En CSV se generan `11-muros-x-dominantes.csv` y `12-muros-y-dominantes.csv`,
con una sola fila de encabezados que identifica nivel, magnitud y unidad.

Se conservan los desplazamientos de pisos (01), derivas máximas (04), reacciones
globales y equilibrio (06), y resultantes por entrepiso (07). Se dejan de publicar
las tablas ETABS de nodos, derivas individuales, reacciones individuales,
extremos y diagramas de fuerzas. Los datos internos se conservan para calcular
los controles. Los archivos antiguos de ese exportador se limpian al ejecutar.

Las tablas generales de acciones/detalle/envolvente quedan para OpenSees.
ETABS y SAP2000 utilizan las dos tablas dominantes y los controles 01/04/06/07;
los archivos detallados anteriores de ambos motores se limpian al ejecutar.
Metrado, secciones y demás reportes de preparación no cambian.
