# Metrado de servicio y verificación axial

Entrada: `examples/project/05-loads.ts`, `metering.axial`; la interfaz presenta f′m en tf/m². La configuración guardada `project.config.json` conserva prioridad sobre los valores TypeScript, igual que el resto del proyecto.

- `enabled`: genera el metrado y la comprobación independiente del cálculo sísmico.
- `fm`: resistencia característica de la albañilería. No se deduce de E ni de f′c del concreto. El valor inicial 0 deja el estado **DEFINIR fm**, sin capacidad ni relación demanda/capacidad inventadas. En TypeScript se ingresa mediante `units.convert(valorEnTfPorM2, 'tf/m2', 'kPa')`.
- `roofAreaWeights`: partidas propias de azotea; inicialmente vacías. No se heredan las partidas interiores de entrepisos.
- `metering.roof.liveLoadPerArea`: sobrecarga propia del techo, al 100% para servicio; su participación sísmica sigue siendo independiente.
- `metering.roof.parapets`: lista opcional de nombre, tag del muro receptor, longitud asignada, altura y espesor. El peso específico hereda albañilería si se omite. `plasterThickness` permite añadir revestimiento en ambas caras. Las longitudes asignadas deben ser netas y no repetirse entre muros. Un parapeto compartido se introduce por tramos asignados a cada muro.

El peso de cada parapeto es L·t·h·γ y se incluye una sola vez como carga permanente de azotea en ambos metrados. Su centroide se supone centrado en el muro receptor, o se especifica con `centroid` en coordenadas originales de AutoCAD si el tramo es excéntrico. Esto añade peso, no un frame estructural ni una comprobación fuera del plano.

## Cálculo

Se reutilizan la geometría física, las áreas tributarias y la estrategia axial existente. La altura de albañilería es la altura propia de cada nivel, sin losa; soleras, dinteles, alféizares, losas y sus partidas se contabilizan separadamente. Los dinteles y alféizares conservan sus mitades asignadas a los muros vecinos.

Se cuenta cada piso completo una sola vez, con el 100% de carga muerta y el 100% de carga viva. Los muros y su tarrajeo del último piso permanecen en ese piso. Su losa superior, vigas, sobrecarga y partidas propias aparecen en una fila de **Azotea**, sin repetir muros, alféizares ni acabados interiores. Las losas consideradas son las de los niveles definidos, incluida la cubierta: no se inventa una losa adicional sobre el terreno.

Las cargas se acumulan por el mismo muro de la planta típica, continuo en elevación, hasta su base del primer nivel. No se utiliza la carga axial del análisis sísmico de ETABS como carga gravitacional de servicio ni se modifica el modelo sísmico para realizar esta comprobación.

Por indicación del usuario, las columnas de `COLS` permanecen excluidas en ambos metrados. El total es el de las partidas consideradas con esa exclusión, no el peso de esas columnas.

## E.070

[Artículo 19.1.b y definición de espesor efectivo 3.13](https://cdn-web.construccion.org/normas/rne2012/rne2006/files/titulo3/02_E/RNE2006_E_070.pdf#page=8):

σ = Pm / (L·t)

σadm = min(0.20 f′m [1 − (h/(35t))²], 0.15 f′m)

Pm es la carga de gravedad máxima de servicio, con sobrecarga completa. Se usa la longitud física del muro y su espesor efectivo sin revestimiento; no el área transformada ni As. Para L se incluyen los confinamientos extremos detectados en COLS, ampliando la longitud cuando sobresalen del paño original, sin sumar dos veces la porción ya incluida. Esto no agrega su peso al metrado, que permanece excluido por indicación del usuario. La longitud del metrado conserva la del paño dibujado; la longitud de la comprobación incorpora esos extremos.

Se informan Pm, esfuerzo, límite, demanda/capacidad y CUMPLE/NO CUMPLE. Una capacidad no positiva por esbeltez produce NO CUMPLE. Si f′m falta, se informa DEFINIR fm. Esta comprobación de esfuerzo axial máximo no sustituye el diseño por flexocompresión ni las otras verificaciones de la E.070.

## Informes

- `metrado-servicio`: una fila por muro y nivel, incluida azotea; columnas de pesos por partida y CM/CV sin reducción.
- `axial-primer-nivel`: una fila por muro del primer nivel con las cargas acumuladas y la comprobación.
- Los datos constantes se agrupan en `parametros-analisis`.

Ambas tablas se incorporan al Excel configurado o a los CSV de `intermediateDirectory`, según el formato elegido. No se generan resultados JSON ni rutas nuevas implícitas.
