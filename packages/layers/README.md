# @app-alba/layers

Contrato de capa compartido por consultas, selectores, entidades, lotes, bloques,
áreas tributarias, secciones y filtros de ploteo de APP-ALBA.

```ts
import {Layer,type LayerDefinition} from '@app-alba/layers';

const muros = new Layer('MUROS_X', 'red');
const replica: LayerDefinition = {name:'PLANTA_TRIBUTARIA',color:{r:180,g:180,b:180}};
```

`LayerDefinition<TColor>` es la interfaz genérica `{readonly name, readonly color?}`.
`Layer` es un objeto de valor con nombre validado y serialización JSON.
El color usa el contrato compartido RGB/paleta o los códigos numéricos heredados;
cada adaptador interpreta esos códigos para su destino.

La API pública usa `LayerReference`, que acepta esta interfaz y conserva nombres
de texto antiguos por compatibilidad. Las configuraciones nuevas y la interfaz
gráfica usan objetos; los archivos antiguos se convierten al leerlos.
`Layer.name` y `Layer.color` centralizan la resolución. El protocolo externo
continúa recibiendo nombres de capas, normalizados por los adaptadores.

```ts
await drawing.createLayer(muros);
await drawing.polyline(puntos,true,{layer:muros});
const originales = await new ByLayer(muros).resolve(query);
```

Crear una capa configura su color; dibujar con el objeto referencia esa capa.
Los comandos simples no cambian su color por entidad ni crean capas implícitamente.
Los dibujantes de áreas, secciones y réplicas gestionan sus propias capas de salida.
