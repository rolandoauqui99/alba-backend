# Base normativa y referencias de comprobación

Ediciones fijadas explícitamente: E.070 Albañilería (2006), E.060 Concreto Armado (DS 010-2009-VIVIENDA). No se usa una propuesta de actualización como norma aprobada.

Documentos oficiales MVCS consultados:

- [E.070 Albañilería](https://cdn.www.gob.pe/uploads/document/file/2366661/56%20E.070%20ALBA%C3%91ILERIA.pdf)
- [E.060 Concreto armado, 2009](https://cdn.www.gob.pe/uploads/document/file/2366660/55%20E.060%20CONCRETO%20ARMADO%20DS%20N%C2%B0%20010-2009.pdf?v=1677250657)

También se contrastaron las copias del portal MVCS disponibles en `civil-ia/data/references`. Se verificó visualmente la página 26 de E.070 para las fórmulas de estribos y los mínimos. Las referencias se adjuntan a cada comprobación.

## Formulaciones

E.070: 27(c), amplificación Vm1/Ve1 limitada entre 2 y 3 únicamente para acciones moderadas; Tabla 11 para Vc, T y C. Pc exige aportes directos, medios paños adyacentes y aporte transversal declarados. 27.3.a: resistencia de núcleo, corte-fricción y tracción, acero mínimo y espaciamientos s1/s2/s3/s4. 27.3.b/27.4.d: tracción de solera V·Lm/(2L). 11.10: recubrimientos de confinamiento.

E.060: 9.3, factores de reducción; 10.2, bloque equivalente rectangular; 10.3.4, límite 0.75 As balanceado; 10.5.1/10.5.2, resistencia mínima al agrietamiento y área mínima; 11.3.1.1, Vc=0.17√fc·bw·d; 11.5.5–11.5.7, espaciamiento y contribución del acero; 12.2, desarrollo recto; 7.6/7.7/7.10, separaciones, recubrimientos y soporte lateral; Tabla 9.1, peraltes para elementos no sensibles a flecha.

## Referencias independientes incorporadas en las pruebas

1. Tabla 11: L=4000 mm, h=2600 mm, Lm=2500 mm, Nc=3, Vm=120 kN, Mu=600 kN·m y Pc=65 kN. Columna extrema: F=111 kN, Vc=28.125 kN, T=46 kN, C=176 kN. Columna interior: T=13 kN y C=26 kN.
2. Compresión: fc=21 MPa, fy=420 MPa, An=15000 mm² y cuatro barras de 8 mm, sin muro transversal: capacidad=207.04239231936742 kN.
3. Flexión: b=250 mm, d=450 mm, fc=21 MPa, fy=420 MPa, As=1000 mm²: φMn=152.31176470588235 kN·m.
4. Cortante del concreto para esa sección: Vc=87.64176016603045 kN.
5. Desarrollo recto: barra 16 mm, cb=40 mm, concreto normal, sin epóxico ni factor superior: ld=426.5961374213436 mm.

Los números esperados se fijan de cálculos aritméticos independientes y no se generan llamando al algoritmo sometido a prueba. La suite añade verificaciones de fallos geométricos, datos incompletos, concurrencia, signos, conversiones, cancelación y búsqueda reproducible.
