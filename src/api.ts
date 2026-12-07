// Atlas (edición GitHub/PWA): capa de datos local.
// Misma interfaz y mismas formas de datos que la edición de Muse,
// pero todo vive en el dispositivo (localStorage, clave atlas.v1).
// Sin servidor, sin cuenta.

export interface TagAction {
  type: "archivar" | "mover" | "intercambiar";
  bundleId?: number | null;
  tagId?: number | null;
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

function load(): Store {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return emptyStore();
    const parsed = JSON.parse(raw) as Store;
    if (!parsed || !Array.isArray(parsed.bundles)) return emptyStore();
    return { ...emptyStore(), ...parsed, seq: { ...emptyStore().seq, ...(parsed.seq ?? {}) } };
  } catch {
    return emptyStore();
  }
}

function save(store: Store): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(store));
  } catch {
    // Almacenamiento lleno o bloqueado: la app sigue en memoria esta sesión.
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

type Ok = { ok: true };
const OK: Ok = { ok: true };

function mutate<T>(fn: (store: Store) => T): Promise<T> {
  const store = load();
  const result = fn(store);
  save(store);
  return Promise.resolve(result);
}

export const api = {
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
      for (const b of s.bundles) if (b.groupId === args.id) b.archived = true;
      return OK;
    });
  },

  unarchiveGroup(args: { id: number }): Promise<Ok> {
    return mutate((s) => {
      for (const b of s.bundles) if (b.groupId === args.id) b.archived = false;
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
      const noteIds = new Set(s.notes.filter((n) => n.bundleId === args.id).map((n) => n.id));
      const tagIds = new Set(s.tags.filter((t) => t.bundleId === args.id).map((t) => t.id));
      s.notes = s.notes.filter((n) => n.bundleId !== args.id);
      s.tags = s.tags.filter((t) => t.bundleId !== args.id);
      for (const n of s.notes) n.tagIds = n.tagIds.filter((id) => !tagIds.has(id));
      void noteIds;
      s.bundles = s.bundles.filter((b) => b.id !== args.id);
      return OK;
    });
  },

  reorderBundles(args: { ids: number[] }): Promise<Ok> {
    return mutate((s) => {
      args.ids.forEach((id, i) => {
        const b = s.bundles.find((x) => x.id === id);
        if (b) b.position = i + 1;
      });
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
          title: args.asTitle ? text.slice(0, 300) : "",
          body: args.asTitle ? "" : text,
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

  updateNote(args: { id: number } & Partial<Omit<NoteDto, "id" | "createdAt" | "updatedAt" | "tagIds" | "attachments">>): Promise<Ok> {
    return mutate((s) => {
      const n = s.notes.find((x) => x.id === args.id);
      if (n) {
        const { id: _id, ...patch } = args;
        const movesBundle = patch.bundleId != null && patch.bundleId !== n.bundleId;
        Object.assign(n, patch);
        if (movesBundle) {
          // Las etiquetas propias del bundle de origen no viajan: en el
          // destino serían invisibles y quedarían pegadas a la nota.
          // Solo se conservan las etiquetas globales.
          const globalIds = new Set(s.tags.filter((t) => t.bundleId === null).map((t) => t.id));
          n.tagIds = n.tagIds.filter((id) => globalIds.has(id));
        }
        n.updatedAt = nowIso();
      }
      return OK;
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
      if (n) {
        n.tagIds = [...args.tagIds];
        n.updatedAt = nowIso();
      }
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
          .map((t) => ({ name: t.name, color: t.color, position: t.position, isTask: t.isTask, actions: t.actions })),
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
          hideColumnHeaders: false,
        },
        tags: noteBundleTags.map((t) => ({
          name: t.name, color: t.color, position: t.position, isTask: t.isTask, actions: t.actions,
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

  importData(args: { data: string }): Promise<{ ok: true; mode: string }> {
    return mutate((s) => {
      let parsed: {
        app?: string; kind?: string;
        groups?: GroupDto[]; bundles?: BundleDto[]; tags?: TagDto[]; notes?: NoteDto[];
        templates?: { name: string; payload: string }[];
        settings?: Record<string, string>;
      };
      try {
        parsed = JSON.parse(args.data) as typeof parsed;
      } catch {
        throw new Error("El archivo no es un JSON válido.");
      }
      // Acepta exportaciones de Atlas y de la edición anterior (Atado).
      if ((parsed.app !== "atlas" && parsed.app !== "atado") || !Array.isArray(parsed.bundles)) {
        throw new Error("El archivo no es una exportación de Atlas.");
      }
      const mode = parsed.kind === "bundle" ? "bundle" : "todo";
      if (mode === "todo") {
        s.groups = []; s.bundles = []; s.tags = []; s.notes = []; s.templates = []; s.settings = {};
      }
      const groupIdMap = new Map<number, number>();
      for (const g of parsed.groups ?? []) {
        if (mode === "bundle") {
          const existing = s.groups.find((x) => x.name === g.name);
          if (existing) { groupIdMap.set(g.id, existing.id); continue; }
        }
        const id = ++s.seq.group;
        s.groups.push({ id, name: g.name, position: g.position, parentId: null });
        groupIdMap.set(g.id, id);
      }
      for (const g of parsed.groups ?? []) {
        const newId = groupIdMap.get(g.id);
        if (newId == null || g.parentId == null) continue;
        const row = s.groups.find((x) => x.id === newId);
        const newParent = groupIdMap.get(g.parentId);
        if (row && newParent != null) row.parentId = newParent;
      }
      const bundleIdMap = new Map<number, number>();
      for (const b of parsed.bundles) {
        const id = ++s.seq.bundle;
        s.bundles.push({
          ...structuredClone(b), id, isExample: false,
          groupId: b.groupId != null ? (groupIdMap.get(b.groupId) ?? null) : null,
        });
        bundleIdMap.set(b.id, id);
      }
      const tagIdMap = new Map<number, number>();
      for (const tg of parsed.tags ?? []) {
        if (tg.bundleId === null && mode === "bundle") {
          const global = s.tags.find((e) => e.bundleId === null && e.name === tg.name);
          if (global) { tagIdMap.set(tg.id, global.id); continue; }
        }
        const id = ++s.seq.tag;
        s.tags.push({
          ...structuredClone(tg), id,
          bundleId: tg.bundleId != null ? (bundleIdMap.get(tg.bundleId) ?? null) : null,
        });
        tagIdMap.set(tg.id, id);
      }
      for (const n of parsed.notes ?? []) {
        const newBundleId = bundleIdMap.get(n.bundleId);
        if (!newBundleId) continue;
        s.notes.push({
          ...structuredClone(n),
          id: ++s.seq.note,
          bundleId: newBundleId,
          tagIds: n.tagIds.map((id) => tagIdMap.get(id)).filter((x): x is number => x != null),
          attachments: (n.attachments ?? []).map((a) => ({ ...a, id: ++s.seq.attachment })),
        });
      }
      if (mode === "todo") {
        for (const tp of parsed.templates ?? []) {
          s.templates.push({ id: ++s.seq.template, name: tp.name, createdAt: nowIso(), payload: tp.payload });
        }
        for (const [key, value] of Object.entries(parsed.settings ?? {})) {
          s.settings[key] = value;
        }
        s.seeded = true;
      }
      return { ok: true as const, mode };
    });
  },

  seedIfEmpty(_args: Record<string, never>): Promise<{ seeded: boolean }> {
    return mutate((s) => {
      if (s.bundles.length > 0 || s.seeded) return { seeded: false };
      seed(s);
      return { seeded: true };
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
