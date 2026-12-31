# Atlas

Notas organizadas en **bundles**: cada bundle es un cuaderno con su icono, su color
y sus notas. Los bundles van en grupos y subgrupos, y cada uno decide cómo se ve:
tarjetas, lista o cuadrícula, cuántas líneas y fotos enseña, el color de la primera
etiqueta, el orden y un tablero por columnas.

- **Etiquetas** del bundle y globales, con botones propios: marcar hecha, cambiar por
  otra etiqueta, archivar o mover a uno o varios bundles.
- **Fotos y archivos** en las notas, con visor y una página que los junta todos.
- **Varios recordatorios por nota**: diarios, semanales o mensuales en los días que
  elijas, discretos, normales o de alarma. La web avisa con Atlas abierta; la app
  Android, también cerrada.
- **Varias notas a la vez**: selección, notas en lote y gestos de deslizar a tu gusto.
- **Pantalla grande**: en una tableta se ven a la vez los bundles, las notas y la nota
  abierta. Una nota se muda arrastrándola a otro bundle, y girar la tableta o partir la
  pantalla no pierde lo que escribes.
- **Plantillas** de bundle, papelera con restaurar y copias de los últimos diez días.

Dos piezas propias:

- **La bandeja desechable**: un espacio aparte, solo para formato. Pegas texto,
  lo arreglas con cambios de un toque, lo conviertes, lo copias y se borra.
  Nunca se mezcla con tus bundles.
- **La rueda de formatos**: sobre cualquier nota o bundle, un menú circular que
  convierte a TXT, Markdown, HTML, CSV, JSON, RTF, DOCX, PDF y EPUB, generado
  en el propio dispositivo. El JSON de un bundle se puede volver a importar.

Sin cuenta, sin nube y sin anuncios. Tus datos viven solo en tu dispositivo, y Atlas
no llama a ningún otro servidor: hasta las letras van dentro. La única excepción está
apagada de fábrica y solo existe en la app Android: la vista previa de enlaces, que
visita la página que tú enlazas.

## El respaldo

**Ajustes > Exportar todo** guarda un solo archivo con todo: notas, fotos y archivos,
grupos, bundles, etiquetas y sus botones, plantillas, archivadas, papelera, orden,
recordatorios, bandeja y ajustes. Es un `.zip` normal (`atlas.json` y la carpeta
`archivos/`), o un `.json` si no hay archivos. Importarlo en otro teléfono deja Atlas
igual, campo por campo. También entran los respaldos de versiones anteriores.

Lo que ningún respaldo puede llevar, porque Android no lo permite: los permisos, los
widgets y accesos directos ya puestos en la pantalla de inicio y la huella o el PIN del
teléfono. Al restaurar, Ajustes dice cuáles faltan y los pide con un toque; las alarmas
se vuelven a poner solas. Las copias de los últimos días se quedan en cada dispositivo.

En Android puede además guardarse solo en `Descargas/Atlas`, donde quedan los siete
últimos.

## La web (PWA)

GitHub Pages publica la raíz de `main`; `docs/` es la misma copia. El build escribe
las dos: https://oscarvelz.github.io/Atlas/

Se puede instalar desde el navegador en el teléfono y en la computadora.

## Android

La carpeta `android/` es la carcasa Android (paquete `com.oscarvelz.atlas`):
abre la web publicada dentro de la app, con su propio almacenamiento, y le presta lo
que un navegador no tiene: alarmas con la app cerrada (`Avisos.kt`), dos widgets
(`Widgets.kt`), accesos directos, compartir hacia Atlas y desde Atlas, cámara, bloqueo
con huella o PIN y el respaldo automático (`Archivos.kt`). Se actualiza desde las
releases de este repo; el APK firmado se publica en las releases `android-N`.

La web pregunta a la carcasa qué sabe hacer (`AtlasNative.caps()`) y solo enseña los
botones que esa carcasa cumple. Con una carcasa vieja, o en el navegador, no aparecen.

`gradle assembleDebug` arma «Atlas de prueba» (`com.oscarvelz.atlas.prueba`): se instala
al lado de Atlas, con sus propios datos y la web de esta misma copia dentro, sin red.

## Pantalla grande

Desde 840 px de ancho, si la pantalla no es la de un teléfono, `src/App.tsx` pinta
paneles (`src/Panes.tsx`): notas y nota abierta; desde 1400 px, también los bundles.
Cada panel se desplaza solo y reparte su contenido por su propio ancho, con consultas de
contenedor (`@[40rem]:` y no `sm:`). Por eso las ventanas y lo que flota salen con
`<Over>`, fuera de los paneles.

Teclado: Ctrl+K busca en todo, Alt+N crea una nota, Alt con flecha arriba o abajo pasa a
la nota de al lado, Alt+1 a 4 cambia de sección; al escribir, Ctrl+B, Ctrl+I, Ctrl+Z y
Ctrl+F.

## Desarrollo

El código fuente de la web vive en `src/` (React + TypeScript). Para compilar:

```
bun install
bun run build   # escribe la PWA en docs/ y en la raíz
```

El sello de la versión es `VERSION` en `public/sw.js`; de ahí sale también el
número que enseña Ajustes.

Los datos son locales (`src/api.ts`): el texto va en `localStorage` (clave `atlas.v1`)
y los archivos y las copias de cada día en IndexedDB (base `atlas.archivos`,
`src/files.ts`); la nota solo guarda la referencia `atlas-file:clave`. Las fotos que
versiones anteriores guardaban dentro del texto se mudan solas: antes se aparta una
copia, y si algo falla no se toca nada. Si `atlas.v1` no se puede leer, se aparta
intacta en `atlas.v1.rescate` antes de escribir nada.
Los formatos se generan en `src/docs.ts` y la navegación con historial, incluido el
botón «atrás» de Android (`window.AtlasBack`), vive en `src/nav.ts`.

En `src/theme.css` va un solo `color-mix` por regla: el compilador de estilos pierde
el segundo. `bun run typecheck` revisa los tipos.
