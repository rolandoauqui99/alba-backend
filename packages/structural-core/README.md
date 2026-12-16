# @app-alba/structural-core

Modelo estructural neutral, secciones de columna ancha, ensamblado, cargas,
rigidez, verificación axial, unidades, comparación y contratos de resultados.
No importa AutoCAD, ETABS, SAP2000, OpenSees ni exportadores.

```js
import { SpatialWideColumnModelAssembler, CenterOfRigidityService } from '@app-alba/structural-core';
```

Usa `SpatialStructuralAnalysisStrategy` para implementar otro motor sin cambiar
el modelo. Geometría y metrado se comparten con `@app-alba/analysis-core`.
Desde la raíz del repositorio: `npm run modules:pack -- --scope @app-alba/structural-core`.
El instalador local incluye las dependencias internas del módulo seleccionado.
