# Configurable transverse-wall length

The desktop menu **Configuración → Longitud transversal** stores an expression only when Apply is confirmed. Closing the dialog discards changes. A confirmed change invalidates modeling and its downstream results; metering is unchanged.

`t` is the transverse-wall thickness; `tl` is the longitudinal study-wall thickness. `L` is the full geometric length of the longitudinal reference wall receiving the flange. `Lnr` is the unbraced length in the transverse wall direction, obtained on each side by the existing geometric delimiter calculation. Geometry always bounds the requested contribution by `Lnr`. Zero omits the flange, without removing the physical wall or transformed column contributions.

Examples: `min(L/2,max(6*t,Lnr/4))`, `max(6*t,Lnr/4)`, `0.5`, `0`. Use a decimal point and commas between function arguments. Operators: `+ - * / ^`; functions: `min max abs sqrt pow log log10 ln exp sin cos tan floor ceil round`. `log` is base 10 and `ln` is natural logarithm. Angles are in radians.

The expression is parsed once into numeric operations, with no JavaScript execution. Unknown names, invalid syntax, negative lengths and nonfinite results are rejected. Variable-dependent errors are checked against the actual geometry during modeling.

The persisted `transverseLengthFormula` contains `{expression, lengthUnit}`. The editor displays the current project length unit and Apply records that unit for the expression. All lengths and numeric constants use that confirmed unit. Existing saved calculations retain their recorded unit until the expression is explicitly applied again. Conversion occurs solely in the structural-analysis adapter; the expression and geometric cores have no unit dependencies.

Projects without this field retain the historical expression (`min(Lnr/2,max(6*t,Lnr/4))`). The thickness argument, physical flange thickness and trace geometry all belong to the transverse wall. The dialog and its Predeterminada button use `min(Lnr/2, max(Lnr/4, 6*t))`; restoring this expression is a draft edit, adopted only on explicit Apply. Existing callbacks with two arguments remain supported; a third optional context supplies `longitudinalLength` and optional `longitudinalThickness` (required only by expressions using `tl`).

## Column-band replacement and placement

Effective masonry flanges are calculated once from physical geometry and retain their configured length limit. Where a column occupies the same axial strip, its original physical footprint is excluded from the masonry contribution. The remaining upper and lower masonry pieces are translated onto the corresponding faces of the transformed column; they are not stretched or consumed by its expansion. Portions outside that axial strip remain untouched.

Both `adjacent` and `centered` use this same composition. Centering is applied afterwards to the complete perpendicular bar. A transverse object spanning both sides is treated as two-sided even if represented by a single polygon. For a 0.24 column transformed by n=6 and two external 1.50 flanges, the total span is 1.50+1.44+1.50=4.44 in both modes. The trace keeps the original flange calculation and the final column polygons; the final contour drives all section properties.
