// Atlas (edición GitHub/PWA): capa de datos local.
// Misma interfaz y mismas formas de datos que la edición de Muse,
// pero todo vive en el dispositivo: el texto en localStorage (clave atlas.v1)
// y las fotos y archivos en IndexedDB (src/files.ts). Sin servidor, sin cuenta.

import { blobToDataUrl, dataUrlToBlob, dropCopy, getCopy, getFile, isRef, kindOf, putCopy, putFile, refKey, refsIn, sameBytes, allCopies, sweepFiles, toJpeg, type CopyRow } from "./files";
import { makeZip, readZip } from "./zip";

export interface TagAction {
  type: "archivar" | "mover" | "intercambiar" | "completar";
  bundleId?: number | null;
  tagId?: number | null;
  /** Solo en «mover»: con qué etiquetas llega la nota. Sin nada, solo las globales. */
  tags?: "elegir" | "fijas";
  tagIds?: number[];
  /** Solo en «intercambiar»: además archiva la nota. */
  archive?: boolean;
  /** Solo dentro de plantillas: el nombre sobrevive aunque cambien los ids. */
  tagName?: string | null;
}

export interface TagDto {
  id: number;
  bundleId: number | null;
  name: string;
  color: string;
  position: number;
  isTask: boolean;
  actions: TagAction[];
}

export interface BundleDto {
  id: number;
  name: string;
  icon: string;
  color: string;
  description: string;
  groupId: number | null;
  archived: boolean;
  isExample: boolean;
  position: number;
  viewMode: string;
  sortMode: string;
  remindersFirst: boolean;
  groupByTag: boolean;
  completedLast: boolean;
  coloredNotes: boolean;
  compactTags: boolean;
  rankNumbers: boolean;
  showTimestamps: boolean;
  hideEmptyBacklog: boolean;
  hideColumnHeaders: boolean;
  openInReading: boolean;
  /** Renglones de texto que enseña cada tarjeta. */
  previewLines: number;
  /** Miniaturas que enseña cada tarjeta. */
  previewFiles: number;
  showCreated: boolean;
  /** Fondo de la nota según su primera etiqueta: no, suave o vivo. */
  tagTint: string;
  hideTintTag: boolean;
  defaultTagIds: number[];
  /** Etiquetas globales a la vista aquí; null, todas. */
  globalTagIds: number[] | null;
  itemOne: string;
  itemMany: string;
  board: boolean;
  /** Etiquetas que son columna, en orden; null, todas las propias. */
  boardColumns: number[] | null;
  boardAll: boolean;
  backlogName: string;
  boardMove: string;
  createdAt: string;
  updatedAt: string;
}

export interface AttachmentDto {
  id: number;
  /** Web (https:), guardado (atlas-file:) o, en datos viejos, data:. */
  url: string;
  kind: string;
  name?: string;
  size?: number;
  /** Vista previa de un enlace. */
  site?: string;
  text?: string;
  image?: string;
}

/** Un recordatorio de la nota además del más próximo. */
export interface ReminderDto {
  at: number;
  repeat: string;
  days: number[];
  level: string;
}

export interface NoteDto {
  id: number;
  bundleId: number;
  title: string;
  body: string;
  pinned: boolean;
  archived: boolean;
  trashed: boolean;
  /** Cuándo llegó a la papelera; las notas guardadas antes de 1.5.0 no lo traen. */
  trashedAt?: string | null;
  completed: boolean;
  color: string | null;
  position: number;
  reminderAt: number | null;
  reminderRepeat: string;
  reminderPersistent: boolean;
  /** Semanal: días 0 a 6, domingo primero. Mensual: días 1 a 31. Vacío: el de la fecha. */
  reminderDays: number[];
  reminderLevel: string;
  /** Los que siguen al más próximo, en orden. */
  moreReminders: ReminderDto[];
  createdAt: string;
  updatedAt: string;
  tagIds: number[];
  attachments: AttachmentDto[];
}

export interface GroupDto {
  id: number;
  name: string;
  position: number;
  parentId: number | null;
  icon?: string;
  collapsed?: boolean;
}

export interface TemplateDto {
  id: number;
  name: string;
  createdAt: string;
}

export interface StateDto {
  groups: GroupDto[];
  bundles: BundleDto[];
  tags: TagDto[];
  notes: NoteDto[];
  templates: TemplateDto[];
  settings: Record<string, string>;
}

interface TemplateRow extends TemplateDto {
  payload: string;
}

interface Store {
  groups: GroupDto[];
  bundles: BundleDto[];
  tags: TagDto[];
  notes: NoteDto[];
  templates: TemplateRow[];
  settings: Record<string, string>;
  seq: { group: number; bundle: number; tag: number; note: number; attachment: number; template: number };
  seeded: boolean;
}

const KEY = "atlas.v1";

function emptyStore(): Store {
  return {
    groups: [],
    bundles: [],
    tags: [],
    notes: [],
    templates: [],
    settings: {},
    seq: { group: 0, bundle: 0, tag: 0, note: 0, attachment: 0, template: 0 },
    seeded: false,
  };
}

const RESCUE_KEY = "atlas.v1.rescate";
/** Tope que dan los navegadores a cada sitio, contado en letras. */
const STORAGE_LIMIT = 5_200_000;

export interface StorageStatus {
  /** false: el último cambio está solo en pantalla, no en el dispositivo. */
  saved: boolean;
  /** Hay una copia de datos que no se pudieron leer. */
  rescued: boolean;
  /** Este navegador no deja guardar archivos: solo caben fotos pequeñas. */
  noFiles: boolean;
}

// Mientras el dispositivo no acepte guardar, la verdad vive aquí: así lo
// último que se escribió no desaparece al cambiar de pantalla.
let unsaved: Store | null = null;
let blocked = false;
const status: StorageStatus = { saved: true, rescued: false, noFiles: false };
const listeners = new Set<() => void>();
const changeListeners = new Set<() => void>();
let snapshot: StorageStatus = { ...status };

function setStatus(patch: Partial<StorageStatus>): void {
  if ((Object.keys(patch) as (keyof StorageStatus)[]).every((k) => status[k] === patch[k])) return;
  Object.assign(status, patch);
  snapshot = { ...status };
  for (const l of listeners) l();
}

export const storage = {
  subscribe(l: () => void): () => void {
    listeners.add(l);
    return () => listeners.delete(l);
  },
  get: (): StorageStatus => snapshot,
  /** Avisa después de cada cambio de datos (para retirar un «Deshacer» viejo). */
  onChange(l: () => void): () => void {
    changeListeners.add(l);
    return () => changeListeners.delete(l);
  },
  usage(): { used: number; limit: number } {
    let used = 0;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i) ?? "";
        if (k.startsWith("atlas.")) used += k.length + (localStorage.getItem(k) ?? "").length;
      }
    } catch {
      // Almacenamiento bloqueado: no hay nada que medir.
    }
    return { used, limit: STORAGE_LIMIT };
  },
  rescueCopy: (): string | null => {
    try {
      return localStorage.getItem(RESCUE_KEY);
    } catch {
      return null;
    }
  },
  dropRescue(): void {
    try {
      localStorage.removeItem(RESCUE_KEY);
    } catch {
      return;
    }
    setStatus({ rescued: false });
  },
};

// ---------- Deshacer ----------

export interface UndoPoint {
  before: string;
  after: string;
}
let lastChange: UndoPoint | null = null;

function str(v: unknown, fallback = ""): string {
  return typeof v === "string" ? v : fallback;
}
function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}
function list<T>(v: unknown): T[] {
  return Array.isArray(v) ? v.filter((x) => x != null && typeof x === "object") : [];
}

const NEW_BUNDLE = {
  icon: "NotebookPen", color: "#b6491f", description: "", groupId: null as number | null,
  archived: false, isExample: false, viewMode: "tarjetas", sortMode: "manual",
  remindersFirst: false, groupByTag: false, completedLast: false, coloredNotes: false,
  compactTags: false, rankNumbers: false, showTimestamps: false, hideEmptyBacklog: false,
  hideColumnHeaders: false, openInReading: false, previewLines: 3, previewFiles: 1, showCreated: false,
  tagTint: "no", hideTintTag: false, defaultTagIds: [] as number[], globalTagIds: null as number[] | null,
  itemOne: "", itemMany: "", board: false, boardColumns: null as number[] | null, boardAll: false, backlogName: "",
  boardMove: "ambas",
};
const NEW_NOTE = {
  title: "", body: "", pinned: false, archived: false, trashed: false, completed: false, color: null as string | null,
  reminderAt: null as number | null, reminderRepeat: "ninguna", reminderPersistent: false, reminderDays: [] as number[],
  reminderLevel: "normal", moreReminders: [] as ReminderDto[], tagIds: [] as number[], attachments: [] as AttachmentDto[],
};
/** Lo que una plantilla guarda de la vista de su bundle. */
const VIEW_KEYS = [
  "viewMode", "sortMode", "remindersFirst", "groupByTag", "completedLast", "coloredNotes", "compactTags", "rankNumbers",
  "showTimestamps", "hideEmptyBacklog", "hideColumnHeaders", "openInReading", "previewLines", "previewFiles", "showCreated",
  "tagTint", "hideTintTag", "itemOne", "itemMany", "board", "boardAll", "backlogName", "boardMove",
] as const;
const ids = (v: unknown): number[] => (Array.isArray(v) ? v.filter((x): x is number => typeof x === "number") : []);

function cleanNote(n: Partial<NoteDto> & { id: number; bundleId: number }, t: string): NoteDto {
  return {
    ...n,
    id: n.id, bundleId: n.bundleId, title: str(n.title), body: str(n.body),
    pinned: Boolean(n.pinned), archived: Boolean(n.archived), trashed: Boolean(n.trashed),
    completed: Boolean(n.completed), color: typeof n.color === "string" ? n.color : null,
    position: num(n.position) ?? 0, reminderAt: num(n.reminderAt),
    reminderRepeat: str(n.reminderRepeat, "ninguna"), reminderPersistent: Boolean(n.reminderPersistent),
    reminderDays: ids(n.reminderDays), reminderLevel: str(n.reminderLevel, "normal"),
    moreReminders: list<ReminderDto>(n.moreReminders).filter((r) => num(r.at) != null)
      .map((r) => ({ at: r.at, repeat: str(r.repeat, "ninguna"), days: ids(r.days), level: str(r.level, "normal") })),
    createdAt: str(n.createdAt, t), updatedAt: str(n.updatedAt, t),
    tagIds: Array.isArray(n.tagIds) ? n.tagIds.filter((x) => typeof x === "number") : [],
    attachments: list<AttachmentDto>(n.attachments).filter((a) => typeof a.url === "string"),
  };
}

function cleanTag(t: Partial<TagDto> & { id: number }): TagDto {
  return {
    id: t.id, bundleId: num(t.bundleId), name: str(t.name, "Etiqueta"), color: str(t.color, "#5f7a5a"),
    position: num(t.position) ?? 0, isTask: Boolean(t.isTask), actions: list<TagAction>(t.actions),
  };
}

function cleanBundle(b: Partial<BundleDto> & { id: number }, t: string): BundleDto {
  return {
    ...NEW_BUNDLE, ...b, id: b.id, name: str(b.name, "Sin nombre"), description: str(b.description),
    defaultTagIds: ids(b.defaultTagIds), globalTagIds: Array.isArray(b.globalTagIds) ? ids(b.globalTagIds) : null,
    boardColumns: Array.isArray(b.boardColumns) ? ids(b.boardColumns) : null,
    previewLines: num(b.previewLines) ?? NEW_BUNDLE.previewLines, previewFiles: num(b.previewFiles) ?? NEW_BUNDLE.previewFiles,
    position: num(b.position) ?? 0, createdAt: str(b.createdAt, t), updatedAt: str(b.updatedAt, t),
  };
}

/** Dos filas con el mismo número: la segunda recibe uno nuevo en vez de perderse. */
function unique<T extends { id: number }>(rows: T[]): T[] {
  let top = rows.reduce((m, r) => Math.max(m, num(r.id) ?? 0), 0);
  const seen = new Set<number>();
  return rows.map((r) => {
    const id = num(r.id) != null && !seen.has(r.id) ? r.id : ++top;
    seen.add(id);
    return id === r.id ? r : { ...r, id };
  });
}

// La bandeja vive en la sesión, pero también viaja en el respaldo.
const TRAY_KEYS = ["atlas.tray", "atlas.tray.past", "atlas.tray.auto"];
function trayData(): Record<string, string> {
  try {
    return Object.fromEntries(TRAY_KEYS.flatMap((k) => { const v = sessionStorage.getItem(k); return v ? [[k, v]] : []; }));
  } catch {
    return {};
  }
}
function putTray(v: unknown): void {
  if (!v || typeof v !== "object") return;
  try {
    for (const k of TRAY_KEYS) {
      const x = (v as Record<string, unknown>)[k];
      if (typeof x === "string") sessionStorage.setItem(k, x);
      else sessionStorage.removeItem(k);
    }
  } catch {
    // Sin almacenamiento de sesión no hay bandeja que reponer.
  }
}

/** Completa campos que falten y rescata notas que quedaron sin bundle. */
function normalize(raw: Store): Store {
  const base = emptyStore();
  const t = nowIso();
  const s: Store = {
    groups: list<GroupDto>(raw.groups),
    bundles: list<BundleDto>(raw.bundles).filter((b) => num(b.id) != null).map((b) => cleanBundle(b, t)),
    tags: list<TagDto>(raw.tags).filter((x) => num(x.id) != null).map(cleanTag),
    notes: list<NoteDto>(raw.notes).filter((n) => num(n.id) != null).map((n) => cleanNote(n, t)),
    templates: list<TemplateRow>(raw.templates),
    settings: raw.settings && typeof raw.settings === "object" ? raw.settings : {},
    seq: { ...base.seq, ...(raw.seq ?? {}) },
    seeded: Boolean(raw.seeded),
  };
  const top = (items: { id: number }[], n: number) => items.reduce((m, x) => Math.max(m, x.id), n || 0);
  s.seq.group = top(s.groups, s.seq.group);
  s.seq.bundle = top(s.bundles, s.seq.bundle);
  s.seq.tag = top(s.tags, s.seq.tag);
  s.seq.note = top(s.notes, s.seq.note);
  s.seq.template = top(s.templates, s.seq.template);
  s.seq.attachment = s.notes.reduce((m, n) => top(n.attachments, m), s.seq.attachment || 0);
  const alive = new Set(s.bundles.map((b) => b.id));
  const lost = s.notes.filter((n) => !alive.has(n.bundleId));
  if (lost.length > 0) {
    const id = ++s.seq.bundle;
    s.bundles.push({
      ...NEW_BUNDLE, id, name: "Recuperadas", icon: "Folder", color: "#546e7a",
      description: "Notas que estaban en un bundle que ya no existe.",
      position: nextPos(s.bundles), createdAt: t, updatedAt: t,
    });
    for (const n of lost) n.bundleId = id;
  }
  return s;
}

function load(): Store {
  if (unsaved) return structuredClone(unsaved);
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(KEY);
    if (localStorage.getItem(RESCUE_KEY) != null) setStatus({ rescued: true });
  } catch {
    return emptyStore();
  }
  if (!raw) return emptyStore();
  try {
    const parsed = JSON.parse(raw) as Store;
    if (parsed && Array.isArray(parsed.bundles)) return normalize(parsed);
  } catch {
    // Ilegible: abajo se aparta una copia antes de escribir nada encima.
  }
  try {
    const prev = localStorage.getItem(RESCUE_KEY);
    if (prev != null && prev !== raw) localStorage.setItem(`${RESCUE_KEY}.${Date.now()}`, prev);
    localStorage.setItem(RESCUE_KEY, raw);
    setStatus({ rescued: true });
  } catch {
    // Sin sitio para la copia: mejor no guardar que pisar los datos.
    blocked = true;
  }
  return emptyStore();
}

function save(store: Store): boolean {
  const data = JSON.stringify(store);
  try {
    if (blocked) throw new Error("bloqueado");
    const before = unsaved ? null : localStorage.getItem(KEY);
    localStorage.setItem(KEY, data);
    lastChange = before != null ? { before, after: data } : null;
    unsaved = null;
    setStatus({ saved: true });
    return true;
  } catch {
    unsaved = store;
    lastChange = null;
    setStatus({ saved: false });
    return false;
  }
}

function nowIso(): string {
  return new Date().toISOString();
}

function nextPos(items: { position: number }[]): number {
  return items.reduce((m, r) => Math.max(m, r.position), 0) + 1;
}

function toState(store: Store): StateDto {
  const byPos = <T extends { position: number; id: number }>(a: T, b: T) =>
    a.position - b.position || a.id - b.id;
  return structuredClone({
    groups: [...store.groups].sort(byPos),
    bundles: [...store.bundles].sort(byPos),
    tags: [...store.tags].sort(byPos),
    notes: [...store.notes].sort(byPos),
    templates: store.templates
      .map((t) => ({ id: t.id, name: t.name, createdAt: t.createdAt }))
      .sort((a, b) => a.id - b.id),
    settings: { ...store.settings },
  });
}

function seed(store: Store): void {
  const t = nowIso();
  const recetas: BundleDto = {
    ...NEW_BUNDLE, id: ++store.seq.bundle, name: "Recetas", icon: "ChefHat",
    description: "Bundle de ejemplo: tus recetas guardadas.", isExample: true, position: 1, createdAt: t, updatedAt: t,
  };
  const porVer: BundleDto = {
    ...recetas, id: ++store.seq.bundle, name: "Por ver", icon: "Clapperboard",
    color: "#5f7a5a", description: "Bundle de ejemplo: películas y series pendientes.",
    position: 2,
  };
  store.bundles.push(recetas, porVer);
  const tagRapida: TagDto = {
    id: ++store.seq.tag, bundleId: recetas.id, name: "Rápida", color: "#c98a2d",
    position: 1, isTask: false, actions: [],
  };
  const tagPendiente: TagDto = {
    id: ++store.seq.tag, bundleId: porVer.id, name: "Pendiente", color: "#7a5fa0",
    position: 1, isTask: true, actions: [],
  };
  store.tags.push(tagRapida, tagPendiente);
  const mk = (bundleId: number, title: string, body: string, position: number, tagIds: number[]): NoteDto => ({
    ...NEW_NOTE, id: ++store.seq.note, bundleId, title, body, position, createdAt: t, updatedAt: t, tagIds,
  });
  store.notes.push(
    mk(recetas.id, "Arroz con pollo", "## Ingredientes\n\n- 2 tazas de arroz\n- 4 piezas de pollo\n- 1 cebolla y 2 dientes de ajo\n- Caldo, sal y comino\n\n## Pasos\n\n1. Sofríe el pollo hasta dorarlo.\n2. Añade la cebolla y el ajo.\n3. Echa el arroz y el caldo, tapa y cocina a fuego bajo 20 minutos.", 1, []),
    mk(recetas.id, "Agua de jamaica", "Hierve una taza de flor de jamaica en un litro de agua por 10 minutos. Cuela, endulza al gusto y sirve bien fría.", 2, [tagRapida.id]),
    mk(porVer.id, "Películas para el fin de semana", "Marca cada una como completa cuando la veas:\n\n- [ ] La primera de la lista\n- [ ] Esa que te recomendaron\n- [ ] El clásico pendiente", 1, [tagPendiente.id]),
    mk(porVer.id, "Cómo usar este bundle", "Este bundle es de ejemplo y puedes borrarlo cuando quieras. La etiqueta **Pendiente** es una etiqueta de tarea: las notas que la llevan se pueden marcar completas.", 2, [tagPendiente.id]),
  );
  store.seeded = true;
}

/** Ids de un grupo y de todo lo que cuelga de él. */
function groupTree(s: Store, id: number): Set<number> {
  const ids = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const g of s.groups) {
      if (g.parentId != null && ids.has(g.parentId) && !ids.has(g.id)) {
        ids.add(g.id);
        grew = true;
      }
    }
  }
  return ids;
}

/** Una etiqueta borrada tampoco queda en los ajustes que la nombraban. */
function forgetTags(s: Store, gone: Set<number>): void {
  const keep = (l: number[]) => l.filter((id) => !gone.has(id));
  for (const b of s.bundles) {
    b.defaultTagIds = keep(b.defaultTagIds);
    if (b.globalTagIds) b.globalTagIds = keep(b.globalTagIds);
    if (b.boardColumns) b.boardColumns = keep(b.boardColumns);
  }
  for (const t of s.tags) for (const a of t.actions) if (a.tagIds) a.tagIds = keep(a.tagIds);
}

/** Pone un subconjunto en el orden pedido sin mover de sitio a los demás. */
function reorder(items: { id: number; position: number }[], ids: number[]): void {
  const sorted = [...items].sort((a, b) => a.position - b.position || a.id - b.id);
  const byId = new Map(items.map((x) => [x.id, x]));
  const moved = ids.map((id) => byId.get(id)).filter((x) => x != null);
  const set = new Set(moved.map((x) => x.id));
  let k = 0;
  sorted.map((x) => (set.has(x.id) ? moved[k++]! : x)).forEach((x, i) => {
    x.position = i + 1;
  });
}

/** Próxima fecha de un aviso que se repite, siempre después de ahora. */
export function nextReminder(at: number, repeat: string, now = Date.now(), days: number[] = []): number {
  const base = new Date(at);
  const lastDay = (d: Date) => new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  if (days.length > 0 && (repeat === "semanal" || repeat === "mensual")) {
    // Con días elegidos se recorre el calendario día a día.
    const from = new Date(Math.max(at, now));
    for (let k = 0; k < 64; k++) {
      const d = new Date(from.getFullYear(), from.getMonth(), from.getDate() + k, base.getHours(), base.getMinutes());
      const hit = repeat === "semanal" ? days.includes(d.getDay()) : days.some((x) => Math.min(x, lastDay(d)) === d.getDate());
      if (hit && d.getTime() > now && d.getTime() > at) return d.getTime();
    }
  }
  for (let k = 1; k < 5000; k++) {
    const d = new Date(at);
    if (repeat === "diaria") d.setDate(base.getDate() + k);
    else if (repeat === "semanal") d.setDate(base.getDate() + 7 * k);
    else {
      // Un 31 en un mes de 30 cae en su último día, no en el mes siguiente.
      d.setDate(1);
      d.setMonth(base.getMonth() + (repeat === "anual" ? 12 * k : k));
      d.setDate(Math.min(base.getDate(), lastDay(d)));
    }
    if (d.getTime() > now) return d.getTime();
  }
  return now + 86_400_000;
}

type Reminded = Pick<NoteDto, "reminderAt" | "reminderRepeat" | "reminderDays" | "reminderLevel" | "moreReminders">;
/** Todos los recordatorios con fecha de una nota, el más próximo primero. */
export function remindersOf(n: Reminded): ReminderDto[] {
  if (n.reminderAt == null) return [];
  return [{ at: n.reminderAt, repeat: n.reminderRepeat, days: n.reminderDays, level: n.reminderLevel }, ...n.moreReminders];
}
function setReminders(n: Reminded, all: ReminderDto[]): void {
  const [first, ...rest] = all.slice().sort((a, b) => a.at - b.at);
  n.reminderAt = first?.at ?? null;
  n.reminderRepeat = first?.repeat ?? "ninguna";
  n.reminderDays = first?.days ?? [];
  n.reminderLevel = first?.level ?? "normal";
  n.moreReminders = rest;
}

/**
 * Marca una nota como hecha. Si le queda algún aviso que se repite o que
 * todavía no llega, la nota sigue abierta y pasa a esa fecha.
 */
function finish(n: NoteDto, now = Date.now()): number | undefined {
  const all = remindersOf(n);
  const left = all.flatMap((r, i) =>
    r.repeat !== "ninguna" ? [{ ...r, at: i === 0 || r.at <= now ? nextReminder(r.at, r.repeat, now, r.days) : r.at }]
      : i > 0 && r.at > now && all[0]!.at <= now ? [r] : []);
  if (left.length === 0) {
    n.completed = true;
    return undefined;
  }
  setReminders(n, left);
  n.completed = false;
  return n.reminderAt ?? undefined;
}

type Ok = { ok: true };
const OK: Ok = { ok: true };

function mutate<T>(fn: (store: Store) => T): Promise<T> {
  try {
    const store = load();
    const result = fn(store);
    save(store);
    for (const l of changeListeners) l();
    return Promise.resolve(result);
  } catch (e) {
    return Promise.reject(e);
  }
}

function portable(tags: TagDto[], actions: TagAction[]): TagAction[] {
  return actions.map((a) =>
    a.type === "intercambiar" ? { ...a, tagName: tags.find((t) => t.id === a.tagId)?.name ?? null } : a,
  );
}

/** Los botones de una etiqueta guardan ids: aquí se traducen a los de ahora. */
function translate(actions: TagAction[], bundleOf: (id: number) => number | undefined, tagOf: (id: number, a: TagAction) => number | undefined): TagAction[] {
  return actions.flatMap((a): TagAction[] => {
    if (a.type === "archivar" || a.type === "completar") return [{ type: a.type }];
    if (a.type === "mover") {
      const id = a.bundleId != null ? bundleOf(a.bundleId) : undefined;
      if (id == null) return [];
      return [{ type: "mover", bundleId: id, ...(a.tags ? { tags: a.tags, tagIds: (a.tagIds ?? []).map((x) => tagOf(x, {} as TagAction)).filter((x) => x != null) } : {}) }];
    }
    const id = tagOf(a.tagId ?? -1, a);
    return id != null ? [{ type: "intercambiar", tagId: id, ...(a.archive ? { archive: true } : {}) }] : [];
  });
}

/** Etiquetas que una nota conserva al llegar a otro bundle. */
function arriving(s: Store, tagIds: number[], target: number, extra?: number[]): number[] {
  const fits = (id: number) => { const t = s.tags.find((x) => x.id === id); return t != null && (t.bundleId === null || t.bundleId === target); };
  return [...new Set([...tagIds.filter((id) => s.tags.find((t) => t.id === id)?.bundleId === null), ...(extra ?? [])].filter(fits))];
}

export const api = {
  /** Punto al que volver justo después de un cambio. */
  lastChange: (): UndoPoint | null => lastChange,

  /** Vuelve al punto si nadie cambió nada después. */
  undo(point: UndoPoint): Promise<{ ok: boolean }> {
    if (unsaved || localStorage.getItem(KEY) !== point.after) return Promise.resolve({ ok: false });
    try {
      localStorage.setItem(KEY, point.before);
    } catch {
      return Promise.resolve({ ok: false });
    }
    lastChange = null;
    return Promise.resolve({ ok: true });
  },

  getState(_args: Record<string, never>): Promise<StateDto> {
    const store = load();
    if (!store.seeded && store.bundles.length === 0) {
      seed(store);
      save(store);
    }
    return Promise.resolve(toState(store));
  },

  saveSetting(args: { key: string; value: string }): Promise<Ok> {
    return mutate((s) => {
      s.settings[args.key] = args.value;
      return OK;
    });
  },

  // ---------- Groups ----------
  createGroup(args: { name: string; parentId?: number | null }): Promise<{ id: number }> {
    return mutate((s) => {
      const id = ++s.seq.group;
      const parentId =
        args.parentId != null && s.groups.some((g) => g.id === args.parentId)
          ? args.parentId
          : null;
      s.groups.push({ id, name: args.name, position: nextPos(s.groups), parentId });
      return { id };
    });
  },

  updateGroup(args: { id: number; name?: string; icon?: string; collapsed?: boolean; parentId?: number | null }): Promise<Ok> {
    return mutate((s) => {
      const { id, ...patch } = args;
      const g = s.groups.find((x) => x.id === id);
      // Un grupo no puede quedar dentro de sí mismo.
      if (patch.parentId != null && groupTree(s, id).has(patch.parentId)) delete patch.parentId;
      if (g) Object.assign(g, patch);
      return OK;
    });
  },

  reorderGroups(args: { ids: number[] }): Promise<Ok> {
    return mutate((s) => {
      reorder(s.groups, args.ids);
      return OK;
    });
  },

  deleteGroup(args: { id: number }): Promise<Ok> {
    return mutate((s) => {
      const group = s.groups.find((x) => x.id === args.id);
      const parentId = group?.parentId ?? null;
      for (const b of s.bundles) if (b.groupId === args.id) b.groupId = null;
      // Los subgrupos suben un nivel, como en la app original: nada se pierde.
      for (const g of s.groups) if (g.parentId === args.id) g.parentId = parentId;
      s.groups = s.groups.filter((x) => x.id !== args.id);
      return OK;
    });
  },

  archiveGroup(args: { id: number }): Promise<Ok> {
    return mutate((s) => {
      const ids = groupTree(s, args.id);
      for (const b of s.bundles) if (b.groupId != null && ids.has(b.groupId)) b.archived = true;
      return OK;
    });
  },

  unarchiveGroup(args: { id: number }): Promise<Ok> {
    return mutate((s) => {
      const ids = groupTree(s, args.id);
      for (const b of s.bundles) if (b.groupId != null && ids.has(b.groupId)) b.archived = false;
      return OK;
    });
  },

  // ---------- Bundles ----------
  createBundle(args: {
    name: string; icon?: string; color?: string; description?: string; groupId?: number | null;
  }): Promise<{ id: number }> {
    return mutate((s) => {
      const id = ++s.seq.bundle;
      const t = nowIso();
      s.bundles.push({
        ...structuredClone(NEW_BUNDLE), id, name: args.name, icon: args.icon ?? NEW_BUNDLE.icon, color: args.color ?? NEW_BUNDLE.color,
        description: args.description ?? "", groupId: args.groupId ?? null, position: nextPos(s.bundles), createdAt: t, updatedAt: t,
      });
      return { id };
    });
  },

  updateBundle(args: { id: number } & Partial<Omit<BundleDto, "id" | "createdAt" | "updatedAt">>): Promise<Ok> {
    return mutate((s) => {
      const b = s.bundles.find((x) => x.id === args.id);
      if (b) {
        const { id: _id, ...patch } = args;
        Object.assign(b, patch);
        b.updatedAt = nowIso();
      }
      return OK;
    });
  },

  deleteBundle(args: { id: number }): Promise<Ok> {
    return mutate((s) => {
      const tagIds = new Set(s.tags.filter((t) => t.bundleId === args.id).map((t) => t.id));
      s.notes = s.notes.filter((n) => n.bundleId !== args.id);
      s.tags = s.tags.filter((t) => t.bundleId !== args.id);
      for (const n of s.notes) n.tagIds = n.tagIds.filter((id) => !tagIds.has(id));
      s.bundles = s.bundles.filter((b) => b.id !== args.id);
      // Un botón de etiqueta que llevaba a este bundle ya no tiene destino.
      for (const t of s.tags) {
        t.actions = t.actions.filter(
          (a) => a.bundleId !== args.id && !(a.tagId != null && tagIds.has(a.tagId)),
        );
      }
      forgetTags(s, tagIds);
      return OK;
    });
  },

  reorderBundles(args: { ids: number[] }): Promise<Ok> {
    return mutate((s) => {
      reorder(s.bundles, args.ids);
      return OK;
    });
  },

  reorderNotes(args: { ids: number[] }): Promise<Ok> {
    return mutate((s) => {
      const first = s.notes.find((n) => n.id === args.ids[0]);
      if (first) reorder(s.notes.filter((n) => n.bundleId === first.bundleId), args.ids);
      return OK;
    });
  },

  reorderTags(args: { ids: number[] }): Promise<Ok> {
    return mutate((s) => {
      reorder(s.tags, args.ids);
      return OK;
    });
  },

  // ---------- Tags ----------
  createTag(args: {
    bundleId: number | null; name: string; color?: string; isTask?: boolean;
  }): Promise<{ id: number }> {
    return mutate((s) => {
      const id = ++s.seq.tag;
      s.tags.push({
        id, bundleId: args.bundleId, name: args.name,
        color: args.color ?? "#5f7a5a", position: nextPos(s.tags),
        isTask: args.isTask ?? false, actions: [],
      });
      return { id };
    });
  },

  updateTag(args: {
    id: number; name?: string; color?: string; position?: number; isTask?: boolean; actions?: TagAction[];
  }): Promise<Ok> {
    return mutate((s) => {
      const t = s.tags.find((x) => x.id === args.id);
      if (t) {
        const { id: _id, ...patch } = args;
        Object.assign(t, patch);
      }
      return OK;
    });
  },

  deleteTag(args: { id: number }): Promise<Ok> {
    return mutate((s) => {
      s.tags = s.tags.filter((t) => t.id !== args.id);
      for (const n of s.notes) n.tagIds = n.tagIds.filter((id) => id !== args.id);
      for (const t of s.tags) t.actions = t.actions.filter((a) => a.tagId !== args.id);
      forgetTags(s, new Set([args.id]));
      return OK;
    });
  },

  // ---------- Notes ----------
  createNote(args: { bundleId: number; title?: string; body?: string; tagIds?: number[]; attachments?: Omit<AttachmentDto, "id">[] }): Promise<{ id: number }> {
    return mutate((s) => {
      const id = ++s.seq.note;
      const t = nowIso();
      s.notes.push({
        ...structuredClone(NEW_NOTE), id, bundleId: args.bundleId, title: args.title ?? "", body: args.body ?? "",
        position: nextPos(s.notes.filter((n) => n.bundleId === args.bundleId)), createdAt: t, updatedAt: t,
        tagIds: args.tagIds ?? [...(s.bundles.find((b) => b.id === args.bundleId)?.defaultTagIds ?? [])],
        attachments: (args.attachments ?? []).map((a) => ({ ...a, id: ++s.seq.attachment })),
      });
      return { id };
    });
  },

  /** Varias notas de una vez, para deshacerlas juntas. */
  createNotes(args: { bundleId: number; notes: { title: string; body: string; attachments: Omit<AttachmentDto, "id">[] }[]; tagIds: number[] }): Promise<{ ids: number[] }> {
    return mutate((s) => {
      let position = nextPos(s.notes.filter((n) => n.bundleId === args.bundleId));
      const t = nowIso();
      return {
        ids: args.notes.map((x) => {
          const id = ++s.seq.note;
          s.notes.push({
            ...structuredClone(NEW_NOTE), id, bundleId: args.bundleId, title: x.title, body: x.body, position: position++,
            createdAt: t, updatedAt: t, tagIds: [...args.tagIds], attachments: x.attachments.map((a) => ({ ...a, id: ++s.seq.attachment })),
          });
          return id;
        }),
      };
    });
  },

  batchCreateNotes(args: { bundleId: number; items: string[]; asTitle: boolean; tagIds?: number[] }): Promise<{ created: number }> {
    // Un título admite 300 letras; un renglón más largo va entero al cuerpo.
    const notes = args.items.map((x) => x.trim()).filter(Boolean)
      .map((x) => (args.asTitle && x.length <= 300 ? { title: x, body: "", attachments: [] } : { title: "", body: x, attachments: [] }));
    return api.createNotes({ bundleId: args.bundleId, notes, tagIds: args.tagIds ?? [] }).then((r) => ({ created: r.ids.length }));
  },

  /** El mismo cambio en varias notas: un solo «Deshacer» las devuelve todas. */
  updateNotes(args: { ids: number[]; patch: { pinned?: boolean; archived?: boolean; trashed?: boolean; completed?: boolean; color?: string | null }; addTags?: number[]; removeTags?: number[] }): Promise<{ changed: number }> {
    return mutate((s) => {
      const set = new Set(args.ids), off = new Set(args.removeTags ?? []);
      let changed = 0;
      for (const n of s.notes) {
        if (!set.has(n.id)) continue;
        const { completed, ...patch } = args.patch;
        Object.assign(n, patch);
        if (completed === true && !n.completed) finish(n);
        else if (completed === false) n.completed = false;
        if (patch.trashed != null) n.trashedAt = patch.trashed ? nowIso() : null;
        if (args.addTags || args.removeTags) n.tagIds = [...new Set([...n.tagIds.filter((id) => !off.has(id)), ...(args.addTags ?? [])])];
        changed++;
      }
      return { changed };
    });
  },

  /** Mueve o copia notas a otro bundle, con las etiquetas pedidas allí. */
  sendNotes(args: { ids: number[]; bundleId: number; tagIds: number[]; copy: boolean }): Promise<{ sent: number }> {
    return mutate((s) => {
      if (!s.bundles.some((b) => b.id === args.bundleId)) throw new Error("Ese bundle ya no existe; las notas se quedan donde están.");
      let position = nextPos(s.notes.filter((n) => n.bundleId === args.bundleId));
      const t = nowIso();
      const picked = args.ids.map((id) => s.notes.find((n) => n.id === id)).filter((n) => n != null);
      for (const n of picked) {
        const same = n.bundleId === args.bundleId;
        const tagIds = same && args.copy ? [...new Set([...n.tagIds, ...args.tagIds])] : arriving(s, n.tagIds, args.bundleId, args.tagIds);
        if (args.copy) {
          s.notes.push({
            ...structuredClone(n), id: ++s.seq.note, bundleId: args.bundleId, tagIds, position: position++, archived: false,
            trashed: false, createdAt: t, updatedAt: t, attachments: n.attachments.map((a) => ({ ...a, id: ++s.seq.attachment })),
          });
        } else if (!same) Object.assign(n, { bundleId: args.bundleId, tagIds, position: position++ });
      }
      return { sent: picked.length };
    });
  },

  setReminders(args: { noteId: number; reminders: ReminderDto[] }): Promise<Ok> {
    return mutate((s) => {
      const n = s.notes.find((x) => x.id === args.noteId);
      if (n) {
        setReminders(n, args.reminders);
        if (args.reminders.length > 0) n.completed = false;
      }
      return OK;
    });
  },

  updateNote(args: { id: number } & Partial<Omit<NoteDto, "id" | "createdAt" | "updatedAt" | "tagIds" | "attachments">>): Promise<{ ok: true; next?: number }> {
    return mutate((s) => {
      const n = s.notes.find((x) => x.id === args.id);
      if (!n) return OK;
      const { id: _id, ...patch } = args;
      if (patch.bundleId != null && !s.bundles.some((b) => b.id === patch.bundleId)) {
        throw new Error("Ese bundle ya no existe; la nota se queda donde está.");
      }
      const movesBundle = patch.bundleId != null && patch.bundleId !== n.bundleId;
      // «Editada» habla del texto: fijar, archivar o completar no la mueven.
      const edits =
        (patch.title != null && patch.title !== n.title) || (patch.body != null && patch.body !== n.body);
      let next: number | undefined;
      if (patch.completed === true && n.reminderAt != null) {
        next = finish(n);
        delete patch.completed;
      }
      if (patch.reminderAt != null && patch.completed == null) patch.completed = false;
      if (patch.trashed === true) n.trashedAt = nowIso();
      if (patch.trashed === false) n.trashedAt = null;
      Object.assign(n, patch);
      if (movesBundle) {
        // Las etiquetas propias del bundle de origen no viajan: en el
        // destino serían invisibles y quedarían pegadas a la nota.
        // Solo se conservan las etiquetas globales.
        n.tagIds = arriving(s, n.tagIds, n.bundleId);
        n.position = nextPos(s.notes.filter((x) => x.bundleId === n.bundleId && x.id !== n.id));
      }
      if (edits) n.updatedAt = nowIso();
      return next != null ? { ok: true as const, next } : OK;
    });
  },

  deleteNoteForever(args: { id: number }): Promise<Ok> {
    return mutate((s) => {
      s.notes = s.notes.filter((n) => n.id !== args.id);
      return OK;
    });
  },

  emptyTrash(_args: Record<string, never>): Promise<Ok> {
    return mutate((s) => {
      s.notes = s.notes.filter((n) => !n.trashed);
      return OK;
    });
  },

  duplicateNote(args: { id: number; targetBundleId?: number | null }): Promise<{ id: number }> {
    return mutate((s) => {
      const src = s.notes.find((n) => n.id === args.id);
      if (!src) throw new Error("La nota ya no existe.");
      const targetBundleId = args.targetBundleId ?? src.bundleId;
      const t = nowIso();
      const globalIds = new Set(s.tags.filter((x) => x.bundleId === null).map((x) => x.id));
      const copy: NoteDto = {
        ...structuredClone(src),
        id: ++s.seq.note,
        bundleId: targetBundleId,
        tagIds:
          targetBundleId === src.bundleId
            ? [...src.tagIds]
            : src.tagIds.filter((id) => globalIds.has(id)),
        archived: false,
        trashed: false,
        position: nextPos(s.notes.filter((n) => n.bundleId === targetBundleId)),
        createdAt: t,
        updatedAt: t,
        attachments: src.attachments.map((a) => ({ ...a, id: ++s.seq.attachment })),
      };
      s.notes.push(copy);
      return { id: copy.id };
    });
  },

  setNoteTags(args: { noteId: number; tagIds: number[] }): Promise<Ok> {
    return mutate((s) => {
      const n = s.notes.find((x) => x.id === args.noteId);
      if (n) n.tagIds = [...new Set(args.tagIds)];
      return OK;
    });
  },

  addAttachments(args: { noteId: number; items: Omit<AttachmentDto, "id">[] }): Promise<{ ids: number[] }> {
    return mutate((s) => {
      const n = s.notes.find((x) => x.id === args.noteId);
      if (!n) throw new Error("La nota ya no existe.");
      const added = args.items.map((a) => ({ ...a, id: ++s.seq.attachment }));
      n.attachments.push(...added);
      return { ids: added.map((a) => a.id) };
    });
  },

  updateAttachment(args: { id: number; patch: Partial<Omit<AttachmentDto, "id" | "url">> }): Promise<Ok> {
    return mutate((s) => {
      for (const n of s.notes) for (const a of n.attachments) if (a.id === args.id) Object.assign(a, args.patch);
      return OK;
    });
  },

  deleteAttachment(args: { id: number }): Promise<Ok> {
    return mutate((s) => {
      for (const n of s.notes) n.attachments = n.attachments.filter((a) => a.id !== args.id);
      return OK;
    });
  },

  // ---------- Templates ----------
  createTemplate(args: { bundleId: number; name: string; includeNotes?: boolean }): Promise<{ id: number }> {
    return mutate((s) => {
      const state = toState(s);
      const bundle = state.bundles.find((b) => b.id === args.bundleId);
      if (!bundle) throw new Error("El bundle ya no existe.");
      const payload = {
        bundle: {
          name: bundle.name, icon: bundle.icon, color: bundle.color,
          description: bundle.description,
          ...Object.fromEntries(VIEW_KEYS.map((k) => [k, bundle[k]])),
          defaultTags: bundle.defaultTagIds.map((id) => state.tags.find((t) => t.id === id)).filter((t) => t?.bundleId === bundle.id).map((t) => t!.name),
        },
        tags: state.tags
          .filter((t) => t.bundleId === bundle.id)
          .map((t) => ({ name: t.name, color: t.color, position: t.position, isTask: t.isTask, actions: portable(state.tags, t.actions) })),
        notes: (args.includeNotes === false
          ? []
          : state.notes.filter((n) => n.bundleId === bundle.id && !n.trashed)
        ).map((n) => ({
            title: n.title, body: n.body, pinned: n.pinned, completed: n.completed,
            color: n.color, position: n.position,
            tagNames: state.tags
              .filter((t) => n.tagIds.includes(t.id) && t.bundleId === bundle.id)
              .map((t) => t.name),
            attachments: n.attachments,
          })),
      };
      const id = ++s.seq.template;
      s.templates.push({ id, name: args.name, createdAt: nowIso(), payload: JSON.stringify(payload) });
      return { id };
    });
  },

  createTemplateFromNote(args: { noteId: number; name: string }): Promise<{ id: number }> {
    return mutate((s) => {
      const state = toState(s);
      const note = state.notes.find((n) => n.id === args.noteId);
      if (!note) throw new Error("La nota ya no existe.");
      const bundle = state.bundles.find((b) => b.id === note.bundleId);
      const noteBundleTags = state.tags.filter(
        (t) => t.bundleId === note.bundleId && note.tagIds.includes(t.id),
      );
      const payload = {
        bundle: {
          name: args.name, icon: bundle?.icon ?? "NotebookPen",
          color: bundle?.color ?? "#b6491f", description: "",
          coloredNotes: bundle?.coloredNotes ?? false,
        },
        tags: noteBundleTags.map((t) => ({
          name: t.name, color: t.color, position: t.position, isTask: t.isTask,
          actions: portable(state.tags, t.actions),
        })),
        notes: [{
          title: note.title, body: note.body, pinned: note.pinned,
          completed: note.completed, color: note.color, position: note.position,
          tagNames: noteBundleTags.map((t) => t.name),
          attachments: note.attachments,
        }],
      };
      const id = ++s.seq.template;
      s.templates.push({ id, name: args.name, createdAt: nowIso(), payload: JSON.stringify(payload) });
      return { id };
    });
  },

  deleteTemplate(args: { id: number }): Promise<Ok> {
    return mutate((s) => {
      s.templates = s.templates.filter((t) => t.id !== args.id);
      return OK;
    });
  },

  createBundleFromTemplate(args: { templateId: number; name?: string }): Promise<{ id: number }> {
    return mutate((s) => {
      const tpl = s.templates.find((t) => t.id === args.templateId);
      if (!tpl) throw new Error("La plantilla ya no existe.");
      const payload = JSON.parse(tpl.payload) as {
        bundle: Record<string, unknown>;
        tags: { name: string; color: string; position: number; isTask: boolean; actions: TagAction[] }[];
        notes: {
          title: string; body: string; pinned: boolean; completed: boolean;
          color: string | null; position: number; tagNames: string[];
          attachments: { url: string; kind: string }[];
        }[];
      };
      const b = payload.bundle;
      const t = nowIso();
      const bundle: BundleDto = {
        ...structuredClone(NEW_BUNDLE),
        ...(Object.fromEntries(VIEW_KEYS.filter((k) => typeof b[k] === typeof NEW_BUNDLE[k]).map((k) => [k, b[k]])) as Partial<BundleDto>),
        id: ++s.seq.bundle,
        name: args.name || String(b.name ?? tpl.name),
        icon: String(b.icon ?? "NotebookPen"),
        color: String(b.color ?? "#b6491f"),
        description: String(b.description ?? ""),
        groupId: null, archived: false, isExample: false, position: nextPos(s.bundles), createdAt: t, updatedAt: t,
        defaultTagIds: [], globalTagIds: null, boardColumns: null,
      };
      s.bundles.push(bundle);
      const tagIdByName = new Map<string, number>();
      for (const pt of payload.tags) {
        const tag: TagDto = {
          id: ++s.seq.tag, bundleId: bundle.id, name: pt.name, color: pt.color,
          position: pt.position, isTask: pt.isTask, actions: pt.actions ?? [],
        };
        s.tags.push(tag);
        tagIdByName.set(pt.name, tag.id);
      }
      for (const tag of s.tags) {
        if (tag.bundleId !== bundle.id) continue;
        tag.actions = translate(tag.actions, (id) => (s.bundles.some((x) => x.id === id) ? id : undefined), (id, a) => {
          const old = s.tags.find((x) => x.id === id);
          const name = a.tagName ?? old?.name;
          // Las fijas de un «mover» son del bundle de destino y siguen siendo las mismas.
          if (a.type == null) return old?.id;
          return (name != null ? tagIdByName.get(name) : undefined) ?? (old?.bundleId === null ? old.id : undefined);
        });
      }
      const wanted = Array.isArray(b.defaultTags) ? (b.defaultTags as string[]) : [];
      bundle.defaultTagIds = wanted.map((n) => tagIdByName.get(n)).filter((x): x is number => x != null);
      for (const pn of payload.notes) {
        s.notes.push({
          ...structuredClone(NEW_NOTE), id: ++s.seq.note, bundleId: bundle.id, title: pn.title, body: pn.body,
          pinned: pn.pinned, completed: pn.completed, color: pn.color, position: pn.position, createdAt: t, updatedAt: t,
          tagIds: pn.tagNames.map((n) => tagIdByName.get(n)).filter((x): x is number => x != null),
          attachments: (pn.attachments ?? []).map((a) => ({ ...a, id: ++s.seq.attachment })),
        });
      }
      return { id: bundle.id };
    });
  },

  // ---------- Export / import ----------
  /** Todo lo que Atlas guarda: datos, orden, ajustes, plantillas y la bandeja. */
  exportAll(args: { phone?: Record<string, unknown> }): Promise<{ data: string }> {
    const s = load();
    const state = toState(s);
    const payloadById = new Map(s.templates.map((t) => [t.id, t.payload]));
    const data = JSON.stringify(
      {
        app: "atlas", version: 2, exportedAt: nowIso(),
        groups: state.groups, bundles: state.bundles, tags: state.tags,
        notes: state.notes,
        templates: state.templates.map((t) => ({ ...t, payload: payloadById.get(t.id) ?? "{}" })),
        settings: state.settings, seq: s.seq, tray: trayData(), phone: args.phone ?? null,
      },
      null, 2,
    );
    return Promise.resolve({ data });
  },

  exportBundle(args: { bundleId: number }): Promise<{ data: string }> {
    const s = load();
    const state = toState(s);
    const bundle = state.bundles.find((b) => b.id === args.bundleId);
    if (!bundle) return Promise.reject(new Error("El bundle ya no existe."));
    const data = JSON.stringify(
      {
        app: "atlas", version: 1, kind: "bundle", exportedAt: nowIso(),
        groups: state.groups.filter((g) => g.id === bundle.groupId),
        bundles: [bundle],
        tags: state.tags.filter((t) => t.bundleId === bundle.id || t.bundleId === null),
        notes: state.notes.filter((n) => n.bundleId === bundle.id),
        templates: [], settings: {},
      },
      null, 2,
    );
    return Promise.resolve({ data });
  },

  importData(args: { data: string; settings?: Record<string, string> }): Promise<{ ok: true; mode: string; bundles: number; notes: number; skipped: number }> {
    return mutate((s) => {
      let parsed: {
        app?: string; kind?: string;
        groups?: unknown; bundles?: unknown; tags?: unknown; notes?: unknown; templates?: unknown;
        settings?: Record<string, unknown>;
      };
      try {
        parsed = JSON.parse(args.data.replace(/^\uFEFF/, "")) as typeof parsed;
      } catch {
        throw new Error("El archivo no es un JSON válido.");
      }
      // Acepta exportaciones de Atlas y de la edición anterior (Atado).
      if (!parsed || (parsed.app !== "atlas" && parsed.app !== "atado") || !Array.isArray(parsed.bundles)) {
        throw new Error("El archivo no es una exportación de Atlas.");
      }
      const t = nowIso();
      const groups = list<GroupDto>(parsed.groups);
      const bundles = list<BundleDto>(parsed.bundles).filter((b) => num(b.id) != null);
      const tags = list<TagDto>(parsed.tags).filter((x) => num(x.id) != null).map(cleanTag);
      const notes = list<NoteDto>(parsed.notes);
      const mode = parsed.kind === "bundle" ? "bundle" : "todo";
      if (mode === "todo") {
        // Un respaldo completo vuelve tal cual: mismos números, orden y fechas.
        const full = parsed as unknown as Store;
        const old = normalize({
          ...emptyStore(), ...(full.seq ? { seq: full.seq } : {}), seeded: true,
          groups: unique(list<GroupDto>(full.groups)), bundles: unique(list<BundleDto>(full.bundles)),
          tags: unique(list<TagDto>(full.tags)), notes: unique(list<NoteDto>(full.notes)),
          templates: list<TemplateRow>(full.templates).filter((x) => typeof x.payload === "string")
            .map((x, i) => ({ id: num(x.id) ?? i + 1, name: str(x.name, "Plantilla"), createdAt: str(x.createdAt, t), payload: x.payload })),
          settings: { ...Object.fromEntries(Object.entries(parsed.settings ?? {}).filter(([, v]) => typeof v === "string")), ...args.settings } as Record<string, string>,
        });
        const alive = new Set(old.bundles.map((b) => b.id)), known = new Set(old.tags.map((x) => x.id));
        old.tags = old.tags.filter((x) => x.bundleId === null || alive.has(x.bundleId));
        for (const b of old.bundles) if (b.groupId != null && !old.groups.some((g) => g.id === b.groupId)) b.groupId = null;
        for (const n of old.notes) n.tagIds = n.tagIds.filter((id) => known.has(id));
        for (const k of Object.keys(old.seq) as (keyof Store["seq"])[]) old.seq[k] = Math.max(old.seq[k], s.seq[k]);
        const skipped = list(full.notes).length - old.notes.length;
        Object.assign(s, old);
        putTray((parsed as { tray?: unknown }).tray);
        return { ok: true as const, mode, bundles: bundles.length, notes: old.notes.length, skipped };
      }
      if (mode === "bundle" && bundles.length === 0) throw new Error("El archivo no trae ningún bundle.");
      const groupIdMap = new Map<number, number>();
      for (const g of groups) {
        const existing = s.groups.find((x) => x.name === g.name);
        if (existing) { groupIdMap.set(g.id, existing.id); continue; }
        const id = ++s.seq.group;
        s.groups.push({
          id, name: str(g.name, "Grupo"), parentId: null,
          position: nextPos(s.groups),
          ...(typeof g.icon === "string" ? { icon: g.icon } : {}), ...(g.collapsed ? { collapsed: true } : {}),
        });
        groupIdMap.set(g.id, id);
      }
      for (const g of groups) {
        const newId = groupIdMap.get(g.id);
        if (newId == null || g.parentId == null) continue;
        const row = s.groups.find((x) => x.id === newId);
        const newParent = groupIdMap.get(g.parentId);
        if (row && newParent != null && newParent !== newId) row.parentId = newParent;
      }
      const bundleIdMap = new Map<number, number>();
      for (const b of bundles) {
        const id = ++s.seq.bundle;
        s.bundles.push({
          ...cleanBundle(structuredClone(b), t), id, isExample: false,
          groupId: b.groupId != null ? (groupIdMap.get(b.groupId) ?? null) : null,
          position: nextPos(s.bundles), archived: false,
        });
        bundleIdMap.set(b.id, id);
      }
      const tagIdMap = new Map<number, number>();
      const added: TagDto[] = [];
      for (const tg of tags) {
        if (tg.bundleId === null) {
          const global = s.tags.find((e) => e.bundleId === null && e.name === tg.name);
          if (global) { tagIdMap.set(tg.id, global.id); continue; }
        }
        const newBundleId = tg.bundleId != null ? bundleIdMap.get(tg.bundleId) : null;
        if (newBundleId === undefined) continue;
        const tag = { ...tg, id: ++s.seq.tag, bundleId: newBundleId };
        s.tags.push(tag);
        added.push(tag);
        tagIdMap.set(tg.id, tag.id);
      }
      // Los botones de las etiquetas guardan ids: hay que traducirlos a los
      // nuevos, o «Mover a…» llevaría la nota a otro bundle.
      for (const tag of added) {
        tag.actions = translate(tag.actions, (id) => bundleIdMap.get(id), (id) => tagIdMap.get(id));
      }
      const mapTags = (l: number[]) => l.map((id) => tagIdMap.get(id)).filter((x): x is number => x != null);
      for (const id of bundleIdMap.values()) {
        const b = s.bundles.find((x) => x.id === id)!;
        b.defaultTagIds = mapTags(b.defaultTagIds);
        if (b.globalTagIds) b.globalTagIds = mapTags(b.globalTagIds);
        if (b.boardColumns) b.boardColumns = mapTags(b.boardColumns);
      }
      let count = 0;
      for (const n of notes) {
        const bundleId = bundleIdMap.get(n.bundleId);
        if (bundleId == null) continue;
        const clean = cleanNote(structuredClone(n), t);
        s.notes.push({
          ...clean,
          id: ++s.seq.note,
          bundleId,
          tagIds: clean.tagIds.map((id) => tagIdMap.get(id)).filter((x): x is number => x != null),
          attachments: clean.attachments.map((a) => ({ ...a, id: ++s.seq.attachment })),
        });
        count++;
      }
      return { ok: true as const, mode, bundles: bundles.length, notes: count, skipped: notes.length - count };
    });
  },

  /** Una nota nueva que se cierra sin escribir nada no se guarda. */
  discardEmptyNote(args: { id: number; bornTags?: number[] }): Promise<{ removed: boolean }> {
    return mutate((s) => {
      const n = s.notes.find((x) => x.id === args.id);
      const empty =
        n && !n.title.trim() && !n.body.trim() && !n.trashed && !n.pinned && n.reminderAt == null &&
        !n.reminderPersistent && n.tagIds.every((id) => args.bornTags?.includes(id)) && n.attachments.length === 0;
      if (!empty) return { removed: false };
      s.notes = s.notes.filter((x) => x.id !== args.id);
      return { removed: true };
    });
  },
};

export type Actions = typeof api;

export type ApiRequest<T, K extends keyof T> = T[K] extends (
  args: infer A,
) => unknown
  ? A
  : never;

export type ApiResponse<T, K extends keyof T> = T[K] extends (
  ...args: never[]
) => Promise<infer R>
  ? R
  : never;

// ---------- Fotos y archivos fuera de localStorage ----------

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

interface HasFiles { notes: NoteDto[]; templates: { payload: string }[] }
/** Cambia direcciones de adjuntos en notas y plantillas. */
function swapUrls(s: HasFiles, swap: (a: AttachmentDto) => void): void {
  for (const n of s.notes) for (const a of n.attachments ?? []) swap(a);
  for (const t of s.templates) {
    if (!/"attachments"/.test(t.payload)) continue;
    try {
      const p = JSON.parse(t.payload) as { notes?: { attachments?: AttachmentDto[] }[] };
      for (const n of p.notes ?? []) for (const a of n.attachments ?? []) swap(a);
      t.payload = JSON.stringify(p);
    } catch {
      // Una plantilla ilegible se queda como está.
    }
  }
}

/**
 * Pasa a IndexedDB las fotos que iban dentro del texto (1.5.0 y anteriores).
 * Primero guarda una copia de todo, comprueba cada foto byte a byte y solo
 * entonces cambia los datos. Si algo falla, no se toca nada.
 */
export async function moveFilesOut(): Promise<{ moved: number; ok: boolean }> {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(KEY);
  } catch {
    return { moved: 0, ok: false };
  }
  if (!raw || unsaved || !/data:[\w/+.-]+;base64,/.test(raw)) return { moved: 0, ok: true };
  try {
    const store = JSON.parse(raw) as Store;
    if (!Array.isArray(store?.notes)) return { moved: 0, ok: false };
    store.templates = list(store.templates);
    await putCopy({ id: `migracion-${Date.now()}`, at: Date.now(), kind: "migracion", data: raw });
    const found = new Set<string>();
    swapUrls(store, (a) => { if (/^data:/.test(a.url)) found.add(a.url); });
    const moved = new Map<string, { url: string; size: number; mime: string }>();
    for (const url of found) {
      const blob = dataUrlToBlob(url);
      if (!blob) continue;
      const image = /^image\//.test(blob.type);
      const ref = await putFile(blob, image ? "imagen.jpg" : "archivo", image ? await toJpeg(blob, 480, 0.75) : null);
      const back = await getFile(refKey(ref));
      if (!back || !(await sameBytes(back.blob, blob))) throw new Error("La copia no es igual.");
      moved.set(url, { url: ref, size: blob.size, mime: blob.type });
    }
    swapUrls(store, (a) => {
      const m = moved.get(a.url);
      if (m) Object.assign(a, { url: m.url, size: m.size, name: a.name ?? (kindOf(m.mime) === "imagen" ? "imagen.jpg" : "archivo"), kind: kindOf(m.mime) });
    });
    // Si alguien escribió mientras tanto, se deja para la próxima vez.
    if (localStorage.getItem(KEY) !== raw || unsaved) return { moved: 0, ok: true };
    localStorage.setItem(KEY, JSON.stringify(store));
    lastChange = null;
    return { moved: moved.size, ok: true };
  } catch {
    setStatus({ noFiles: true });
    return { moved: 0, ok: false };
  }
}

/** Una copia por día de todo el texto; se conservan diez. */
export async function dailyCopy(): Promise<void> {
  const raw = localStorage.getItem(KEY);
  if (!raw || unsaved) return;
  const id = `dia-${today()}`;
  if (await getCopy(id)) return;
  await putCopy({ id, at: Date.now(), kind: "dia", data: raw });
  const copies = await allCopies();
  for (const c of copies.filter((x) => x.kind === "dia").slice(10)) await dropCopy(c.id);
  // Las de antes de un paso delicado se quedan un mes.
  for (const c of copies) if (c.kind !== "dia" && Date.now() - c.at > 30 * 86_400_000) await dropCopy(c.id);
  await sweepFiles([localStorage.getItem(KEY) ?? "", ...(await allCopies()).map((c) => c.data)]);
}

export interface CopyInfo { id: string; at: number; kind: CopyRow["kind"]; bundles: number; notes: number }
export async function listCopies(): Promise<CopyInfo[]> {
  return (await allCopies()).flatMap((c) => {
    try {
      const s = JSON.parse(c.data) as Store;
      return [{ id: c.id, at: c.at, kind: c.kind, bundles: s.bundles.length, notes: s.notes.length }];
    } catch {
      return [];
    }
  });
}

/** Guarda lo de ahora y después pone la copia elegida. */
export async function restoreCopy(id: string): Promise<void> {
  const copy = await getCopy(id);
  if (!copy) throw new Error("Esa copia ya no está.");
  const raw = localStorage.getItem(KEY);
  if (raw) await putCopy({ id: `restaurar-${Date.now()}`, at: Date.now(), kind: "restaurar", data: raw });
  await mutate((s) => {
    const old = normalize(JSON.parse(copy.data) as Store);
    // Los números no retroceden: un id nuevo nunca repite uno ya usado.
    for (const k of Object.keys(old.seq) as (keyof Store["seq"])[]) old.seq[k] = Math.max(old.seq[k], s.seq[k]);
    Object.assign(s, old);
  });
}

// ---------- Respaldo en un archivo ----------

const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "image/svg+xml": "svg", "video/mp4": "mp4", "video/webm": "webm", "audio/mpeg": "mp3", "audio/mp4": "m4a", "application/pdf": "pdf", "text/plain": "txt" };

/** Un JSON si no hay archivos; con ellos, un zip con el JSON y la carpeta archivos/. */
export async function pack(json: string): Promise<{ blob: Blob; ext: "json" | "zip"; missing: number }> {
  const files: { name: string; blob: Blob }[] = [];
  let missing = 0;
  for (const key of refsIn(json)) {
    const f = await getFile(key).catch(() => undefined);
    if (!f) { missing++; continue; }
    const ext = /\.([a-z0-9]{1,5})$/i.exec(f.name)?.[1] ?? EXT[f.blob.type] ?? "bin";
    files.push({ name: `archivos/${key}.${ext}`, blob: f.blob });
  }
  const text = new Blob([json], { type: "application/json" });
  if (files.length === 0) return { blob: text, ext: "json", missing };
  const names = JSON.stringify(Object.fromEntries(await Promise.all([...refsIn(json)].map(async (k) => { const f = await getFile(k).catch(() => undefined); return [k, f ? { name: f.name, type: f.blob.type } : null]; }))));
  return { blob: await makeZip([{ name: "atlas.json", blob: text }, { name: "archivos.json", blob: new Blob([names]) }, ...files]), ext: "zip", missing };
}

/** El JSON con sus archivos dentro, para el formato JSON de la rueda. */
export async function inline(json: string): Promise<string> {
  let out = json;
  for (const key of refsIn(json)) {
    const f = await getFile(key).catch(() => undefined);
    if (f) out = out.split(`atlas-file:${key}`).join(await blobToDataUrl(f.blob));
  }
  return out;
}

/** Saca el JSON de un respaldo .zip y guarda sus archivos. */
export async function unpack(zip: Blob): Promise<string> {
  const entries = await readZip(zip);
  const main = entries.get("atlas.json");
  if (!main) throw new Error("Ese zip no es un respaldo de Atlas.");
  const json = await (await main()).text();
  const info = JSON.parse((await (await entries.get("archivos.json")?.())?.text()) ?? "{}") as Record<string, { name: string; type: string } | null>;
  for (const [name, get] of entries) {
    const key = /^archivos\/([\w-]+)\.\w+$/.exec(name)?.[1];
    if (!key || (await getFile(key))) continue;
    const raw = await get();
    const blob = new Blob([raw], { type: info[key]?.type ?? "application/octet-stream" });
    await putFile(blob, info[key]?.name ?? "archivo", kindOf(blob.type) === "imagen" ? await toJpeg(blob, 480, 0.75) : null, key);
  }
  return json;
}

/** Antes de reemplazar todo, lo de ahora queda en una copia interna. */
export async function keepBefore(kind: "importar"): Promise<void> {
  const raw = localStorage.getItem(KEY);
  if (raw) await putCopy({ id: `${kind}-${Date.now()}`, at: Date.now(), kind, data: raw }).catch(() => {});
}
export { isRef };
