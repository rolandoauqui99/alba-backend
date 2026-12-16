# Ploteo de planos y graficos existentes

API independiente: no modifica la configuracion ni los workflows del proyecto estructural.
Requiere el bridge de la versión instalada con protocolo 2 (validado en Civil 3D 2024).

```powershell
# Desde APP-ALBA:
npm run build:autocad-plugin
# Cerrar AutoCAD si tiene cargada la DLL anterior antes de instalar:
npm run install:autocad-plugin
```

Abrir AutoCAD, cargar la DLL instalada con NETLOAD y ejecutar STARTBRIDGE.

## API

Usa `const cad = new AutoCad(); await cad.connect();` y accede a `cad.plot`.
Todas las operaciones comparten la sesión de automatización; no hay un cliente de ploteo con conexión propia.

- `getDevices()`: dispositivos realmente instalados; no presupone un PC3 concreto.
- `getMedia(device)`: nombres canonicos/localizados y dimensiones en milimetros.
- `getStyles()`: tablas de estilos instaladas. Usar CTB/STB compatible con el dibujo.
- `getLayouts()`: layouts de papel existentes.
- `createSheet(options)`: nuevo layout, hoja 1:1 y ventanas graficas bloqueadas.
- `exportPdf({layout, filePath, overwrite})`: PDF de una lamina, con ruta absoluta elegida por el usuario.

Cada vista indica limites XY del modelo, unidad (`m`, `cm`, `mm`), rectangulo de papel en mm y denominador de escala.
La camara es una vista superior WCS sin giro. Los limites sirven para centrar y verificar que el contenido cabe; el viewport muestra tambien el entorno que quede dentro de su rectangulo.
`layers` permite aislar las capas por ventana sin alterar la visibilidad global; capas apagadas/congeladas globalmente siguen sin verse.

`CustomScale = milimetrosPorUnidad / denominador`. Ejemplo: un segmento de 10 m a 1:100 debe medir 100 mm en PDF.
El tamaño imprimible se valida contra el dispositivo y `marginMm` (por defecto 10); no se cambia la escala si una vista no cabe.
El texto y demas entidades del modelo se escalan con su vista; este modulo no genera anotaciones ni cajetines.

No reemplaza layouts existentes. Para reexportar un layout ya creado usar directamente `exportPdf`.
Por defecto no sobrescribe PDFs. Con `overwrite: true`, primero termina un PDF temporal y luego reemplaza el destino; un fallo conserva el archivo anterior.
Se rechazan exportaciones simultaneas y se restauran el layout activo y BACKGROUNDPLOT al terminar.
No guarda el DWG automaticamente ni envia trabajos a impresoras fisicas.

## Ejemplo independiente

Desde la raiz del repositorio, con el dibujo abierto:

```powershell
node packages/autocad-client/examples/workflows/plotear-lamina.ts "C:\MisPlanos\lamina.pdf" "LAMINA_01"
```

Editar antes los limites de las dos vistas en el ejemplo: no se buscan ni modifican los muros del proyecto.
Las vistas del ejemplo usan A3 horizontal, escalas 1:100 y 1:20.

Referencia: https://help.autodesk.com/cloudhelp/2015/ENU/AutoCAD-NET/files/GUID-6E0B1F7B-7B0E-4E3E-B1FD-018E0A3673BE.htm
