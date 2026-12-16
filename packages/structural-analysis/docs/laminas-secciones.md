# Láminas de secciones en AutoCAD

En **Dibujos en AutoCAD → Secciones fusionadas**, activa el dibujo y selecciona
**Presentación de secciones → Láminas por dirección**. Se dibuja una composición
para X y otra para Y en el espacio modelo de AutoCAD, ordenadas naturalmente por
tag: M1X, M2X, M10X, etc. No se cambia la geometría del modelo estructural.

En **Láminas de secciones** puedes configurar:

- Orígenes X/Y: esquina superior izquierda de cada lámina, en metros del dibujo.
- Columnas, ancho y alto de celda y altura del texto, también en metros del dibujo.
- Decimales, ejes centroidales y visualización del área de corte adicional.

Todas las secciones mantienen su orientación y usan un mismo factor gráfico
dentro de cada lámina. X e Y se ajustan de forma independiente: la sección mayor
de cada dirección determina el factor, que permite ampliar o reducir para
aprovechar el espacio disponible en las celdas. Los valores
numéricos siguen las unidades de informe, independientemente de ese factor.
Se detectan las láminas superpuestas antes de enviar sus comandos de dibujo.

Cada celda contiene el tag, la sección, A, AS2 para muros X o AS3 para muros Y,
I33, I22 y las coordenadas xcm/ycm medidas desde xmin/ymin de esa sección.
Las áreas e inercias se obtienen de la misma política de asignación utilizada
por SAP2000 y ETABS, incluyendo la selección de área bruta/efectiva y las inercias
residuales fuera del plano. Los valores pequeños se muestran en notación
científica para evitar presentarlos como cero por redondeo.

Los ejes de referencia se cruzan en el centroide calculado: 2 paralelo a X y 3
paralelo a Y, correspondientes al frame vertical con ángulo local 0°. Se usan
capas separadas para secciones, rótulos, ejes y marcos de las celdas.

Los ejes se rotulan únicamente **22** y **33**. En el dibujo se omiten los textos
auxiliares de CSI, factor gráfico y etiquetas de corte dentro/fuera del plano.

Para conservar el dibujo anterior elige **Planta con desplazamiento** y utiliza
los offsets X/Y existentes. Las configuraciones guardadas antes de esta opción
se leen con ese modo; la interfaz permite cambiarlo sin alterar los demás datos.
La entrada TypeScript está en `examples/project/06-drawings.ts`.

Para generar solo secciones, en Ejecución selecciona **Preparación → Secciones**
y activa **Dibujar secciones**. Guarda y ejecuta:

```powershell
npm run project:run --workspace @app-alba/structural-analysis
```

La disposición y anotaciones pertenecen a `SectionSheetLayoutPlanner`; el envío
a AutoCAD, a `SectionSheetDrawer`; la selección de presentación y adaptación de
propiedades del proyecto, a `ProjectSectionDrawingService`. Las pruebas usan un
adaptador de dibujo y comprueban las coordenadas y propiedades sin abrir motores.
