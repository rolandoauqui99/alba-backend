# @app-alba/csi-engine

Adaptadores ETABS y SAP2000 del modelo de `@app-alba/structural-core`.
`Etabs3DStaticStrategy` y `Sap2000StaticStrategy` son estrategias hermanas;
`Csi3DStaticStrategy` comparte el procedimiento y `CsiPlatformAdapter` delega
las operaciones particulares. Las conexiones corresponden al cliente `csi-ts`.

```js
import { Etabs3DStaticStrategy, Sap2000StaticStrategy } from '@app-alba/csi-engine';
```

Requiere Windows, el software CSI instalado y el puente local configurado para
ejecutar modelos. Importar el módulo no inicia programas ni abre conexiones.
No depende de OpenSees ni de los exportadores Word/Excel.
