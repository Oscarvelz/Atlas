// Compila la PWA de Atlas en docs/ y deja la misma copia en la raíz, que es la
// que GitHub Pages publica. Así las dos nunca se separan.
// La entrada es el JS: el index.html de docs/ lo escribe este script con
// los nombres reales de los paquetes, para que el manifiesto y los iconos
// conserven sus nombres fijos.
import tailwindPlugin from "bun-plugin-tailwind";
import { cp, mkdir, rm, stat } from "node:fs/promises";

await rm("./docs", { recursive: true, force: true });
await mkdir("./docs", { recursive: true });

const sw = await Bun.file("./public/sw.js").text();
const version = /VERSION = "atlas-([^"]+)"/.exec(sw)?.[1];
if (!version) throw new Error("public/sw.js no trae el sello VERSION.");

const result = await Bun.build({
  entrypoints: ["./src/main.tsx"],
  outdir: "./docs",
  minify: true,
  define: {
    "process.env.NODE_ENV": JSON.stringify("production"),
    __ATLAS_VERSION__: JSON.stringify(version),
  },
  naming: {
    asset: "assets/[name]-[hash].[ext]",
    chunk: "assets/[name]-[hash].[ext]",
    entry: "[name].[ext]",
  },
  plugins: [tailwindPlugin],
});

if (!result.success) {
  for (const log of result.logs) console.error(log);
  throw new Error("La compilación falló.");
}
for (const output of result.outputs) {
  console.log(output.kind, output.path, output.size);
}

const jsFile = result.outputs.find((o) => o.kind === "entry-point");
const cssFile = result.outputs.find((o) => o.path.endsWith(".css"));
if (!jsFile) throw new Error("No salió el paquete JS.");
const jsName = jsFile.path.split("/").pop();
const cssName = cssFile ? cssFile.path.split("/").pop() : null;

const html = `<!doctype html>
<html lang="es">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, user-scalable=no" />
    <meta name="color-scheme" content="light dark" />
    <meta name="theme-color" content="#b6491f" />
    <meta name="description" content="Atlas: notas por bundles, con etiquetas, tableros, fotos y archivos, recordatorios, plantillas, una bandeja desechable solo para formato y una rueda que convierte a nueve formatos." />
    <link rel="icon" type="image/png" sizes="192x192" href="./icon-192.png" />
    <link rel="apple-touch-icon" href="./icon-180.png" />
    <link rel="manifest" href="./manifest.webmanifest" />
    <title>Atlas</title>
    <link rel="stylesheet" href="./fuentes/fuentes.css" />
    ${cssName ? `<link rel="stylesheet" href="./${cssName}" />` : ""}
    <script src="./${jsName}" type="module"></script>
  </head>
  <body>
    <div id="root"></div>
  </body>
</html>
`;
await Bun.write("./docs/index.html", html);

const FILES = ["manifest.webmanifest", "sw.js", "icon-180.png", "icon-192.png", "icon-512.png", "icon.webp", "fuentes"];
for (const file of FILES) await cp(`./public/${file}`, `./docs/${file}`, { recursive: true });
await Bun.write("./docs/.nojekyll", "");

// Lo que el service worker promete guardar tiene que existir, o no se instala.
const list = /const PRECACHE = \[([\s\S]*?)\];/.exec(sw)?.[1] ?? "";
for (const [, file] of list.matchAll(/"\.\/([^"]*)"/g)) await stat(`./docs/${file}`);

for (const file of [jsName, cssName, "index.html", ...FILES]) {
  if (file) await cp(`./docs/${file}`, `./${file}`, { recursive: true });
}
console.log(`Atlas ${version} listo en docs/ y en la raíz:`, jsName, cssName);
