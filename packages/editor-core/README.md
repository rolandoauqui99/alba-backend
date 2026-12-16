# Geometry editor core

Renderer-independent TypeScript/ESM module. No structural solver, CAD, React, physical-unit conversion or application state.

- Entity/property providers, common-property inspection and bulk edits (extracted from APP-ALBA).
- Transform2D from geometry-ts; immutable transforms, vertex editing and topology validation.
- Measurements, box/crossing selection, endpoint/midpoint/centroid/intersection/axis/grid snapping.
- Reversible transactions and bounded Undo/Redo history.

Geometry uses numbers in the caller's consistent coordinate system. Rotation angles in the core are radians. Polygon holes are explicit rings. Closed contours are validated by geometry-ts.

Build: npm run build --workspace @app-alba/editor-core
Test: npm test --workspace @app-alba/editor-core

APP-ALBA adapter: apps/desktop/src/renderer/src/project/editor/GeometryAdapter.ts. The application persists confirmed contours in its existing planEdits. Its existing revision graph invalidates downstream results only on commit. Rendering never executes a solver.

APP-ALBA retains its established mixed-edit snapshot history (geometry and slab properties); the standalone CommandHistory is available for other hosts. There is no duplicate history inside the canvas.
