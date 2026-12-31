// Fotos y archivos: viven en IndexedDB, que admite mucho más que los 5 MB de
// localStorage. La nota solo guarda una referencia («atlas-file:clave»).
// Aquí van también las copias internas de los datos (una por día).

export interface FileRow {
  key: string;
  blob: Blob;
  thumb: Blob | null;
  name: string;
  at: number;
}
export interface CopyRow {
  id: string;
  at: number;
  /** dia: automática; migracion, importar y restaurar: justo antes de ese paso. */
  kind: "dia" | "migracion" | "importar" | "restaurar";
  data: string;
}

const PREFIX = "atlas-file:";
export const isRef = (url: string) => url.startsWith(PREFIX);
export const refKey = (url: string) => url.slice(PREFIX.length);
export const refsIn = (text: string) => new Set([...text.matchAll(/atlas-file:([\w-]+)/g)].map((m) => m[1]!));

let opening: Promise<IDBDatabase> | null = null;
function open(): Promise<IDBDatabase> {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open("atlas.archivos", 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore("archivos", { keyPath: "key" });
      r.result.createObjectStore("copias", { keyPath: "id" });
    };
    r.onsuccess = () => {
      const db = r.result;
      // Si el navegador cierra la base, la próxima petición la abre otra vez.
      db.onclose = () => { opening = null; };
      db.onversionchange = () => { db.close(); opening = null; };
      resolve(db);
    };
    r.onerror = () => reject(r.error ?? new Error("sin base"));
    r.onblocked = () => reject(new Error("base ocupada"));
  }).catch((e: unknown) => {
    opening = null;
    throw e;
  });
  return opening;
}

async function run<T>(store: "archivos" | "copias", mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const req = fn(tx.objectStore(store));
    // Se da por escrito cuando la transacción termina, no antes.
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = () => reject(tx.error ?? new Error("no se pudo escribir"));
    tx.onabort = () => reject(tx.error ?? new Error("no se pudo escribir"));
  });
}

// ---------- Archivos ----------

const newKey = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`);

export async function putFile(blob: Blob, name: string, thumb: Blob | null = null, key = newKey(), at = Date.now()): Promise<string> {
  await run("archivos", "readwrite", (s) => s.put({ key, blob, thumb, name, at } satisfies FileRow));
  const back = await getFile(key);
  if (!back || back.blob.size !== blob.size) throw new Error("El archivo no quedó bien guardado.");
  return PREFIX + key;
}
export const getFile = (key: string) => run<FileRow | undefined>("archivos", "readonly", (s) => s.get(key) as IDBRequest<FileRow | undefined>);
export const fileKeys = async () => (await run("archivos", "readonly", (s) => s.getAllKeys())) as string[];

const urls = new Map<string, Promise<string | null>>();
/** Dirección para enseñar un archivo guardado; null si ya no está. */
export function fileUrl(ref: string, thumb = false): Promise<string | null> {
  const id = (thumb ? "t:" : "") + ref;
  let p = urls.get(id);
  if (!p) {
    p = getFile(refKey(ref)).then((f) => (f ? URL.createObjectURL((thumb && f.thumb) || f.blob) : null)).catch(() => null);
    urls.set(id, p);
    void p.then((u) => { if (!u) urls.delete(id); });
  }
  return p;
}

/** Borra lo que ninguna nota, plantilla ni copia nombra desde hace dos días. */
export async function sweepFiles(texts: string[]): Promise<number> {
  const used = new Set<string>();
  for (const t of texts) for (const k of refsIn(t)) used.add(k);
  let gone = 0;
  for (const key of await fileKeys()) {
    if (used.has(key)) continue;
    const f = await getFile(key);
    if (!f || Date.now() - f.at < 2 * 86_400_000) continue;
    await run("archivos", "readwrite", (s) => s.delete(key));
    gone++;
  }
  return gone;
}

// ---------- Copias internas ----------

export const putCopy = async (row: CopyRow) => {
  await run("copias", "readwrite", (s) => s.put(row));
  const back = await getCopy(row.id);
  if (back?.data !== row.data) throw new Error("La copia no quedó igual al original.");
};
export const getCopy = (id: string) => run<CopyRow | undefined>("copias", "readonly", (s) => s.get(id) as IDBRequest<CopyRow | undefined>);
export const dropCopy = (id: string) => run("copias", "readwrite", (s) => s.delete(id));
export const allCopies = async () => (await run<CopyRow[]>("copias", "readonly", (s) => s.getAll() as IDBRequest<CopyRow[]>)).sort((a, b) => b.at - a.at);

// ---------- Conversión ----------

export function dataUrlToBlob(url: string): Blob | null {
  const m = /^data:([^;,]*)((?:;[^;,]*)*),([\s\S]*)$/.exec(url);
  if (!m) return null;
  try {
    const type = m[1] || "text/plain";
    if (!/;base64/i.test(m[2] ?? "")) return new Blob([decodeURIComponent(m[3]!)], { type });
    return new Blob([Uint8Array.from(atob(m[3]!), (c) => c.charCodeAt(0))], { type });
  } catch {
    return null;
  }
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error ?? new Error("ilegible"));
    r.readAsDataURL(blob);
  });
}

export const sameBytes = async (a: Blob, b: Blob) => {
  if (a.size !== b.size) return false;
  const [x, y] = await Promise.all([a.arrayBuffer(), b.arrayBuffer()]);
  const p = new Uint8Array(x), q = new Uint8Array(y);
  return p.every((v, i) => v === q[i]);
};

export type Kind = "imagen" | "video" | "audio" | "archivo" | "enlace";
export function kindOf(mime: string, name = ""): Kind {
  if (/^image\//.test(mime) || /\.(png|jpe?g|gif|webp|avif|bmp|svg|heic)$/i.test(name)) return "imagen";
  if (/^video\//.test(mime) || /\.(mp4|webm|mov|mkv|3gp)$/i.test(name)) return "video";
  if (/^audio\//.test(mime) || /\.(mp3|m4a|ogg|opus|wav|flac|aac)$/i.test(name)) return "audio";
  return "archivo";
}

export function sizeLabel(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  const [n, unit] = bytes < 1_000_000 ? [bytes / 1000, "KB"] : bytes < 1_000_000_000 ? [bytes / 1_000_000, "MB"] : [bytes / 1_000_000_000, "GB"];
  return `${n < 10 ? (Math.round(n * 10) / 10).toLocaleString("es") : Math.round(n)} ${unit}`;
}

function draw(src: CanvasImageSource, w: number, h: number, max: number, q: number): Promise<Blob | null> {
  const k = Math.min(1, max / Math.max(w, h));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(w * k));
  canvas.height = Math.max(1, Math.round(h * k));
  const ctx = canvas.getContext("2d");
  if (!ctx) return Promise.resolve(null);
  // El JPEG no guarda transparencia: sin este fondo, un logo sale en negro.
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(src, 0, 0, canvas.width, canvas.height);
  return new Promise((r) => canvas.toBlob(r, "image/jpeg", q));
}

/** Cualquier imagen legible, en JPEG: los documentos de la rueda lo necesitan. */
export async function toJpeg(blob: Blob, max = 2048, q = 0.85): Promise<Blob | null> {
  try {
    const bmp = await createImageBitmap(blob);
    return await draw(bmp, bmp.width, bmp.height, max, q);
  } catch {
    return null;
  }
}

function videoThumb(blob: Blob): Promise<Blob | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const v = document.createElement("video");
    let ended = false;
    const end = (b: Blob | null) => {
      if (ended) return;
      ended = true;
      clearTimeout(t);
      URL.revokeObjectURL(url);
      resolve(b);
    };
    const t = setTimeout(() => end(null), 4000);
    v.muted = true;
    v.preload = "auto";
    v.onerror = () => end(null);
    v.onloadeddata = () => { v.currentTime = Math.min(0.5, (v.duration || 1) / 2); };
    v.onseeked = () => void draw(v, v.videoWidth, v.videoHeight, 480, 0.75).then(end, () => end(null));
    v.src = url;
  });
}

export interface Stored { url: string; kind: Kind; name: string; size: number }
export const MAX_FILE = 100_000_000;

/** Guarda un archivo elegido o recibido; las fotos se aligeran salvo que se pidan originales. */
export async function storeFile(file: Blob, name: string, original: boolean): Promise<Stored> {
  if (file.size > MAX_FILE) throw new Error(`«${name}» pesa ${sizeLabel(file.size)}; el tope por archivo es de 100 MB.`);
  if (file.size === 0) throw new Error(`«${name}» está vacío.`);
  void navigator.storage?.persist?.().catch(() => false);
  const kind = kindOf(file.type, name);
  let blob: Blob = file, label = name, thumb: Blob | null = null;
  if (kind === "imagen") {
    const still = !/gif|svg/.test(file.type);
    // PNG y similares pequeños se quedan como están, con su transparencia.
    if (!original && still && (file.type === "image/jpeg" || file.size > 1_500_000)) {
      const small = await toJpeg(file);
      if (small && small.size < file.size) {
        blob = small;
        label = name.replace(/\.[^.]+$/, "") + ".jpg";
      }
    }
    thumb = await toJpeg(blob, 480, 0.75);
  } else if (kind === "video") thumb = await videoThumb(file);
  // Se copia: un archivo elegido puede dejar de existir en el teléfono.
  const own = blob === file ? new Blob([await file.arrayBuffer()], { type: file.type || "application/octet-stream" }) : blob;
  try {
    return { url: await putFile(own, label, thumb), kind, name: label, size: own.size };
  } catch {
    const est = await navigator.storage?.estimate?.().catch(() => undefined);
    const left = est?.quota != null && est.usage != null ? est.quota - est.usage : null;
    throw new Error(left != null && left < own.size * 1.2
      ? `«${label}» no cabe: pesa ${sizeLabel(own.size)} y quedan ${sizeLabel(Math.max(0, left))} para Atlas.`
      : `«${label}» no se pudo guardar en este navegador.`);
  }
}
