# Factores de irregularidad

En **Sismo y torsión** ingresa **Factor Ia — irregularidad en altura** y
**Factor Ip — irregularidad en planta**. El formulario muestra el R aplicado.
Los factores son adimensionales, mayores que cero y menores o iguales que uno.
El valor 1 corresponde a no reducir el factor base por ese concepto.

En TypeScript, `05-loads.ts` contiene `irregularityHeightFactor` e
`irregularityPlanFactor`. Si se omiten en una configuración anterior, valen 1.

Para el flujo de sismo moderado, `reductionFactor: 6` representa el factor
base: el cálculo aplica una sola vez `R = 6 * Ia * Ip`. Por ejemplo, Ia=1 e
Ip=0.85 producen R=5.1. El modo severo conserva su factor base 3 y aplica
los mismos multiplicadores. No se añade otra reducción a la mitad.

El R aplicado se utiliza en el cálculo del cortante basal, incluido el mínimo
C/R de la implementación E.030, y por ello en la distribución de fuerzas y los
casos de ETABS, SAP2000 y OpenSees. No modifica el metrado ni las propiedades.
La tabla **Parametros** identifica `R_base`, `Ia`, `Ip` y `R` aplicado.

Se ingresan los factores adoptados por el usuario; no se diagnostica
automáticamente la irregularidad a partir del plano ni se eligen sus valores.
