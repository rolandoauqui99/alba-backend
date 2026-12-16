# Colores compartidos

`RgbColor` valida nombres en español/inglés, `#RRGGBB`, `rgb(r,g,b)`, `[r,g,b]` y `{r,g,b}`.
`ColorPalette` administra las paletas `categorical`, `pastel`, `contrast` y listas personalizadas.
Un color individual también admite `{ palette: 'contrast', index: 0 }`; el índice comienza en cero y se repite cíclicamente.

La interfaz y los procesos Node usan el mismo módulo, sin duplicar el parser.
El contrato `ColorAdapter<T>` permite agregar motores sin cambiar las entradas:

- `AutoCadColorAdapter`: TrueColor RGB; los números heredados conservan su significado ACI.
- `CsiColorAdapter`: COLORREF para ETABS y SAP2000; conserva números CSI existentes y -1 automático.

```ts
// Secciones, contornos y etiquetas de AutoCAD
color: 'orange'
color: { r: 40, g: 160, b: 220 }
color: { palette: 'contrast', index: 1 }

// Hatch por muro
colors: 'pastel'
colors: ['yellow', '#00c8dc', [150, 220, 50]]
```

AutoCAD necesita el plugin recompilado con soporte TrueColor. Ejecutar desde la raíz:

```powershell
npm run build:autocad-plugin
npm run install:autocad-plugin
```

Si la DLL anterior está cargada, cerrar AutoCAD antes de instalar; al abrirlo cargar el plugin actualizado con NETLOAD y ejecutar STARTBRIDGE.
