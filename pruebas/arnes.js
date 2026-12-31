// Arnés de medición de Atlas. Siembra datos SINTÉTICOS en atlas.v1, abre la app
// en un marco del mismo origen, pulsa cada control y anota qué cambió.
// Nunca debe correr en el sitio publicado: borraría las notas reales.
const q = new URLSearchParams(location.search);
const APP = q.get("app"), PART = q.get("parte") || "todo";
const out = document.getElementById("out"), fr = document.getElementById("app");
if (q.get("w")) fr.width = q.get("w");
const lines = []; const log = (s) => { lines.push(s); out.textContent = lines.join("\n"); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
if (/github\.io$/.test(location.hostname)) { log("NO CORRE en el sitio publicado."); throw new Error("alto"); }

const DAY = 864e5, NOW = Date.now(), iso = (d) => new Date(NOW + d * DAY).toISOString();
const PX = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/yQALCAABAAEBAREA/8wABgAQEAX/2gAIAQEAAD8A0s8g/9k=";
function seed(extra = {}) {
  const B = (id, name, icon, color, o = {}) => ({ id, name, icon, color, description: "Cuaderno sintético " + id, groupId: null, archived: false, isExample: false, position: id, viewMode: "tarjetas", sortMode: "manual", remindersFirst: false, groupByTag: false, completedLast: false, coloredNotes: false, compactTags: false, rankNumbers: false, showTimestamps: false, hideEmptyBacklog: false, hideColumnHeaders: false, openInReading: false, createdAt: iso(-9), updatedAt: iso(-9), ...o });
  const N = (id, bundleId, title, body, o = {}) => ({ id, bundleId, title, body, pinned: false, archived: false, trashed: false, completed: false, color: null, position: id, reminderAt: null, reminderRepeat: "ninguna", reminderPersistent: false, createdAt: iso(-8 + id / 100), updatedAt: iso(-5 + id / 100), tagIds: [], attachments: [], ...o });
  return {
    groups: [{ id: 1, name: "Casa", position: 1, parentId: null }, { id: 2, name: "Cocina", position: 2, parentId: 1 }],
    bundles: [B(1, "Recetas", "ChefHat", "#b6491f", { groupId: 2, coloredNotes: true }), B(2, "Taller", "Wrench", "#33658a"), B(3, "Viaje", "Plane", "#5f7a5a", { groupId: 1 }), B(4, "Lecturas", "BookOpen", "#7a5fa0"), B(5, "Viejo", "Folder", "#546e7a", { archived: true })],
    tags: [{ id: 1, bundleId: 2, name: "Por hacer", color: "#c98a2d", position: 1, isTask: true, actions: [{ type: "mover", bundleId: 4 }, { type: "intercambiar", tagId: 2 }] }, { id: 2, bundleId: 2, name: "En curso", color: "#33658a", position: 2, isTask: true, actions: [] }, { id: 3, bundleId: 2, name: "Hecho", color: "#5f7a5a", position: 3, isTask: false, actions: [{ type: "archivar" }] }, { id: 4, bundleId: null, name: "Importante", color: "#a03d63", position: 4, isTask: false, actions: [] }, { id: 5, bundleId: 1, name: "Rápida", color: "#c98a2d", position: 5, isTask: false, actions: [] }],
    notes: [
      N(1, 1, "Sopa de prueba", "## Pasos\n\n1. Picar\n2. Hervir\n\n- [ ] sal\n- [x] agua\n\nCon **fuerza** y *calma*.", { tagIds: [5], color: "#dfe8cf" }),
      N(2, 1, "Salsa sintética", "Texto corto con una palabra rara: jamaica.", { pinned: true }),
      N(3, 2, "Lijar tabla", "Tres pasadas.", { tagIds: [1, 3] }),
      N(4, 2, "Pintar marco", "Dos manos.", { tagIds: [2], reminderAt: NOW - DAY, reminderRepeat: "diaria" }),
      N(5, 2, "Comprar tornillos", "Caja de 100.", { reminderAt: NOW + 2 * DAY }),
      N(6, 2, "Cambiar foco", "", { tagIds: [1], completed: true, reminderAt: NOW - 3 * DAY }),
      N(7, 3, "Maleta", "Ropa y cargador", { attachments: [{ id: 1, url: PX, kind: "imagen" }, { id: 2, url: "https://example.com/mapa", kind: "enlace" }] }),
      N(8, 3, "Nota archivada", "guardada", { archived: true }),
      N(9, 4, "Tirada", "a la papelera", { trashed: true }),
      N(10, 4, "Regar siempre", "Fija sin fecha", { reminderPersistent: true }),
      N(11, 4, "Un título muy largo que sirve para ver cómo se comporta la tarjeta cuando el nombre de la nota no cabe en una sola línea del teléfono", "Largo. ".repeat(120)),
      N(12, 5, "Nota de cuaderno archivado", "vieja", { updatedAt: iso(0) }),
    ],
    templates: [{ id: 1, name: "Semana tipo", createdAt: iso(-3), payload: JSON.stringify({ bundle: { name: "Semana tipo", icon: "Star", color: "#2f6f6a" }, tags: [{ name: "Lunes", color: "#c98a2d", position: 1, isTask: true, actions: [{ type: "intercambiar", tagId: 1 }] }, { name: "Martes", color: "#33658a", position: 2, isTask: true, actions: [] }], notes: [{ title: "Nota de plantilla", body: "x", pinned: false, completed: false, color: null, position: 1, tagNames: ["Lunes"], attachments: [] }] }) }],
    settings: { theme: "claro", ...extra.settings },
    seq: { group: 2, bundle: 5, tag: 5, note: 12, attachment: 2, template: 1 }, seeded: true,
  };
}
let W, D, rec;
const store = () => JSON.parse(localStorage.getItem("atlas.v1") || "null");
const note = (id) => store().notes.find((n) => n.id === id);
async function open(data, hash = "", tray) {
  // Primero se cierra la página anterior: al irse guarda lo suyo.
  const blank = new Promise((r) => (fr.onload = r)); fr.src = "about:blank"; await blank;
  if (data !== undefined) { if (data === null) localStorage.removeItem("atlas.v1"); else localStorage.setItem("atlas.v1", typeof data === "string" ? data : JSON.stringify(data)); }
  sessionStorage.clear(); if (tray) sessionStorage.setItem("atlas.tray", tray);
  const loaded = new Promise((r) => (fr.onload = r));
  fr.src = APP + "?n=" + Math.random().toString(36).slice(2) + hash; await loaded;
  W = fr.contentWindow; D = fr.contentDocument;
  rec = { dl: [], open: [], clip: [], file: 0, errs: [], links: [] };
  const ac = W.HTMLAnchorElement.prototype.click;
  W.HTMLAnchorElement.prototype.click = function () { if (this.hasAttribute("download")) { rec.dl.push({ name: this.download, href: this.href, puente: this.isConnected }); return; } return ac.call(this); };
  const ic = W.HTMLInputElement.prototype.click;
  W.HTMLInputElement.prototype.click = function () { if (this.type === "file") { rec.file++; return; } return ic.call(this); };
  D.addEventListener("click", (e) => { const a = e.target.closest && e.target.closest("a[href]"); if (a && !a.download) { e.preventDefault(); rec.links.push(a.href); } const f = e.target.closest && e.target.closest("label[for]"); if (f && D.getElementById(f.htmlFor)?.type === "file") { e.preventDefault(); rec.file++; } }, true);
  W.open = (u) => { rec.open.push(u); return null; };
  try { Object.defineProperty(W.navigator, "clipboard", { configurable: true, value: { writeText: async (t) => { rec.clip.push(t); } } }); } catch {}
  W.addEventListener("error", (e) => rec.errs.push(e.message)); W.addEventListener("unhandledrejection", (e) => rec.errs.push(String(e.reason && e.reason.message)));
  for (let i = 0; i < 60 && !D.querySelector("nav button"); i++) await sleep(25);
  await sleep(40);
}
const vis = (e) => { const r = e.getBoundingClientRect(); if (!r.width || !r.height) return false; const s = W.getComputedStyle(e); return s.visibility !== "hidden" && s.display !== "none"; };
const scope = () => { const d = [...D.querySelectorAll('[role="dialog"],[role="alertdialog"]')].filter(vis); return d[d.length - 1] || D.body; };
const name = (e) => (e.getAttribute("aria-label") || (e.labels && e.labels[0] && e.labels[0].innerText) || e.innerText || e.textContent || e.placeholder || e.tagName).trim().replace(/\s+/g, " ").slice(0, 70);
const SEL = 'button,select,input,textarea,a[href],[role="menuitem"],[role="switch"],label[for="attach-file"]';
const controls = () => { const s = scope(); let c = [...s.querySelectorAll(SEL)].filter((e) => vis(e) && e.type !== "file"); return c.filter((e) => !(e.tagName === "g" && e.querySelector('[role="menuitem"]'))); };
const click = (e) => { if (e.click) e.click(); else e.dispatchEvent(new W.MouseEvent("click", { bubbles: true, cancelable: true })); };
async function tap(re, ms = 90, nth = 0) { const c = controls().filter((e) => re.test(name(e))); if (!c[nth]) throw new Error("sin control " + re); if (c[nth].disabled) throw new Error("apagado " + re); click(c[nth]); await sleep(ms); }
function setVal(e, v) { const p = e.tagName === "TEXTAREA" ? W.HTMLTextAreaElement : e.tagName === "SELECT" ? W.HTMLSelectElement : W.HTMLInputElement; Object.getOwnPropertyDescriptor(p.prototype, "value").set.call(e, v); e.dispatchEvent(new W.Event("input", { bubbles: true })); e.dispatchEvent(new W.Event("change", { bubbles: true })); }
const txt = () => D.body.innerText;
const sig = () => { const f = [...D.querySelectorAll("input,textarea,select")].map((e) => e.value + "|" + e.checked).join("¦"); return D.body.innerHTML + f + localStorage.getItem("atlas.v1") + JSON.stringify(sessionStorage) + rec.dl.length + rec.open.length + rec.clip.length + rec.file + rec.links.length + D.documentElement.outerHTML.slice(0, 400); };

const TRAY = "HOLA mundo. otra frase\nñandú árbol\nñandú árbol\n\n  dos   espacios ";
const S = {
  "portada": [() => open(seed())],
  "portada: búsqueda": [async () => { await open(seed()); setVal(D.querySelector("#global-search"), "a"); await sleep(80); }],
  "portada: grupo nuevo": [async () => { await open(seed()); await tap(/^Grupo nuevo/); }],
  "portada: menú de grupo": [async () => { await open(seed()); await tap(/Acciones del grupo Casa/); }],
  "portada: bundle nuevo": [async () => { await open(seed()); await tap(/^Bundle nuevo/); }],
  "portada: menú de bundle": [async () => { await open(seed()); await tap(/Acciones del bundle Taller/); }],
  "portada: archivados": [async () => { await open(seed()); await tap(/^ARCHIVADOS|^Archivados/); }],
  "portada: borrar bundle": [async () => { await open(seed()); await tap(/Acciones del bundle Taller/); await tap(/^Borrar bundle/); }],
  "bundle": [async () => { await open(seed()); await tap(/^Abrir bundle Taller/); }],
  "bundle con color": [async () => { await open(seed()); await tap(/^Abrir bundle Recetas/); }],
  "bundle: tablero": [async () => { await open(seed()); await tap(/^Abrir bundle Taller/); await tap(/^Tablero/); }],
  "bundle: crear muchas": [async () => { await open(seed()); await tap(/^Abrir bundle Taller/); await tap(/^Crear muchas/); setVal(D.querySelector("#batch-text"), "uno\ndos"); await sleep(40); }],
  "bundle: rueda": [async () => { await open(seed()); await tap(/^Abrir bundle Taller/); await tap(/^Rueda/); }],
  "bundle: ajustes": [async () => { await open(seed()); await tap(/^Abrir bundle Taller/); await tap(/^Ajustes del bundle/); }],
  "bundle: menú de nota": [async () => { await open(seed()); await tap(/^Abrir bundle Taller/); await tap(/Acciones de la nota Lijar/); }],
  "editor": [async () => { await open(seed()); await tap(/^Abrir bundle Taller/); await tap(/^Abrir nota Lijar/); }],
  "editor: adjuntos": [async () => { await open(seed()); await tap(/^Abrir bundle Viaje/); await tap(/^Abrir nota Maleta/); }],
  "editor: lectura con búsqueda": [async () => { await open(seed()); await tap(/^Abrir bundle Recetas/); await tap(/^Abrir nota Sopa/); await tap(/^Modo lectura/); await tap(/^Buscar en el texto/); setVal(D.querySelector('input[aria-label="Texto a buscar en la nota"]'), "sal"); await sleep(40); }],
  "editor: menú": [async () => { await open(seed()); await tap(/^Abrir bundle Recetas/); await tap(/^Abrir nota Sopa/); await tap(/^Más acciones/); }],
  "editor: mover o copiar": [async () => { await open(seed()); await tap(/^Abrir bundle Taller/); await tap(/^Abrir nota Lijar/); await tap(/^Más acciones/); await tap(/^Mover o copiar/); }],
  "editor: plantilla": [async () => { await open(seed()); await tap(/^Abrir bundle Taller/); await tap(/^Abrir nota Lijar/); await tap(/^Más acciones/); await tap(/^Guardar como plantilla/); }],
  "editor: rueda": [async () => { await open(seed()); await tap(/^Abrir bundle Taller/); await tap(/^Abrir nota Lijar/); await tap(/rueda/i); }],
  "bandeja": [() => open(seed(), "#/bandeja", TRAY)],
  "bandeja: rueda": [async () => { await open(seed(), "#/bandeja", TRAY); await tap(/^Abrir la rueda|^Convertir/); }],
  "bandeja: borrar todo": [async () => { await open(seed(), "#/bandeja", TRAY); await tap(/^Borrar todo/); }],
  "avisos": [() => open(seed(), "#/avisos")],
  "ajustes": [() => open(seed(), "#/ajustes")],
  "papelera": [async () => { await open(seed(), "#/ajustes"); await tap(/^Papelera/); }],
  "bundle: mover notas de sitio": [async () => { await open(seed()); await tap(/^Abrir bundle Taller/); await tap(/^Mover notas de sitio/); }, 1],
  "bundle: ajustes, etiqueta abierta": [async () => { await open(seed()); await tap(/^Abrir bundle Taller/); await tap(/^Ajustes del bundle/); await tap(/^Editar etiqueta Por hacer/); }, 1],
  "avisos: hechos": [async () => { await open(seed(), "#/avisos"); await tap(/^Hechos/); }, 1],
  "ajustes: etiqueta nueva": [async () => { await open(seed(), "#/ajustes"); await tap(/^Etiqueta nueva/); }, 1],
  "papelera: vaciar": [async () => { await open(seed(), "#/ajustes"); await tap(/^Papelera/); await tap(/^Vaciar/); }],
};
async function press(e) {
  const t = (e.type || "").toLowerCase();
  if (e.tagName === "SELECT") { const o = [...e.options].find((x) => x.value !== e.value && !x.disabled); if (!o) return "solo"; setVal(e, o.value); }
  else if (e.getAttribute("role") === "radio" && e.getAttribute("aria-checked") === "true") { click(e); return "ya"; }
  else if (t === "range") setVal(e, String(Number(e.value) + 3));
  else if (t === "checkbox" || t === "radio") { if (t === "radio" && e.checked) return "ya"; click(e); }
  else if (t === "datetime-local") setVal(e, "2030-05-05T10:00");
  else if (e.tagName === "INPUT" || e.tagName === "TEXTAREA") setVal(e, e.value + "zz");
  else { if (e.getAttribute("aria-pressed") === "true" && /^(Vista|Cualquiera)/.test(name(e)) || e.getAttribute("aria-current") === "page") { click(e); return "ya"; } click(e); }
  return "";
}
async function barrido() {
  let tot = 0, off = 0, ya = 0; const dead = [], errs = [];
  for (const [n, [go, nuevo]] of Object.entries(S)) {
    let list; try { await go(); list = controls(); } catch (x) { if (nuevo) { log(`  ${n}: no existe en esta versión`); continue; } log(`  ${n}: NO ABRE (${x.message})`); dead.push(n + " no abre"); continue; }
    const count = list.length; let d0 = dead.length;
    for (let i = 0; i < count; i++) {
      if (i) await go(); const e = controls()[i]; if (!e) { log(`  ${n}: control ${i} no reapareció`); continue; }
      const nm = name(e); tot++; if (e.disabled) { off++; continue; }
      const a = sig(); const r = await press(e); if (r) { ya++; continue; }
      let ch = false; for (const w of [40, 80, 250, 500]) { await sleep(w); if (sig() !== a) { ch = true; break; } }
      if (!ch) dead.push(`${n} → «${nm}»`);
      if (rec.errs.length) errs.push(`${n} → «${nm}»: ${rec.errs[0]}`);
      const f = rec.dl.find((x) => !x.puente); if (f) dead.push(`${n} → «${nm}»: la descarga no pasa por el puente de Android (${f.name})`);
      if (rec.open.some((u) => !u)) dead.push(`${n} → «${nm}»: abre ventana vacía; en la app Android no sale nada`);
    }
    log(`  ${n}: ${count} controles, ${dead.length - d0} sin cumplir`);
  }
  log(`BARRIDO total=${tot} apagados=${off} ya-activos=${ya} pulsados=${tot - off - ya} sin-efecto-o-falsos=${dead.length} errores=${errs.length}`);
  dead.forEach((x) => log("  ✗ " + x)); errs.forEach((x) => log("  ! " + x));
}
const T = [];
const test = (n, f) => T.push([n, f]);
const goNote = async (b, n, s) => { await open(s || seed()); await tap(new RegExp("^Abrir bundle " + b)); await tap(new RegExp("^Abrir nota " + n)); };
const type = async (ta, words, gap) => { for (const w of words) { setVal(ta, ta.value + w); await sleep(gap); } };
test("Sin red a media sesión: un cambio se guarda", async () => { await goNote("Taller", "Lijar"); W.dispatchEvent(new W.Event("offline")); await tap(/^Fijar nota/, 300); const ok = note(3).pinned; W.dispatchEvent(new W.Event("online")); return [ok, "pinned=" + ok]; });
test("Almacenamiento lleno: avisa y no dice Guardado", async () => { await goNote("Taller", "Lijar"); const p = W.Storage.prototype, o = p.setItem; p.setItem = function (k, v) { if (k === "atlas.v1") throw new W.DOMException("lleno", "QuotaExceededError"); return o.call(this, k, v); }; setVal(D.querySelector("#note-body"), "texto nuevo sin sitio"); await sleep(1000); const t = txt(); const av = /no (se )?(pudo|cabe|queda|está|guard)|lleno|sin espacio/i.test(t); const men = /Guardado(?! )/.test(t) && !av; await tap(/^Volver al bundle|Taller/); await sleep(200); const sigue = /texto nuevo sin sitio/.test(txt()); return [av && !men && sigue, `avisa=${av} dice-Guardado=${men} el-texto-sigue=${sigue}`]; });
test("Datos dañados: no se pisan", async () => { await open('{"bundles":[{"id":1,"name":"Mío"'); await sleep(200); const keep = Object.keys(localStorage).some((k) => (localStorage.getItem(k) || "").includes('"name":"Mío"')); Object.keys(localStorage).filter((k) => /rescate/.test(k)).forEach((k) => localStorage.removeItem(k)); return [keep, "original conservado=" + keep]; });
test("Cerrar la app a los 0,1 s de escribir: no pierde", async () => { await goNote("Taller", "Lijar"); setVal(D.querySelector("#note-body"), "última frase"); await sleep(100); W.dispatchEvent(new W.Event("pagehide")); Object.defineProperty(D, "visibilityState", { configurable: true, value: "hidden" }); D.dispatchEvent(new W.Event("visibilitychange")); await sleep(30); const ok = note(3).body === "última frase"; return [ok, "guardado=" + ok]; });
test("Escribir sin pausa 4,5 s: algo queda guardado", async () => { await goNote("Taller", "Lijar"); await type(D.querySelector("#note-body"), Array(15).fill("a"), 300); const b = note(3).body; return [b !== "Tres pasadas.", "guardado=" + JSON.stringify(b)]; });
test("Deshacer devuelve el texto inicial tras escribir seguido", async () => { await goNote("Taller", "Lijar"); await type(D.querySelector("#note-body"), [" u", "n", "o", " d", "os"], 60); for (let i = 0; i < 8; i++) { const c = controls().find((e) => /^Deshacer/.test(name(e))); if (!c || c.disabled) break; click(c); await sleep(60); } const v = D.querySelector("#note-body").value; return [v === "Tres pasadas.", JSON.stringify(v)]; });
test("Rehacer devuelve lo deshecho", async () => { await goNote("Taller", "Lijar"); await type(D.querySelector("#note-body"), [" uno"], 900); await tap(/^Deshacer/); await tap(/^Rehacer/); const v = D.querySelector("#note-body").value; return [v === "Tres pasadas. uno", JSON.stringify(v)]; });
test("Buscar en la nota funciona en modo lectura", async () => { await S["editor: lectura con búsqueda"][0](); const a = sig(); await tap(/^Ir$|siguiente/i, 200); const m = D.querySelectorAll("mark").length; return [sig() !== a || m > 0, "marcas=" + m]; });
test("Ampliar el texto no corta el área de escritura", async () => { const s = seed(); s.notes[2].body = "línea larga de texto sintético ".repeat(30); await goNote("Taller", "Lijar", s); for (let i = 0; i < 8; i++) await tap(/^Ampliar/, 30); await sleep(100); const t = D.querySelector("#note-body"); return [t.scrollHeight - t.clientHeight <= 2, "corte=" + (t.scrollHeight - t.clientHeight) + "px"]; });
test("Las casillas se marcan en modo lectura", async () => { await goNote("Recetas", "Sopa"); await tap(/^Modo lectura/); const c = [...D.querySelectorAll('article input[type="checkbox"]')]; if (!c.length || c[0].disabled) return [false, "casillas apagadas"]; click(c[0]); await sleep(1000); const ok = /- \[x\] sal/.test(note(1).body); return [ok, "guardada=" + ok]; });
test("Aviso diario: al marcar hecho pasa al siguiente día", async () => { await open(seed(), "#/avisos"); const b = [...D.querySelectorAll("button")].find((e) => /Marcar hecha|^Hecho|^Hecha/.test(name(e)) && /Pintar marco/.test(e.closest("div,article,li").innerText)); click(b); await sleep(200); const n = note(4); const ok = !n.completed && n.reminderAt > Date.now(); return [ok, `completada=${n.completed} próxima=${n.reminderAt > Date.now()}`]; });
test("Aviso permanente sin fecha sale en Avisos", async () => { await open(seed(), "#/avisos"); const ok = /Regar siempre/.test(txt()); return [ok, "sale=" + ok]; });
test("Lo hecho no se queda en Próximos", async () => { await open(seed(), "#/avisos"); const t = txt(); const i = t.search(/pr[oó]ximos/i), j = t.indexOf("Cambiar foco"), k = t.search(/hechos/i); const ok = j < 0 || (k >= 0 && k < j); return [ok && i >= 0, ok ? "separado" : "aparece en Próximos"]; });
test("Subir bundle lo mueve entre los que se ven con él", async () => { const s = seed(); await open(s); const ord = () => [...D.querySelectorAll('[aria-label^="Abrir bundle"]')].filter((e) => /^Abrir bundle/.test(name(e))).map(name).join(","); const a = ord(); await tap(/Acciones del bundle Lecturas/); await tap(/^Subir/, 200); const b = ord(); return [a !== b, a === b ? "la portada no cambió" : "cambió"]; });
test("Archivar todo el grupo incluye el subgrupo", async () => { await open(seed()); await tap(/Acciones del grupo Casa/); await tap(/^Archivar/, 200); const s = store(); const ok = s.bundles.find((b) => b.id === 1).archived; return [ok, "bundle del subgrupo archivado=" + ok]; });
test("El buscador encuentra sin tildes", async () => { await open(seed()); setVal(D.querySelector("#global-search"), "rapida"); await sleep(120); const ok = /Sopa de prueba/.test(txt()); return [ok, "halla=" + ok]; });
test("El buscador halla un bundle por su nombre", async () => { await open(seed()); setVal(D.querySelector("#global-search"), "Taller"); await sleep(120); const ok = controls().some((e) => /Abrir bundle Taller/.test(name(e))); return [ok, "halla=" + ok]; });
test("El buscador cuenta todos los resultados", async () => { const s = seed(); for (let i = 0; i < 80; i++) s.notes.push({ ...s.notes[0], id: 100 + i, title: "Serie " + i }); await open(s); setVal(D.querySelector("#global-search"), "Serie"); await sleep(200); const m = /(\d+) (resultado|nota)/.exec(txt()); return [m && m[1] === "80", m && m[0]]; });
test("Recientes no enseña bundles archivados", async () => { await open(seed()); const ok = !/Nota de cuaderno archivado/.test(txt()); return [ok, "oculta=" + ok]; });
test("La portada y el bundle cuentan lo mismo", async () => { await open(seed()); const a = /(\d+) nota/.exec(controls().find((e) => /^Abrir bundle Viaje/.test(name(e))).innerText)[1]; await tap(/^Abrir bundle Viaje/); const b = /(\d+) nota/.exec(txt())[1]; return [a === b, `portada ${a}, bundle ${b}`]; });
test("Filtro sin resultados no dice «vacío»", async () => { await open(seed()); await tap(/^Abrir bundle Taller/); await tap(/^Importante$/); const ok = !/bundle está vacío/i.test(txt()); return [ok, ok ? "dice la verdad" : "dice «Este bundle está vacío»"]; });
test("Tablero: mover de columna conserva las otras etiquetas", async () => { await S["bundle: tablero"][0](); const s = D.querySelector('select[aria-label^="Columna de la nota Lijar"]'); const o = [...s.options].find((x) => /En curso/.test(x.text)); setVal(s, o.value); await sleep(150); const t = note(3).tagIds.slice().sort().join(); return [t === "2,3", "etiquetas=" + t]; });
test("Tablero: se puede arrastrar con el dedo", async () => { await S["bundle: tablero"][0](); const g = D.querySelector('[aria-label^="Arrastrar"]'); return [!!g && W.getComputedStyle(g).touchAction === "none", g ? "asa táctil" : "solo arrastre de ratón"]; });
test("Botón «Mover a» hacia un bundle borrado no pierde la nota", async () => { const s = seed(); s.bundles = s.bundles.filter((b) => b.id !== 4); s.notes = s.notes.filter((n) => n.bundleId !== 4); await goNote("Taller", "Lijar", s); const c = controls().find((e) => /^Mover a/.test(name(e))); if (c) { click(c); await sleep(200); } const ok = store().bundles.some((b) => b.id === note(3).bundleId); return [ok, ok ? "la nota sigue en un bundle" : "la nota queda sin bundle"]; });
test("Importar: los botones de etiqueta apuntan bien", async () => { const s = seed(); const data = JSON.stringify({ app: "atlas", version: 1, ...s, templates: [] }); await open(seed(), "#/ajustes"); const f = D.querySelector('input[type="file"]'); const dt = new W.DataTransfer(); dt.items.add(new W.File([data], "r.json", { type: "application/json" })); f.files = dt.files; f.dispatchEvent(new W.Event("change", { bubbles: true })); await sleep(300); await tap(/^Reemplazar todo/, 300); const n = store(); const t = n.tags.find((x) => x.name === "Por hacer"); const mv = t.actions.find((a) => a.type === "mover"), sw = t.actions.find((a) => a.type === "intercambiar"); const ok = mv && n.bundles.find((b) => b.id === mv.bundleId)?.name === "Lecturas" && n.tags.find((x) => x.id === sw.tagId)?.name === "En curso"; return [!!ok, ok ? "Lecturas y En curso" : "apuntan a otro sitio"]; });
test("Importar un archivo a medias: avisa y no toca nada", async () => { const s = seed(); delete s.notes[0].tagIds; s.notes[1].bundleId = 1; const data = JSON.stringify({ app: "atlas", version: 1, ...s, notes: [{ id: 1, bundleId: 1 }, ...s.notes], templates: null }); await open(seed(), "#/ajustes"); const f = D.querySelector('input[type="file"]'); const dt = new W.DataTransfer(); dt.items.add(new W.File([data], "r.json")); f.files = dt.files; f.dispatchEvent(new W.Event("change", { bubbles: true })); await sleep(300); await tap(/^Reemplazar todo/, 400); const ok = /import|restaur|archivo/i.test(txt()) && !D.querySelector('[role="dialog"]'); return [ok, ok ? "responde" : "el botón no hace nada"]; });
test("Plantilla: sus botones apuntan a sus propias etiquetas", async () => { await open(seed(), "#/ajustes"); await tap(/^Crear bundle/, 300); const s = store(); const b = s.bundles[s.bundles.length - 1]; const t = s.tags.find((x) => x.bundleId === b.id && x.name === "Lunes"); const a = t.actions.find((x) => x.type === "intercambiar"); const ok = !a || s.tags.find((x) => x.id === a.tagId)?.bundleId === b.id; return [ok, ok ? "bien" : "apunta a la etiqueta de otro bundle"]; });
test("Fijar una nota no cambia su hora de edición", async () => { await goNote("Taller", "Lijar"); const a = note(3).updatedAt; await tap(/^Fijar nota/, 200); const ok = note(3).updatedAt === a; return [ok, ok ? "igual" : "cambia la hora"]; });
test("Nota nueva vacía no se queda como basura", async () => { await open(seed()); await tap(/^Abrir bundle Taller/); const a = store().notes.length; await tap(/^Nota nueva/, 250); await tap(/^Volver al bundle|^Taller/, 300); const b = store().notes.length; return [a === b, `antes ${a}, después ${b}`]; });
test("Crear muchas no recorta un renglón de más de 300 letras", async () => { await open(seed()); await tap(/^Abrir bundle Taller/); await tap(/^Crear muchas/); const L = "palabra ".repeat(60).trim(); setVal(D.querySelector("#batch-text"), L + "\nb"); await sleep(40); await tap(/^Crear 2/, 300); const n = store().notes.find((x) => x.id > 12 && (x.title + x.body).startsWith("palabra")); const len = (n.title + " " + n.body).trim().length; return [len >= L.length, `${len} de ${L.length} letras`]; });
test("Rueda del bundle: los 9 formatos que promete el README", async () => { await S["bundle: rueda"][0](); const o = scope().querySelectorAll('[role="menuitem"]').length; return [o === 9, o + " formatos"]; });
test("Rueda: PDF entrega un archivo PDF", async () => { await S["editor: rueda"][0](); const c = [...scope().querySelectorAll('[role="menuitem"]')].find((e) => /PDF/.test(name(e))); click(c); await sleep(700); const d = rec.dl[0]; return [!!d && /\.pdf$/.test(d.name), d ? d.name : "no hay archivo; abre una ventana para imprimir"]; });
test("Exportar todo pasa por el puente de Android", async () => { await open(seed(), "#/ajustes"); await tap(/^Exportar todo/, 300); const d = rec.dl[0]; return [!!d && d.puente, d ? "puente=" + d.puente : "sin descarga"]; });
test("Bandeja: «Quitar acentos» respeta la ñ", async () => { await open(seed(), "#/bandeja", "año árbol"); await tap(/^Quitar acentos/); const v = D.querySelector("#tray-text").value; return [v === "año arbol", v]; });
test("Bandeja: «Tipo frase» en cada renglón", async () => { await open(seed(), "#/bandeja", "uno\ndos"); await tap(/^Tipo frase/); const v = D.querySelector("#tray-text").value; return [v === "Uno\nDos", JSON.stringify(v)]; });
test("Bandeja: «Borrar sola al copiar» sigue puesta al volver", async () => { await open(seed(), "#/bandeja", "x"); await tap(/^Borrar sola/); await tap(/^Avisos/); await tap(/^Bandeja/); const c = controls().find((e) => /^Borrar sola/.test(name(e))); const on = c.checked || c.getAttribute("aria-checked") === "true"; return [on, "puesta=" + on]; });
test("Bandeja: convertir no repite la primera línea", async () => { await open(seed(), "#/bandeja", "Primera\nSegunda"); await tap(/^Abrir la rueda|^Convertir/); const c = [...scope().querySelectorAll('[role="menuitem"]')].find((e) => /TXT/.test(name(e))); click(c); await sleep(300); const t = await (await fetch(rec.dl[0].href)).text(); const n = t.split("Primera").length - 1; return [n === 1, "aparece " + n + " veces"]; });
test("Atrás del teléfono: de la nota al bundle", async () => { await goNote("Taller", "Lijar"); if (W.AtlasBack) { W.AtlasBack(); } else { return [false, "la web no responde al botón atrás; la app se cierra"]; } await sleep(250); const ok = /Nota nueva/.test(txt()); return [ok, "vuelve=" + ok]; });
test("Atrás del teléfono: cierra la ventana abierta", async () => { await S["bundle: ajustes"][0](); if (!W.AtlasBack) return [false, "sin respuesta"]; W.AtlasBack(); await sleep(250); const ok = !D.querySelector('[role="dialog"]') && /Nota nueva/.test(txt()); return [ok, "cierra=" + ok]; });
test("Escape cierra la ventana", async () => { await S["bundle: ajustes"][0](); (D.activeElement || D.body).dispatchEvent(new W.KeyboardEvent("keydown", { key: "Escape", bubbles: true })); await sleep(250); const ok = !D.querySelector('[role="dialog"]'); return [ok, "cierra=" + ok]; });
test("Recargar dentro de una nota vuelve a la nota", async () => { await goNote("Taller", "Lijar"); const l = new Promise((r) => (fr.onload = r)); W.location.reload(); await l; W = fr.contentWindow; D = fr.contentDocument; await sleep(500); const ok = !!D.querySelector("#note-body"); return [ok, "vuelve=" + ok]; });
test("Sin conexión: la primera visita guarda todo lo que la app usa", async () => { const base = APP.replace(/[^/]*$/, ""); for (const r of await navigator.serviceWorker.getRegistrations()) if (r.scope.includes(base)) await r.unregister(); for (const k of await caches.keys()) await caches.delete(k); await open(seed()); await sleep(3500); const h = await (await fetch(base + "index.html", { cache: "no-store" })).text(); const need = [...h.matchAll(/(?:src|href)="\.\/([^"]+)"/g)].map((m) => m[1]); const css = await (await fetch(base + "main.css")).text(); for (const f of need.filter((x) => /fuentes\.css$/.test(x))) { const t = await (await fetch(base + f)).text(); for (const m of t.matchAll(/url\("([^"]+)"\)/g)) need.push(f.replace(/[^/]*$/, "") + m[1]); } const ext = [...new Set([...css.matchAll(/https:\/\/fonts[^"')]+/g)].map(() => "fuente de Google"))]; for (const m of css.matchAll(/url\("?\.\/([^")]+)/g)) need.push(m[1]); const miss = []; for (const f of new Set(need)) if (!(await caches.match(new URL(base + f, location.origin).href, { ignoreSearch: true }))) miss.push(f); miss.push(...ext); return [!miss.length, miss.length ? "faltan: " + miss.join(", ") : "todo en caché (" + new Set(need).size + " archivos)"]; });
async function pruebas() { let ok = 0; const only = q.get("solo"); const L = T.filter(([n]) => !only || new RegExp(only, "i").test(n)); for (const [n, f] of L) { let r; try { r = await f(); } catch (x) { r = [false, "ERROR " + x.message]; } if (r[0]) ok++; log(`${r[0] ? "✓" : "✗"} ${n} — ${r[1]}`); } log(`PRUEBAS ${ok}/${L.length} cumplen`); }
const cv = document.createElement("canvas").getContext("2d", { willReadFrequently: true }); const cc = new Map();
const rgba = (c) => { if (!cc.has(c)) { cv.clearRect(0, 0, 1, 1); cv.fillStyle = "#000"; cv.fillStyle = c; cv.fillRect(0, 0, 1, 1); const d = cv.getImageData(0, 0, 1, 1).data; cc.set(c, [d[0], d[1], d[2], d[3] / 255]); } return cc.get(c); };
const over = (a, b) => [0, 1, 2].map((i) => a[i] * a[3] + b[i] * (1 - a[3])).concat(1);
const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
async function forma() {
  for (const th of ["claro", "oscuro", "oled"]) { let low = 0, tn = 0, small = 0, ct = 0, ovf = 0; const L = new Map();
    for (const [n, [go]] of Object.entries(S)) { const sd = seed; seedTheme = th; try { await go(); } catch { continue; } await sleep(260);
      const w = D.createTreeWalker(scope(), 4); let t; while ((t = w.nextNode())) { const s = t.nodeValue.trim(); const p = t.parentElement; if (!s || !vis(p) || p.closest("option,select,.sr-only,:disabled,style,script")) continue; const r = p.getBoundingClientRect(); if (r.width <= 1) continue; const cs = W.getComputedStyle(p); const chain = []; for (let e = p; e; e = e.parentElement) chain.push(rgba(W.getComputedStyle(e).backgroundColor)); let bg = [255, 255, 255, 1]; if (p.namespaceURI.includes("svg")) { const g = p.closest("svg"); bg = rgba(W.getComputedStyle(g.closest(".app-root")).getPropertyValue("--surface").trim()); } else for (const c of chain.reverse()) bg = over(c, bg); const fg = over(rgba(p.namespaceURI.includes("svg") ? cs.fill : cs.color), bg); const a = lum(fg), b = lum(bg), k = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); const fs = parseFloat(cs.fontSize), big = fs >= 24 || (fs >= 18.66 && +cs.fontWeight >= 700); tn++; if (k < (big ? 3 : 4.5)) { low++; const key = n + ": «" + s.slice(0, 26) + "» " + k.toFixed(1); if (!L.has(key)) L.set(key, 1); } }
      for (const e of controls()) { if (e.tagName === "path" || e.type === "checkbox" || e.type === "radio") continue; ct++; const r = e.getBoundingClientRect(); if (r.height < 40 || r.width < 40) { small++; L.set(n + ": chico " + name(e).slice(0, 40) + " " + Math.round(r.width) + "x" + Math.round(r.height), 1); } }
      const dw = D.documentElement.clientWidth; const bad = [...scope().querySelectorAll("*")].filter((e) => { if (e.closest(".sr-only") || e.namespaceURI.includes("svg")) return false; const r = e.getBoundingClientRect(); if (!r.width || r.right <= dw + 1) return false; for (let p = e.parentElement; p; p = p.parentElement) { const o = W.getComputedStyle(p).overflowX; if (o !== "visible") return p === D.body || p === D.documentElement ? true : false; } return true; }); if (bad.length) { ovf++; L.set(n + ": se sale " + bad[0].tagName + " " + name(bad[0]).slice(0, 30), 1); } }
    log(`FORMA ${th} ${fr.width}px: textos=${tn} bajo-contraste=${low} controles=${ct} menores-de-40px=${small} superficies-con-desborde=${ovf}`); if (q.get("lista")) [...L.keys()].slice(0, 60).forEach((k) => log("   " + k)); }
}
let seedTheme = null; const seed0 = seed; seed = function (x = {}) { const s = seed0(x); if (seedTheme) s.settings.theme = seedTheme; return s; };
(async () => { log(`Arnés · app=${APP} · ${fr.width}px`); if (/todo|pruebas/.test(PART)) await pruebas(); if (/todo|barrido/.test(PART)) await barrido(); if (/todo|forma/.test(PART)) await forma(); if (PART === "sembrar") { localStorage.setItem("atlas.v1", JSON.stringify(seed({ settings: { theme: q.get("tema") || "claro" } }))); sessionStorage.setItem("atlas.tray", TRAY); log("sembrado"); } else localStorage.removeItem("atlas.v1"); fr.src="about:blank"; log("FIN"); })().catch((x) => log("CAYÓ " + x.stack));
