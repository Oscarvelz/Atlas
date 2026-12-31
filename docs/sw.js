/* Atlas — service worker. VERSION es el sello de la publicación. */
const VERSION = "atlas-1.7.0";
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
/* Lo que otra app comparte con Atlas instalada desde el navegador: se deja en
   una base aparte y la app lo recoge al abrir. */
const keepShared = async (request) => {
  const data = await request.formData();
  const get = (k) => String(data.get(k) || "");
  const item = {
    subject: get("title"),
    text: [get("text"), get("url")].filter((x, i, all) => x && !(i === 1 && all[0].includes(x))).join("\n"),
    files: data.getAll("files").filter((f) => f instanceof File && f.size > 0),
  };
  await new Promise((resolve, reject) => {
    const r = indexedDB.open("atlas.compartido", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("items", { autoIncrement: true });
    r.onerror = () => reject(r.error);
    r.onsuccess = () => {
      const tx = r.result.transaction("items", "readwrite");
      tx.objectStore("items").add(item);
      tx.oncomplete = () => { r.result.close(); resolve(); };
      tx.onerror = tx.onabort = () => { r.result.close(); reject(tx.error); };
    };
  });
};
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method === "POST" && url.origin === self.location.origin && url.pathname.endsWith("/compartir")) {
    const home = new URL("./", self.registration.scope).href;
    e.respondWith(keepShared(e.request).catch(() => {}).then(() => Response.redirect(home, 303)));
    return;
  }
  if (e.request.method !== "GET") return;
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
