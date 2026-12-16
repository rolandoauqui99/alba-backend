# Motor único de densidad y verificación axial

`verification/MasonryVerificationEngine.ts` contiene el cálculo de acumulación y coordinación. Solo depende de contratos propios, con números en cualquier sistema consistente de fuerza y longitud. Recibe niveles físicos ordenados, muros identificados y cargas de servicio; no conoce AutoCAD, Electron, archivos ni motores estructurales.

Los puertos `AxialRule` y `DensityRule` separan ambas comprobaciones. `verifyDensity` permite comprobar densidad sin cargas ni análisis axial. `verify` acumula PD y el 100% de PL por muro desde arriba hacia abajo y devuelve verificaciones de todos los niveles; la proyección del primer nivel se mantiene por compatibilidad.

`RneMasonryVerificationRules` es el único adaptador normativo. Reutiliza `peru-rne` para 19.1.b y 19.2.b. Las fórmulas no se repiten en los servicios. `fm=0` queda pendiente, nunca aprobado.

`AxialLoadService` conserva su API pública y actúa como fachada de metrado de servicio y azotea. Entrega al motor sus números consistentes de kN, m y kN/m². `MasonryVerificationUnitsAdapter` utiliza `engineering-units` exclusivamente en la frontera para producir reportes históricos en MPa. El motor y las fórmulas numéricas no importan bibliotecas de unidades. Reutiliza el mismo motor que `building-analysis`.

`AutoCadBuildingVerificationService` es un adaptador de fuente, sin dependencia del SDK de AutoCAD. Recibe `GeometryQuery`, normaliza coordenadas, prepara una única partición tributaria y delega metrado/verificación. Ya no contiene acumulación axial, fórmulas normativas, unión por tags ni reparto entre muros arbitrariamente cercanos. Los dinteles se asignan por sus contactos mediante `wallOwnedFloorGeometry`; la partición es tributaria geométrica y no se presenta como una reacción exacta de un análisis de vigas.

## Datos que deben declararse

- `drawingLengthUnit` para el adaptador; m por compatibilidad si se omite.
- `floorAreaM2` / `density.floorArea` del motor (la fachada conserva `density.floorAreaM2`): Ap de planta, independiente del área de losas. Si un adaptador infiere Ap de losas, usa `areaConfirmed:false` y el resultado queda pendiente.
- Geometría física: L incluye confinamientos seleccionados y t es el espesor del muro, no su sección transformada.
- `masonryStrengthMpa` permite adoptar ensayos; si se omite se conserva Tabla 9.
- Partidas y sobrecarga de azotea se configuran independientemente. La política de selección de partidas se comparte en `resolveBuildingAreaLoads`.
- Tags duplicados y propietarios de cargas desconocidos fallan explícitamente. Una discontinuidad vertical exige un modelo de transferencia declarado; no se inventa una ruta de cargas.

La fachada de planta típica de escritorio conserva esa hipótesis explícita. El motor puro admite geometría distinta por nivel; cualquier adaptación desde CAD por niveles debe suministrarla y conservar IDs físicos.

## Uso independiente

```ts
import {createMasonryVerificationEngine} from '@app-alba/structural-core';
const engine=createMasonryVerificationEngine();
const walls=[{id:'w1',tag:'M1X',direction:'x' as const,length:4,thickness:.15}];
const density=engine.verifyDensity(walls,{
 floorArea:100,areaConfirmed:true,stories:2,
 zoneFactor:.45,useFactor:1,soilFactor:1,
});
const result=engine.verify({
 levels:[{id:'N1',clearHeight:2.6,walls}],
 loads:[{levelId:'N1',wallId:'w1',deadLoad:120,liveLoad:30,tributaryArea:20}],
 fm:5000,
});
console.log(density,result.axialByLevel);
```

Para el flujo de proyecto, `metering.axial.density` permite declarar directamente Ap y factores, sin obligar al metrado de servicio a leer una configuración sísmica. Se conservan CSV existentes y se agregan `axial-por-nivel` y `densidad-muros`.

## Independencia de unidades

El núcleo no reconoce kN, tonf, m, mm ni MPa. Los campos se llaman `length`, `thickness`, `clearHeight`, `deadLoad`, `liveLoad`, `tributaryArea`, `floorArea` y `fm`. El esfuerzo devuelto se llama `stress`, y el límite `allowable`.

Si las longitudes están en m y las fuerzas en tonf, introduce `fm` en tonf/m². Si usas N y mm, introduce `fm` en N/mm². Las áreas deben usar el cuadrado de la misma unidad de longitud. No mezcles resistencia en MPa con fuerzas en kN y dimensiones en m sin convertirla antes.

`E070MinimumRequirementsMath` contiene la formulación normativa puramente numérica, reutilizada tanto por la API histórica con unidades como por el adaptador numérico. No se duplican las fórmulas.

`MasonryVerificationUnitsAdapter` y el adaptador CAD son consumidores exteriores responsables de conversiones/presentación. No agregan comportamiento dimensional al motor.

Ejemplo editable: `packages/building-analysis/examples/masonry-verification.ts`. Desde APP-ALBA: `node packages/building-analysis/examples/masonry-verification.ts`.
