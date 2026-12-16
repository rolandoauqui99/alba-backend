# ALBA backend

Bibliotecas de cálculo de ALBA, sin interfaz gráfica: geometría y metrado,
modelo estructural, análisis con OpenSees, ETABS, SAP2000 y Robot,
verificaciones E.030 y E.070, diseño de albañilería confinada, memoria de
cálculo en Word y Excel, y dibujo en AutoCAD. Incluye el proyecto completo
(`project-engine`): diseño de losas, escaleras, alféizares, dinteles y
confinamiento, memoria de cálculo, exportaciones y una API HTTP para construir una
interfaz propia.

Licencia ALBA de uso y extensión no comercial: puede usarlo, construir su propia
interfaz, modificarlo y extenderlo sin pedir permiso, sin fines comerciales,
manteniendo la atribución y compartiendo los cambios al backend con la misma
licencia. El uso comercial requiere autorización del autor. Ver [LICENSE](LICENSE).

## Requisitos

Node.js 22 o posterior. Windows x64 o Linux x64 (glibc) para el motor OpenSees.

## Uso

```powershell
npm install
npm run modules:build
npm run modules:pack
```

`modules:pack` deja en `artifacts/modules-local` los paquetes `.tgz`, un
manifiesto con sus hashes SHA-256 y el instalador `install-local.mjs`.
Consulte el README de cada paquete en `packages/`.

## Paquetes

| Paquete | Responsabilidad |
|---|---|
| `engineering-units`, `peru-rne`, `colors`, `layers` | Unidades, normas peruanas, colores y capas |
| `analysis-core` | Geometría, secciones transformadas, áreas y metrado |
| `structural-core` | Modelo neutral, ensamblado, rigidez y cargas |
| `opensees-engine`, `csi-engine`, `robot-engine` | Motores de análisis |
| `building-analysis`, `verification` | Verificaciones de la edificación |
| `masonry-design`, `masonry-design-integration`, `cad-detailing` | Diseño y detallado de albañilería confinada |
| `reporting`, `report-word`, `report-excel`, `calculation-report` | Tablas, memoria de cálculo y exportaciones |
| `autocad-client` | Lectura, dibujo y ploteo en AutoCAD |
| `structural-analysis` | Coordinación de un proyecto completo |
| `editor-core` | Geometría de dibujo compartida (sin interfaz) |
| `project-engine` | Proyecto completo sin interfaz: documento, etapas, diseño de todos los elementos, memoria, exportaciones y API HTTP. Ver su [README](packages/project-engine/README.md) |

Los componentes de terceros de `vendor/` y `node_modules` conservan sus propias
licencias.
