# Atlas

Notas organizadas en **bundles**: cada bundle es un cuaderno con su icono, su color
y sus notas. Etiquetas del bundle y etiquetas globales, etiqueta de tarea, tablero
por columnas, recordatorios dentro de la app, plantillas de bundle, notas en lote,
papelera con restaurar, y exportar e importar en los dos sentidos (JSON).

Dos piezas propias:

- **La bandeja desechable**: un espacio aparte, solo para formato. Pegas texto,
  lo arreglas con cambios de un toque, lo conviertes, lo copias y se borra.
  Nunca se mezcla con tus bundles.
- **La rueda de formatos**: sobre cualquier nota o bundle, un menú circular que
  convierte a TXT, Markdown, HTML, CSV, JSON, RTF, DOCX, PDF y EPUB, generado
  en el propio dispositivo.

Sin cuenta, sin anuncios, sin límites artificiales. Tus datos viven solo en tu
dispositivo (almacenamiento local del navegador o de la app).

## La web (PWA)

La carpeta `docs/` es la app web publicada con GitHub Pages:
https://oscarvelz.github.io/Atlas/

Se puede instalar desde el navegador en el teléfono y en la computadora.

## Android

La carpeta `android/` es la carcasa Android (paquete `com.oscarvelz.atlas`):
abre la web publicada dentro de la app, con su propio almacenamiento, selector
de archivos para importar, guardado de descargas en Descargas y actualización
desde las releases de este repo. El APK firmado se publica en las releases
`android-N`.

## Desarrollo

El código fuente de la web vive en `src/` (React + TypeScript). Para compilar:

```
bun install
bun run build   # escribe la PWA en docs/
```

La capa de datos es local (`src/api.ts`): la misma interfaz que la edición
original de la app, respaldada por `localStorage` (clave `atlas.v1`).
