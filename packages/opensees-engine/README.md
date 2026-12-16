# @app-alba/opensees-engine

Adaptador OpenSees y procesamiento modal/espectral para el modelo estructural
neutral. Depende de `opensees-ts`; el kit local incluye el runtime nativo de la
plataforma donde se empaqueta. No depende de CSI, AutoCAD, Word ni Excel.

```js
import { OpenSees3DStaticStrategy } from '@app-alba/opensees-engine';
```

El ejemplo nativo E.030 está en `examples/e030-modal-spectrum.mjs` en el código
fuente. Requiere Node.js 22+ y un runtime nativo compatible.
