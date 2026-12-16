# Núcleo de geometría y metrado

`@app-alba/analysis-core` contiene las operaciones geométricas, secciones
transformadas, partición tributaria, pesos y centros de masa. No importa
AutoCAD, WebSocket, ETABS, SAP2000, OpenSees ni formatos de informe.

`FloorMassCalculator` y la partición trabajan directamente con datos en memoria.
Los servicios que necesitan leer geometría reciben los contratos
`GeometryQuery` y `GeometrySelector`, sin depender de un cliente concreto.
`CadGeometry` satisface ese contrato desde `autocad-client`.

Las rutas públicas anteriores de `autocad-client` se mantienen como fachadas:
reexportan las mismas clases y funciones, sin copiar los cálculos.

Compilación: `npm run build --workspace @app-alba/analysis-core`.
Pruebas: `npm test --workspace @app-alba/analysis-core`.
