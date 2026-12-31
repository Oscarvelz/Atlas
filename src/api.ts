// Atlas (edición GitHub/PWA): capa de datos local.
// Misma interfaz y mismas formas de datos que la edición de Muse,
// pero todo vive en el dispositivo (localStorage, clave atlas.v1).
// Sin servidor, sin cuenta.

export interface TagAction {
  type: "archivar" | "mover" | "intercambiar";
  bundleId?: number | null;
  tagId?: number | null;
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
  createdAt: string;
  updatedAt: string;
}

export interface AttachmentDto {
  id: number;
  url: string;
  kind: string;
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
}

// Mientras el dispositivo no acepte guardar, la verdad vive aquí: así lo
// último que se escribió no desaparece al cambiar de pantalla.
let unsaved: Store | null = null;
let blocked = false;
const status: StorageStatus = { saved: true, rescued: false };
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
  hideColumnHeaders: false, openInReading: false,
};

function cleanNote(n: Partial<NoteDto> & { id: number; bundleId: number }, t: string): NoteDto {
  return {
    ...n,
    id: n.id, bundleId: n.bundleId, title: str(n.title), body: str(n.body),
    pinned: Boolean(n.pinned), archived: Boolean(n.archived), trashed: Boolean(n.trashed),
    completed: Boolean(n.completed), color: typeof n.color === "string" ? n.color : null,
    position: num(n.position) ?? 0, reminderAt: num(n.reminderAt),
    reminderRepeat: str(n.reminderRepeat, "ninguna"), reminderPersistent: Boolean(n.reminderPersistent),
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
    position: num(b.position) ?? 0, createdAt: str(b.createdAt, t), updatedAt: str(b.updatedAt, t),
  };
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
    id: ++store.seq.bundle, name: "Recetas", icon: "ChefHat", color: "#b6491f",
    description: "Bundle de ejemplo: tus recetas guardadas.", groupId: null,
    archived: false, isExample: true, position: 1, viewMode: "tarjetas",
    sortMode: "manual", remindersFirst: false, groupByTag: false,
    completedLast: false, coloredNotes: false, compactTags: false,
    rankNumbers: false, showTimestamps: false, hideEmptyBacklog: false,
    hideColumnHeaders: false, openInReading: false, createdAt: t, updatedAt: t,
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
    id: ++store.seq.note, bundleId, title, body, pinned: false, archived: false,
    trashed: false, completed: false, color: null, position, reminderAt: null,
    reminderRepeat: "ninguna", reminderPersistent: false, createdAt: t, updatedAt: t,
    tagIds, attachments: [],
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
export function nextReminder(at: number, repeat: string, now = Date.now()): number {
  const base = new Date(at);
  for (let k = 1; k < 5000; k++) {
    const d = new Date(at);
    if (repeat === "diaria") d.setDate(base.getDate() + k);
    else if (repeat === "semanal") d.setDate(base.getDate() + 7 * k);
    else {
      // Un 31 en un mes de 30 cae en su último día, no en el mes siguiente.
      d.setDate(1);
      d.setMonth(base.getMonth() + (repeat === "anual" ? 12 * k : k));
      const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
      d.setDate(Math.min(base.getDate(), last));
    }
    if (d.getTime() > now) return d.getTime();
  }
  return now + 86_400_000;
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

  updateGroup(args: { id: number; name: string }): Promise<Ok> {
    return mutate((s) => {
      const g = s.groups.find((x) => x.id === args.id);
      if (g) g.name = args.name;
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
        id, name: args.name, icon: args.icon ?? "NotebookPen",
        color: args.color ?? "#b6491f", description: args.description ?? "",
        groupId: args.groupId ?? null, archived: false, isExample: false,
        position: nextPos(s.bundles), viewMode: "tarjetas", sortMode: "manual",
        remindersFirst: false, groupByTag: false, completedLast: false,
        coloredNotes: false, compactTags: false, rankNumbers: false,
        showTimestamps: false, hideEmptyBacklog: false, hideColumnHeaders: false,
        openInReading: false, createdAt: t, updatedAt: t,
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
      return OK;
    });
  },

  // ---------- Notes ----------
  createNote(args: { bundleId: number; title?: string; body?: string }): Promise<{ id: number }> {
    return mutate((s) => {
      const id = ++s.seq.note;
      const t = nowIso();
      s.notes.push({
        id, bundleId: args.bundleId, title: args.title ?? "", body: args.body ?? "",
        pinned: false, archived: false, trashed: false, completed: false,
        color: null, position: nextPos(s.notes.filter((n) => n.bundleId === args.bundleId)),
        reminderAt: null, reminderRepeat: "ninguna", reminderPersistent: false,
        createdAt: t, updatedAt: t, tagIds: [], attachments: [],
      });
      return { id };
    });
  },

  batchCreateNotes(args: { bundleId: number; items: string[]; asTitle: boolean }): Promise<{ created: number }> {
    return mutate((s) => {
      let position = nextPos(s.notes.filter((n) => n.bundleId === args.bundleId));
      let created = 0;
      const t = nowIso();
      for (const item of args.items) {
        const text = item.trim();
        if (!text) continue;
        s.notes.push({
          id: ++s.seq.note, bundleId: args.bundleId,
          // Un título admite 300 letras; un renglón más largo va entero al cuerpo.
          title: args.asTitle && text.length <= 300 ? text : "",
          body: args.asTitle && text.length <= 300 ? "" : text,
          pinned: false, archived: false, trashed: false, completed: false,
          color: null, position: position++, reminderAt: null,
          reminderRepeat: "ninguna", reminderPersistent: false,
          createdAt: t, updatedAt: t, tagIds: [], attachments: [],
        });
        created++;
      }
      return { created };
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
      if (patch.completed === true && n.reminderAt != null && n.reminderRepeat !== "ninguna") {
        // Un aviso que se repite no se acaba: pasa a su próxima fecha.
        next = nextReminder(n.reminderAt, n.reminderRepeat);
        patch.completed = false;
        patch.reminderAt = next;
      }
      if (patch.reminderAt != null && patch.completed == null) patch.completed = false;
      if (patch.trashed === true) n.trashedAt = nowIso();
      if (patch.trashed === false) n.trashedAt = null;
      Object.assign(n, patch);
      if (movesBundle) {
        // Las etiquetas propias del bundle de origen no viajan: en el
        // destino serían invisibles y quedarían pegadas a la nota.
        // Solo se conservan las etiquetas globales.
        const globalIds = new Set(s.tags.filter((t) => t.bundleId === null).map((t) => t.id));
        n.tagIds = n.tagIds.filter((id) => globalIds.has(id));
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

  addAttachment(args: { noteId: number; url: string; kind: "imagen" | "enlace" }): Promise<{ id: number }> {
    return mutate((s) => {
      const n = s.notes.find((x) => x.id === args.noteId);
      if (!n) throw new Error("La nota ya no existe.");
      const id = ++s.seq.attachment;
      n.attachments.push({ id, url: args.url, kind: args.kind });
      return { id };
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
          description: bundle.description, viewMode: bundle.viewMode,
          sortMode: bundle.sortMode, remindersFirst: bundle.remindersFirst,
          groupByTag: bundle.groupByTag, completedLast: bundle.completedLast,
          coloredNotes: bundle.coloredNotes, compactTags: bundle.compactTags,
          rankNumbers: bundle.rankNumbers, showTimestamps: bundle.showTimestamps,
          hideEmptyBacklog: bundle.hideEmptyBacklog,
          hideColumnHeaders: bundle.hideColumnHeaders,
          openInReading: bundle.openInReading,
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
          viewMode: "tarjetas", sortMode: "manual", remindersFirst: false,
          groupByTag: false, completedLast: false,
          coloredNotes: bundle?.coloredNotes ?? false, compactTags: false,
          rankNumbers: false, showTimestamps: false, hideEmptyBacklog: false,
          hideColumnHeaders: false, openInReading: false,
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
        id: ++s.seq.bundle,
        name: args.name || String(b.name ?? tpl.name),
        icon: String(b.icon ?? "NotebookPen"),
        color: String(b.color ?? "#b6491f"),
        description: String(b.description ?? ""),
        groupId: null, archived: false, isExample: false,
        position: nextPos(s.bundles),
        viewMode: String(b.viewMode ?? "tarjetas"),
        sortMode: String(b.sortMode ?? "manual"),
        remindersFirst: Boolean(b.remindersFirst), groupByTag: Boolean(b.groupByTag),
        completedLast: Boolean(b.completedLast), coloredNotes: Boolean(b.coloredNotes),
        compactTags: Boolean(b.compactTags), rankNumbers: Boolean(b.rankNumbers),
        showTimestamps: Boolean(b.showTimestamps),
        hideEmptyBacklog: Boolean(b.hideEmptyBacklog),
        hideColumnHeaders: Boolean(b.hideColumnHeaders),
        openInReading: Boolean(b.openInReading),
        createdAt: t, updatedAt: t,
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
        tag.actions = tag.actions.flatMap((a): TagAction[] => {
          if (a.type === "archivar") return [{ type: "archivar" }];
          if (a.type === "mover") {
            return s.bundles.some((x) => x.id === a.bundleId) ? [{ type: "mover", bundleId: a.bundleId }] : [];
          }
          const old = s.tags.find((x) => x.id === a.tagId);
          const name = a.tagName ?? old?.name;
          const id = (name != null ? tagIdByName.get(name) : undefined) ?? (old?.bundleId === null ? old.id : undefined);
          return id != null ? [{ type: "intercambiar", tagId: id }] : [];
        });
      }
      for (const pn of payload.notes) {
        s.notes.push({
          id: ++s.seq.note, bundleId: bundle.id, title: pn.title, body: pn.body,
          pinned: pn.pinned, archived: false, trashed: false, completed: pn.completed,
          color: pn.color, position: pn.position, reminderAt: null,
          reminderRepeat: "ninguna", reminderPersistent: false,
          createdAt: t, updatedAt: t,
          tagIds: pn.tagNames.map((n) => tagIdByName.get(n)).filter((x): x is number => x != null),
          attachments: (pn.attachments ?? []).map((a) => ({ id: ++s.seq.attachment, url: a.url, kind: a.kind })),
        });
      }
      return { id: bundle.id };
    });
  },

  // ---------- Export / import ----------
  exportAll(_args: Record<string, never>): Promise<{ data: string }> {
    const s = load();
    const state = toState(s);
    const payloadById = new Map(s.templates.map((t) => [t.id, t.payload]));
    const data = JSON.stringify(
      {
        app: "atlas", version: 1, exportedAt: nowIso(),
        groups: state.groups, bundles: state.bundles, tags: state.tags,
        notes: state.notes,
        templates: state.templates.map((t) => ({ name: t.name, payload: payloadById.get(t.id) ?? "{}" })),
        settings: state.settings,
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

  importData(args: { data: string }): Promise<{ ok: true; mode: string; bundles: number; notes: number; skipped: number }> {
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
      if (mode === "bundle" && bundles.length === 0) throw new Error("El archivo no trae ningún bundle.");
      if (mode === "todo") {
        s.groups = []; s.bundles = []; s.tags = []; s.notes = []; s.templates = []; s.settings = {};
      }
      const groupIdMap = new Map<number, number>();
      for (const g of groups) {
        if (mode === "bundle") {
          const existing = s.groups.find((x) => x.name === g.name);
          if (existing) { groupIdMap.set(g.id, existing.id); continue; }
        }
        const id = ++s.seq.group;
        s.groups.push({
          id, name: str(g.name, "Grupo"), parentId: null,
          position: mode === "bundle" ? nextPos(s.groups) : (num(g.position) ?? id),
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
          ...(mode === "bundle" ? { position: nextPos(s.bundles), archived: false } : {}),
        });
        bundleIdMap.set(b.id, id);
      }
      const tagIdMap = new Map<number, number>();
      const added: TagDto[] = [];
      for (const tg of tags) {
        if (tg.bundleId === null && mode === "bundle") {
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
        tag.actions = tag.actions.flatMap((a): TagAction[] => {
          if (a.type === "archivar") return [{ type: "archivar" }];
          if (a.type === "mover") {
            const id = a.bundleId != null ? bundleIdMap.get(a.bundleId) : undefined;
            return id != null ? [{ type: "mover", bundleId: id }] : [];
          }
          const id = a.tagId != null ? tagIdMap.get(a.tagId) : undefined;
          return id != null ? [{ type: "intercambiar", tagId: id }] : [];
        });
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
      if (mode === "todo") {
        for (const tp of list<{ name: string; payload: string }>(parsed.templates)) {
          if (typeof tp.payload !== "string") continue;
          s.templates.push({ id: ++s.seq.template, name: str(tp.name, "Plantilla"), createdAt: t, payload: tp.payload });
        }
        for (const [key, value] of Object.entries(parsed.settings ?? {})) {
          if (typeof value === "string") s.settings[key] = value;
        }
        s.seeded = true;
      }
      return { ok: true as const, mode, bundles: bundles.length, notes: count, skipped: notes.length - count };
    });
  },

  /** Una nota nueva que se cierra sin escribir nada no se guarda. */
  discardEmptyNote(args: { id: number }): Promise<{ removed: boolean }> {
    return mutate((s) => {
      const n = s.notes.find((x) => x.id === args.id);
      const empty =
        n && !n.title.trim() && !n.body.trim() && !n.trashed && !n.pinned && n.reminderAt == null &&
        !n.reminderPersistent && n.tagIds.length === 0 && n.attachments.length === 0;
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
