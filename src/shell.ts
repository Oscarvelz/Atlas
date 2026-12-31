// Lo que la carcasa de Android sabe hacer y una página web no. Cada carcasa
// dice con caps() qué sabe: en el navegador, o con una carcasa vieja, la lista
// está vacía y la web no enseña esos botones.
import { native } from "./nav";

export type Cap = "avisos" | "widgets" | "atajos" | "compartir" | "recibir" | "bloqueo" | "copias" | "enlaces" | "camara" | "abrir";

let known: Set<string> | null = null;
export function can(cap: Cap): boolean {
  if (!known) {
    try {
      known = new Set((native()?.caps?.() ?? "").split(","));
    } catch {
      known = new Set();
    }
  }
  return known.has(cap);
}

export interface ShellStatus {
  /** Permiso para enseñar avisos. */
  notifications: boolean;
  /** El teléfono deja dar la hora exacta. */
  exact: boolean;
  /** El ahorro de batería no frena a Atlas. */
  battery: boolean;
  lock: boolean;
  /** El teléfono tiene huella, cara, PIN o patrón. */
  canLock: boolean;
  widgets: number;
  lastBackup: number;
  backups: number;
}
export function shellStatus(): ShellStatus | null {
  try {
    const raw = native()?.status?.();
    return raw ? (JSON.parse(raw) as ShellStatus) : null;
  } catch {
    return null;
  }
}

/** Entrega un archivo por trozos: uno grande no cabe en una sola llamada. */
export async function sendFile(blob: Blob, name: string, use: "compartir" | "copia" | "abrir"): Promise<boolean> {
  const n = native();
  if (!n?.fileStart || !n.fileChunk || !n.fileEnd) return false;
  const id = n.fileStart(name, blob.type || "application/octet-stream", use);
  if (!id) return false;
  const STEP = 768 * 1024;
  for (let at = 0; at < blob.size; at += STEP) {
    const bytes = new Uint8Array(await blob.slice(at, at + STEP).arrayBuffer());
    let s = "";
    for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
    if (!n.fileChunk(id, btoa(s))) return false;
  }
  return n.fileEnd(id);
}

export interface Incoming { text: string; subject: string; files: File[] }
interface RawShare { text: string; subject: string; files: { id: string; name: string; mime: string; size: number }[] }

function readShared(f: RawShare["files"][number]): File {
  const parts: BlobPart[] = [];
  const STEP = 768 * 1024;
  for (let at = 0; at < f.size; at += STEP) parts.push(Uint8Array.from(atob(native()!.readShared!(f.id, at, STEP)), (c) => c.charCodeAt(0)));
  return new File(parts, f.name, { type: f.mime });
}

// La web instalada desde el navegador recibe por el service worker, que deja
// lo compartido en esta base aparte.
function fromWorker(): Promise<Incoming[]> {
  return new Promise((resolve) => {
    if (!("indexedDB" in window)) return resolve([]);
    const r = indexedDB.open("atlas.compartido", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("items", { autoIncrement: true });
    r.onerror = () => resolve([]);
    r.onsuccess = () => {
      const db = r.result;
      const tx = db.transaction("items", "readwrite");
      const all = tx.objectStore("items").getAll() as IDBRequest<Incoming[]>;
      all.onsuccess = () => tx.objectStore("items").clear();
      tx.oncomplete = () => { db.close(); resolve(all.result); };
      tx.onerror = tx.onabort = () => { db.close(); resolve([]); };
    };
  });
}

/** Lo que otras apps mandaron a Atlas y nadie ha guardado todavía. */
export async function takeIncoming(): Promise<Incoming | null> {
  const items: Incoming[] = [];
  if (can("recibir")) {
    try {
      const raw = JSON.parse(native()?.takeShared?.() || "[]") as RawShare[];
      for (const r of raw) items.push({ text: r.text, subject: r.subject, files: r.files.map(readShared) });
      native()?.dropShared?.();
    } catch {
      // Algo ilegible que llegó de otra app: no detiene a Atlas.
    }
  } else items.push(...(await fromWorker()));
  if (items.length === 0) return null;
  return {
    text: items.map((i) => i.text).filter(Boolean).join("\n\n"),
    subject: items.map((i) => i.subject).find(Boolean) ?? "",
    files: items.flatMap((i) => i.files),
  };
}

export const canShare = () => can("compartir") || typeof navigator.share === "function";
/** Manda texto y archivos a otra app. false: la persona lo dejó sin mandar. */
export async function shareOut(title: string, text: string, files: File[]): Promise<boolean> {
  if (can("compartir")) {
    for (const f of files) if (!(await sendFile(f, f.name, "compartir"))) throw new Error("No se pudo preparar un archivo.");
    native()?.share?.(title, text);
    return true;
  }
  const data: ShareData = { title, text, ...(files.length > 0 && navigator.canShare?.({ files }) ? { files } : {}) };
  try {
    await navigator.share(data);
    return true;
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") return false;
    throw new Error("No se pudo abrir el menú de compartir.");
  }
}

export interface LinkInfo { title: string; text: string; site: string; image: string }
let linkSeq = 0;
const waiting = new Map<string, (v: LinkInfo | null) => void>();
/** Pide a la propia página su título y su imagen, sin pasar por terceros. */
export function linkInfo(url: string): Promise<LinkInfo | null> {
  if (!can("enlaces")) return Promise.resolve(null);
  return new Promise((resolve) => {
    const id = `l${++linkSeq}`;
    waiting.set(id, resolve);
    setTimeout(() => { if (waiting.delete(id)) resolve(null); }, 15_000);
    native()?.linkInfo?.(id, url);
  });
}
(window as unknown as { AtlasLink?: (id: string, info: LinkInfo | null) => void }).AtlasLink = (id, info) => {
  waiting.get(id)?.(info);
  waiting.delete(id);
};
