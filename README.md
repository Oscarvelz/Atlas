# Atlas

Notas organizadas en **bundles**: cada bundle es un cuaderno con su icono, su color
y sus notas. Etiquetas del bundle y etiquetas globales, etiqueta de tarea, tablero
por columnas, recordatorios dentro de la app (con la app cerrada no suenan),
plantillas de bundle, notas en lote, papelera con restaurar, y exportar e importar
en los dos sentidos (JSON), todo o un solo bundle.

Dos piezas propias:

- **La bandeja desechable**: un espacio aparte, solo para formato. Pegas texto,
  lo arreglas con cambios de un toque, lo conviertes, lo copias y se borra.
  Nunca se mezcla con tus bundles.
- **La rueda de formatos**: sobre cualquier nota o bundle, un menú circular que
  convierte a TXT, Markdown, HTML, CSV, JSON, RTF, DOCX, PDF y EPUB, generado
  en el propio dispositivo. El JSON de un bundle se puede volver a importar.

Sin cuenta y sin anuncios. Tus datos viven solo en tu dispositivo (almacenamiento
local del navegador o de la app), y Atlas no llama a ningún otro servidor: hasta
las letras van dentro. Ese almacenamiento admite unos 5 MB; Ajustes enseña cuánto
queda y Atlas avisa si algo no se pudo guardar.

## La web (PWA)

GitHub Pages publica la raíz de `main`; `docs/` es la misma copia. El build escribe
las dos: https://oscarvelz.github.io/Atlas/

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
bun run build   # escribe la PWA en docs/ y en la raíz
```

El sello de la versión es `VERSION` en `public/sw.js`; de ahí sale también el
número que enseña Ajustes.

La capa de datos es local (`src/api.ts`): la misma interfaz que la edición
original de la app, respaldada por `localStorage` (clave `atlas.v1`). Si esos datos
no se pueden leer, se apartan intactos en `atlas.v1.rescate` antes de escribir nada.
Los formatos se generan en `src/docs.ts` y la navegación con historial, incluido el
botón «atrás» de Android (`window.AtlasBack`), vive en `src/nav.ts`.

En `src/theme.css` va un solo `color-mix` por regla: el compilador de estilos pierde
el segundo. `bun run typecheck` revisa los tipos.
