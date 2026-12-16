# Alféizares integrados: criterio y verificación

## Referencias

- Taveras Montero, M. A. (2008), *Revisión de las recomendaciones para modelar y analizar estructuras de mampostería confinada ante carga lateral*, UNAM, asesor J. J. Pérez-Gavilán. Apartado 4.5, figuras 4.38–4.44; conclusiones y recomendaciones 5.1–5.2, pp. 72–73. [Registro institucional](https://repositorio.unam.mx/contenidos/61001). El estudio compara variantes de columna ancha con modelos de referencia de elementos finitos.
- Espinosa Cazarín, E. F. (2013), *Diseño sismoresistente de edificios altos de mampostería*, UNAM, §5.2.1, pp. 48–49, figura 5.1 atribuida a Pérez-Gavilán (2012). [Registro institucional](https://repositorio.unam.mx/contenidos/277551), [texto publicado por el autor](https://www.researchgate.net/publication/312901577_Diseno_sismoresistente_de_edificios_altos_de_mamposteria).
- NTC de mampostería, §3.2.3.2 y figuras 3.3–3.4: ancho equivalente del sistema de piso y participación de pretiles. [Reproducción normativa en publicación oficial municipal](https://archivogeneral.municipiodurango.gob.mx/wp-content/uploads/2023/11/349.pdf). Esta referencia mexicana fundamenta la idealización; no se presenta como exigencia de la E.070 peruana.
- Rangwani y Brzev (2016), *Seismic Analysis of Confined Masonry Shear Walls Using the Wide Column Model*, figura 4, DOI [10.4028/www.scientific.net/AMM.857.212](https://doi.org/10.4028/www.scientific.net/AMM.857.212). [Texto publicado por los autores](https://www.researchgate.net/publication/310600749_Seismic_Analysis_of_Confined_Masonry_Shear_Walls_Using_the_Wide_Column_Model). Distingue tramos rígidos y flexibles; sus resultados sobre muros sólidos no constituyen una calibración de nuestros alféizares.

## Correspondencia con el código

`src/assembly/SillModelAssembler.ts` concentra el armado común de los tres motores.

- **Inferior, WFW-FR2:** columna vertical centrada en el paño, apoyada en la cimentación; conexiones horizontales rígidas con liberación del momento en el plano en ambas interfaces mocheta–pretil. Son dos articulaciones, una en cada cara del vano. No se articula la base de la columna corta ni sus dos extremos por interpretar literalmente una frase aislada.
- **Superior, WWW-FR4:** viga equivalente del conjunto pretil–viga–losa, situada en el piso inferior a la ventana. Tramos horizontales dentro de las mochetas y tramos verticales de las mochetas dentro de la altura del pretil son rígidos. El vano conserva continuidad de momentos.
- El tramo inferior rígido de cada mocheta superior y su continuación flexible se conectan en un nodo común. El identificador original conserva el tramo que inicia en la base del nivel; las derivas usan la cabeza del piso completo.
- Las zonas verticales se aproximan mediante amplificación de rigidez con el factor existente de la solera. Sus offsets de longitud son cero. La sección física y el metrado no se multiplican por ese factor.
- Con viga descolgada, se incluyen cuatro espesores de losa por lado; con viga embebida se incluyen tres. Se transforma el concreto a albañilería mediante Ec/Em y se une la geometría sin superponer dos veces viga y losa. Las propiedades geométricas se calculan con `@rolandoauqui99/geometry-ts`.

La capa, altura, material heredado, partición tributaria y asignación de pesos por mitades continúan utilizando las entradas existentes. La topología analítica equivalente no añade peso ni área tributaria ficticios.

Las conexiones rígidas inferiores conservan sus propiedades geométricas sin amplificar. En ETABS y SAP2000, los seis modificadores de rigidez de la sección reciben el factor configurado; masa y peso quedan en 1. OpenSees no tiene esos modificadores: su adaptador los incorpora únicamente al emitir el elemento, sin alterar la sección del modelo común. No se amplifican simultáneamente las propiedades y los modificadores. Una prueba numérica compara ambas representaciones para comprobar la equivalencia de rigidez.

Las definiciones CSI se reutilizan por material, dimensiones, seis propiedades analíticas y factor de rigidez: `ALBA_SILL_RIGID_n` para conexiones y `ALBA_SILL_LOWER_n` para columnas cortas. La longitud del elemento y sus articulaciones son asignaciones del objeto y no requieren secciones distintas. Se ignora únicamente ruido numérico de CAD a partir de la decimotercera cifra significativa. Las continuaciones flexibles reutilizan la sección del muro original, conservando sus opciones de propiedades adicionales.

## Representación en CSI

La sección General recibe por separado dimensiones de dibujo y propiedades analíticas. El ancho dibujado es el espesor físico del alféizar; no el ancho de losa transformado. El punto de inserción inferior se desplaza hasta la cara inferior de la viga con transformación de rigidez desactivada. Se mantiene el eje analítico del piso.

Referencias CSI: [SetGeneral](https://docs.csiamerica.com/help-files/etabs-api-2016/html/b286ffc2-653e-a833-e7f1-c06d4fec98af.htm), [SetInsertionPoint](https://docs.csiamerica.com/help-files/etabs-api-2016/html/142cd2bf-6eac-ff8c-f3f4-c5e4a4e1229b.htm). El sólido rectangular equivalente no reproduce todos los contornos de la sección compuesta.

## Verificaciones y límites

`tests/sills.test.mjs` comprueba posición de las dos articulaciones, niveles de las vigas superiores, longitudes de zonas rígidas, continuidad del resto de las mochetas, propiedades sin doble conteo y asignaciones CSI en ambos modos de solera. OpenSees verifica equilibrio/convergencia, invariancia al girar la planta 90° y sensibilidad al aumentar el factor rígido de 10 000 a 100 000; la tolerancia de 1% en desplazamientos corresponde a este ensayo numérico, no a un límite normativo.

Las pruebas verifican la implementación y su correspondencia topológica con las variantes publicadas. No reproducen íntegramente los ensayos físicos ni los porcentajes de error de Taveras. No equivalen a una validación experimental de la edificación del usuario. El alcance es análisis elástico de alféizares integrados, con apoyo inferior en cimentación; no cubre alféizares aislados, primer piso suspendido, fisuración, resistencia ni estabilidad fuera del plano.
