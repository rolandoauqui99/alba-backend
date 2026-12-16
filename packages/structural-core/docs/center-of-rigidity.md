# Center of rigidity

The desktop computes CR during Model generation (step 5). Seismic analysis (step 6) consumes that prepared result and associates it with the current mass center, without solving the auxiliary cases again.

Choose the method in Analysis options > Analysis > Center of rigidity:

- Independent walls: legacy default. Uses each wall's actual height, selected in-plane inertia and shear area; cantilever or fixed-fixed approximation. Excludes interstory, lintel and sill coupling.
- Unit loads: always uses the isolated OpenSees runner, irrespective of the main analysis engine. Uses the complete prepared model, its actual section properties, rigid arms, lintels, sills, boundary conditions and rigid diaphragms.

For each floor, apply three independent cases at its reference O: Fx=1, Fy=1, Mz=1. Other diaphragms remain free. From the target floor responses, form the 3x3 flexibility C and its inverse K. With Rzx, Rzy, Rzz denoting target floor rotations:

    xCR = xO - Rzy / Rzz
    yCR = yO + Rzx / Rzz

K is the condensed stiffness at O with the other floors free. Its translational diagonal terms are not independent-story wall sums. Reports retain the reference, unit rotation responses and all nine K entries, with dimensional conversion confined to the reporting adapter.

UnitLoadRigidityService depends only on the RigiditySolver interface and numerical model contracts. It performs no CAD access, unit conversion or file writing. The desktop composition root injects OpenSeesAnalysisRunner. Original model loads are preserved. Incomplete, nonconverged, unbalanced, nonreciprocal or singular auxiliary responses fail preparation; no partial model is published.

Changing the method or wall section settings invalidates step 5 and its downstream results after accepting the settings dialog. Metering remains reusable. Existing projects retain the independent-wall approximation until the engineer changes the method.
