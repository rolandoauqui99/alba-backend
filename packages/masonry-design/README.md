# Masonry Design

Biblioteca independiente de requisitos, dimensionamiento discreto, armado físico y verificación de columnas de confinamiento, soleras y dinteles. El núcleo no depende de React, Electron, CAD, CSI ni almacenamiento. Las reglas se inyectan mediante contratos.

## Organización

- `contracts`: demandas concurrentes, materiales, secciones, catálogo, armado, informes y puertos.
- `demands/DemandPreparer`: transforma acciones de muro mediante el puerto `WallDemandRules`.
- `design/DesignEngine`: requisitos normativos para una sección física; no selecciona barras.
- `sections/SectionProposer`: sección fija, lista o intervalos explícitos.
- `reinforcement`: catálogo disponible, geometría reutilizable y propuesta de jaulas reales.
- `verification`: geometría, resistencia, detallado y restricciones del proyecto, evaluados independientemente del generador.
- `optimization/SolutionRanker`: orden lexicográfico configurable, sin ponderar el incumplimiento normativo.
- `workflows/DesignCoordinator`: requisitos, verificación manual y búsqueda automática limitada/cancelable.

Los adaptadores están en `APP-ALBA/packages/masonry-design-integration`; las primitivas normativas reutilizadas/extensibles están en `peru-rne`. No hay fórmulas normativas en el núcleo.

## Convenciones

El núcleo recibe exclusivamente números dimensionalmente consistentes: fuerzas F, longitudes L, momentos F·L, áreas L² y tensiones F/L². No conoce ni convierte unidades. Las constantes normativas dimensionales se inyectan numéricamente mediante los puertos; sus adaptadores preparan dichas constantes. No se redondean cálculos. El contrato serializado actual es `masonry-design/2`.

La sección está centrada en su origen: x horizontal, y vertical positiva hacia arriba. M positivo produce tracción inferior. N es positivo en compresión. Las demandas de confinamiento T/C se mantienen explícitas; no se toman del axial de la barra equivalente del muro.

`diameter` y `area` son nominales. `effectiveDiameter`, cuando existe, determina el espacio físico ocupado. Las posiciones son centros de barras. `cover` es el recubrimiento hasta la superficie externa del estribo. El núcleo `An` de E.070 excluye los recubrimientos.

## Ejecución en Node, sin interfaz

Desde la raíz del repositorio:

```powershell
npm run build:masonry
npm run test:masonry
```

```ts
import {
  createMasonryDesignInUnits,
  defaultDesignConfiguration,
} from '@app-alba/masonry-design-integration';

const context = { force: 'N', length: 'mm' } as const; // Solo en el adaptador.
const configuration = defaultDesignConfiguration(context);
const design = createMasonryDesignInUnits(context);
const section = { id: '150x200', width: 150, depth: 200 };

const requirements = design.calculateRequirements(configuration, section);
const controller = new AbortController();
const result = await design.design(configuration, {
  signal: controller.signal,
  onProgress: ({ explored, valid }) => console.log(explored, valid),
});

const candidate = result.alternatives[0];
if (candidate) {
  const verification = design.verify(configuration, candidate.section, candidate.reinforcement);
  console.log(verification.status, verification.governing);
}
```

`APP-ALBA/packages/masonry-design-integration/examples/design.ts` contiene el ejemplo ejecutable con los adaptadores locales. Desde APP-ALBA: `node packages/masonry-design-integration/examples/design.ts`. La copia en `examples/design.ts` sirve como referencia para un proyecto consumidor que tenga instalado el adaptador. Para otros reglamentos se implementan los puertos normativos sin modificar el coordinador.

## Resultado y límites

`VERIFIED` significa que todas las comprobaciones obligatorias implementadas y aplicables cumplieron. `REJECTED` identifica incumplimientos; `INCOMPLETE` incluye comprobaciones obligatorias `NOT_EVALUATED` o `UNSUPPORTED`. Nunca se convierten en aprobaciones.

La búsqueda recorre un conjunto finito: perímetros de una capa para confinamiento y una fila superior/inferior para dinteles; combinaciones de diámetros de ambas caras en dinteles. Selecciona el mayor espaciamiento admitido de la lista del proyecto por zona. No explora todas las posibles capas, combinaciones arbitrarias de diámetros ni disposiciones con grapas. `exhaustive` se refiere únicamente a este espacio configurado, no a un óptimo global de ingeniería.

`maxCandidates` cuenta también propuestas descartadas tempranamente. `maxSections`, `maxAlternatives`, cancelación y progreso están explícitos. Los resultados parciales indican `LIMIT_REACHED` o `CANCELLED`. Se conservan solo alternativas verificadas y se informan motivos de rechazo.

El diseño manual se verifica sin modificar su geometría. El catálogo y las restricciones del proyecto también se comprueban. La tolerancia del 2% entre área nominal y diámetro admite redondeos de catálogo, no reemplaza una certificación del acero.

## Alcance normativo actual

- E.070:2006: procedimiento de muros confinados, Tabla 11, 27.3/27.4, sección por compresión/corte-fricción, acero por fricción y tracción, mínimos y estribos. Requiere declaración del arriostramiento por muro. Hasta cinco pisos y 15 m en este procedimiento.
- E.060:2009: dinteles rectangulares esbeltos secundarios, concreto de peso normal, flexión y cortante sin axial/torsión. Verificación a partir de centros reales de barras; no se acredita acero de compresión. Incluye mínimo de resistencia al agrietamiento, acero mínimo/máximo, estribos y desarrollo recto.
- El peralte efectivo supuesto solo sirve al modo de requisitos. Si falta, los requisitos correspondientes quedan sin evaluar; el verificador usa el armado real.
- Desarrollo recto con Ktr=0; sin crédito de ganchos longitudinales ni reducción por exceso de acero. Se exige longitud disponible en ambos extremos. Los empalmes están fuera del alcance.
- No cubre columnas de pórticos libres, interacción biaxial, dinteles de acoplamiento sísmico, vigas profundas, torsión, concreto liviano ni cálculo explícito de flechas para tabiques sensibles. Estos casos bloquean una aprobación automática.
- No se han implementado cimentaciones, exportadores Revit ni planos de fabricación. Las estaciones, coordenadas, diámetros y parámetros de ganchos se conservan para futuros consumidores.

Una verificación computacional no sustituye la revisión del ingeniero sobre las hipótesis, combinaciones completas y detalles de conexión.

## Migración v2

Los sufijos de unidades se sustituyen por nombres dimensionales (`width`, `fc`, `moment`, `area`). Se elimina `demands.units`. No basta renombrar: el contrato v1 mezclaba kN, kN·m, mm y MPa. Para conservar físicamente una entrada v1 en N–mm, multiplica fuerzas por 1000 y momentos por 1 000 000; conserva longitudes, áreas y tensiones. Declara `schema: "masonry-design/2"` solamente después de convertir. Los archivos v1 se rechazan; no se migran silenciosamente. La configuración y el contexto de integración deben guardarse juntos en la aplicación consumidora.
