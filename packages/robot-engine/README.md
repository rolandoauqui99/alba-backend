# Robot frame adapter

`Robot3DStaticStrategy` exports the common spatial frame model to Robot, calculates
static cases, and returns wall actions and floor displacements in kN–m.

Sections retain their explicit analytical `A`, `As2`, `As3`, `J`, `I22`, and `I33`.
`RobotSectionGraphicWriter` adds a nominal rectangular display using the wall's
length/thickness or beam's depth/width. This is the wide-column idealization,
not the complete transformed cross-section contour or a shell wall model.
Rigid-arm stiffness multipliers do not enlarge the display dimensions.
Graphic dimensions participate in section deduplication alongside mechanical
properties, so different physical shapes are not silently collapsed.

The writer deliberately never calls `CalcNonstdGeometry`: recalculating properties
from the nominal rectangle would replace the transformed stiffnesses. Stored
mechanical properties are checked by the analysis writer. Sections without
physical dimensions remain unextruded rather than receiving invented geometry.

For the saved ETABS/Robot comparison, run from the APP-ALBA root:

```powershell
npm run build --workspace @app-alba/robot-engine
node packages/structural-analysis/examples/comparison/extrude-robot.mjs
```

The comparison script requires the existing comparison artifacts and an open
`comparison.rtd` or `comparison-extruded.rtd` project. It writes a separate
`comparison-extruded.rtd`, verifies wall actions against the previous Robot result,
and leaves Robot visible. It refuses to replace an unrelated project.
