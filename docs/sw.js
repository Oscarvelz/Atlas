/* Atlas — service worker. VERSION es el sello de la publicación. */
const VERSION = "atlas-1.5.0";
/* Todo lo que la app necesita para abrir: build.mjs comprueba que exista. */
const PRECACHE = [
  "./", "./index.html", "./main.js", "./main.css", "./manifest.webmanifest",
  "./fuentes/fuentes.css", "./fuentes/nunito.woff2", "./fuentes/nunito-italica.woff2", "./fuentes/roboto-mono.woff2",
  "./icon-192.png", "./icon-512.png", "./icon-180.png",
];
const WAIT = 4000;

self.addEventListener("install", (e) => {
  /* reload: sin esto se podría guardar la copia vieja que el navegador tenía. */
  e.waitUntil(
    caches.open(VERSION)
      .then((c) => c.addAll(PRECACHE.map((u) => new Request(u, { cache: "reload" }))))
      .then(() => self.skipWaiting()),
  );
});
self.addEventListener("activate", (e) => {
  /* Solo las versiones viejas de Atlas: el sitio comparte origen con otras apps. */
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("atlas-") && k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  const url = new URL(e.request.url);
  /* Solo la propia app se guarda en caché; las imágenes enlazadas van a la red. */
  if (url.origin !== self.location.origin) return;
  const key = url.origin + url.pathname;
  const saved = () =>
    caches.open(VERSION).then((c) => c.match(key).then((r) => r || (e.request.mode === "navigate" ? c.match("./index.html") : undefined)));
  const network = fetch(e.request).then((r) => {
    /* Una página de error o de «inicia sesión en el wifi» no reemplaza a la app. */
    if (r.ok && r.type === "basic" && !r.redirected) {
      const copy = r.clone();
      e.waitUntil(caches.open(VERSION).then((c) => c.put(key, copy)).catch(() => {}));
      return r;
    }
    return saved().then((s) => s || r);
  });
  /* Con una red que no contesta, a los 4 segundos abre la copia guardada. */
  const slow = new Promise((resolve) => setTimeout(() => saved().then((s) => s && resolve(s)), WAIT));
  e.respondWith(Promise.race([network, slow]).catch(() => saved().then((s) => s || Response.error())));
});
