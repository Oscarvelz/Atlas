import { useMemo, useState } from "react";
import { actionFields } from "./fields";
import type { Actions } from "./api";
import {
Archive, ArrowLeft, ArrowDown, ArrowUp, Bell, Check, CircleDot, Copy, FileText, KanbanSquare,
LayoutGrid, List, Rows3, MoreVertical, Pin, Plus, Settings2, Trash2,
Layers, Save, Download,
} from "lucide-react";
import { api } from "./api";
import {
formatDateTime, isOverdue, reminderLabel, stripMarkdown, type Bundle,
type Note, type State,
} from "./lib";
import {
BundleIconView, ColorRow, Confirm, IconGrid, Sheet, Toggle, ghostBtn,
inputStyle, primaryBtn, useMut,
} from "./ui";
import { TagManager } from "./Tags";
import { Wheel } from "./Wheel";
import {
BUNDLE_WHEEL_OPTIONS, NOTE_WHEEL_OPTIONS, downloadBundleAs, downloadSourceAs,
noteSource,
} from "./convert";
import { BUNDLE_COLORS } from "./lib";

const FIELDS = actionFields<Actions>();

const SORT_OPTIONS: { value: string; label: string }[] = [
  { value: "manual", label: "Manual" },
  { value: "creacion-nuevo", label: "Creación: más nuevas" },
  { value: "creacion-viejo", label: "Creación: más viejas" },
  { value: "edicion-nuevo", label: "Edición: más recientes" },
  { value: "edicion-viejo", label: "Edición: más antiguas" },
  { value: "alfabetico", label: "Alfabético A–Z" },
  { value: "alfabetico-inverso", label: "Alfabético Z–A" },
];

export function sortNotes(notes: Note[], bundle: Bundle): Note[] {
  const arr = notes.slice();
  const byMode = (a: Note, b: Note): number => {
    switch (bundle.sortMode) {
      case "creacion-nuevo":
        return b.createdAt.localeCompare(a.createdAt);
      case "creacion-viejo":
        return a.createdAt.localeCompare(b.createdAt);
      case "edicion-nuevo":
        return b.updatedAt.localeCompare(a.updatedAt);
      case "edicion-viejo":
        return a.updatedAt.localeCompare(b.updatedAt);
      case "alfabetico":
        return (a.title || a.body).localeCompare(b.title || b.body, "es");
      case "alfabetico-inverso":
        return (b.title || b.body).localeCompare(a.title || a.body, "es");
      default:
        return a.position - b.position || a.id - b.id;
    }
  };
  arr.sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    if (bundle.remindersFirst) {
      const ar = a.reminderAt != null ? 0 : 1;
      const br = b.reminderAt != null ? 0 : 1;
      if (ar !== br) return ar - br;
    }
    const primary = byMode(a, b);
    if (primary !== 0) return primary;
    if (bundle.completedLast && a.completed !== b.completed) return a.completed ? 1 : -1;
    return 0;
  });
  if (bundle.completedLast) {
    const open = arr.filter((n) => !n.completed);
    const done = arr.filter((n) => n.completed);
    // keep pinned done notes with the done group at the end, per bundle setting
    return [...open, ...done];
  }
  return arr;
}

export function BundleView({
  state,
  bundle,
  onBack,
  onOpenNote,
}: {
  state: State;
  bundle: Bundle;
  onBack: () => void;
  onOpenNote: (noteId: number) => void;
}) {
  const [boardMode, setBoardMode] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [filterTagIds, setFilterTagIds] = useState<number[]>([]);
  const [filterMode, setFilterMode] = useState<"inclusivo" | "exclusivo">("inclusivo");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [batchOpen, setBatchOpen] = useState(false);
  const [wheelTarget, setWheelTarget] = useState<"bundle" | Note | null>(null);
  const [menuNote, setMenuNote] = useState<Note | null>(null);
  const [confirmDeleteBundle, setConfirmDeleteBundle] = useState(false);
  const [templateName, setTemplateName] = useState(bundle.name);
  const [dragNoteId, setDragNoteId] = useState<number | null>(null);

  const createNote = useMut((args: Parameters<typeof api.createNote>[0]) => api.createNote(args));
  const batchCreate = useMut((args: Parameters<typeof api.batchCreateNotes>[0]) => api.batchCreateNotes(args));
  const updateNote = useMut((args: Parameters<typeof api.updateNote>[0]) => api.updateNote(args));
  const updateBundle = useMut((args: Parameters<typeof api.updateBundle>[0]) => api.updateBundle(args));
  const deleteBundle = useMut((args: { id: number }) => api.deleteBundle(args));
  const duplicateNote = useMut((args: Parameters<typeof api.duplicateNote>[0]) => api.duplicateNote(args));
  const setNoteTags = useMut((args: Parameters<typeof api.setNoteTags>[0]) => api.setNoteTags(args));
  const createTemplate = useMut((args: Parameters<typeof api.createTemplate>[0]) => api.createTemplate(args));
  const exportBundle = useMut((args: { bundleId: number }) => api.exportBundle(args));

  const bundleTags = useMemo(
    () =>
      state.tags
        .filter((t) => t.bundleId === bundle.id)
        .slice()
        .sort((a, b) => a.position - b.position || a.id - b.id),
    [state.tags, bundle.id],
  );
  const applicableTags = useMemo(
    () => state.tags.filter((t) => t.bundleId === bundle.id || t.bundleId === null),
    [state.tags, bundle.id],
  );

  const visibleNotes = useMemo(() => {
    let notes = state.notes.filter(
      (n) => n.bundleId === bundle.id && !n.trashed && (showArchived ? true : !n.archived),
    );
    if (filterTagIds.length) {
      notes = notes.filter((n) =>
        filterMode === "inclusivo"
          ? filterTagIds.some((id) => n.tagIds.includes(id))
          : filterTagIds.every((id) => n.tagIds.includes(id)),
      );
    }
    return sortNotes(notes, bundle);
  }, [state.notes, bundle, showArchived, filterTagIds, filterMode]);

  const hiddenByFilter = useMemo(() => {
    if (!filterTagIds.length) return 0;
    const total = state.notes.filter(
      (n) => n.bundleId === bundle.id && !n.trashed && (showArchived ? true : !n.archived),
    ).length;
    return total - visibleNotes.length;
  }, [state.notes, bundle.id, showArchived, filterTagIds, visibleNotes]);

  const exportNotes = useMemo(
    () =>
      state.notes
        .filter((n) => n.bundleId === bundle.id && !n.trashed)
        .map((n) => ({
          title: n.title,
          body: n.body,
          tagNames: state.tags.filter((t) => n.tagIds.includes(t.id)).map((t) => t.name),
          createdAt: n.createdAt,
          updatedAt: n.updatedAt,
        })),
    [state.notes, state.tags, bundle.id],
  );

  const topTagOf = (note: Note) => {
    const owned = bundleTags.filter((t) => note.tagIds.includes(t.id));
    return owned[0] ?? null;
  };

  const grouped = useMemo(() => {
    if (!bundle.groupByTag || boardMode) return null;
    const sections = new Map<string, { label: string; color: string | null; notes: Note[] }>();
    for (const note of visibleNotes) {
      const tag = topTagOf(note);
      const key = tag ? `tag-${tag.id}` : "sin-etiqueta";
      if (!sections.has(key)) {
        sections.set(key, {
          label: tag ? tag.name : "Sin etiqueta",
          color: tag?.color ?? null,
          notes: [],
        });
      }
      sections.get(key)?.notes.push(note);
    }
    return [...sections.values()];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleNotes, bundle.groupByTag, boardMode, bundleTags]);

  const moveInColumn = (note: Note, columnTagId: number | null) => {
    const bundleTagIds = bundleTags.map((t) => t.id);
    let next = note.tagIds.filter((id) => !bundleTagIds.includes(id));
    if (columnTagId != null) next = [...next, columnTagId];
    setNoteTags.mutate({ noteId: note.id, tagIds: next });
  };

  const swapPosition = (note: Note, dir: -1 | 1) => {
    const idx = visibleNotes.findIndex((n) => n.id === note.id);
    const other = visibleNotes[idx + dir];
    if (!other) return;
    updateNote.mutate({ id: note.id, position: other.position });
    updateNote.mutate({ id: other.id, position: note.position });
  };

  const renderCard = (note: Note, rank: number) => (
    <NoteCard
      key={note.id}
      note={note}
      bundle={bundle}
      state={state}
      rank={bundle.rankNumbers ? rank : null}
      compact={bundle.viewMode === "compacta"}
      onOpen={() => onOpenNote(note.id)}
      onMenu={() => setMenuNote(note)}
      onToggleComplete={(v) => updateNote.mutate({ id: note.id, completed: v })}
      onMoveUp={bundle.sortMode === "manual" ? () => swapPosition(note, -1) : undefined}
      onMoveDown={bundle.sortMode === "manual" ? () => swapPosition(note, 1) : undefined}
    />
  );

  const columns = useMemo(() => {
    const cols: { tagId: number | null; label: string; color: string | null; notes: Note[] }[] =
      bundleTags.map((t) => ({ tagId: t.id, label: t.name, color: t.color, notes: [] }));
    const backlog: Note[] = [];
    for (const note of visibleNotes) {
      const tag = topTagOf(note);
      if (tag) {
        cols.find((c) => c.tagId === tag.id)?.notes.push(note);
      } else {
        backlog.push(note);
      }
    }
    return { cols, backlog };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleNotes, bundleTags]);

  return (
    <div className="mx-auto w-full max-w-5xl px-4 pb-24">
      <div className="pt-3">
        <button type="button" onClick={onBack} className="flex items-center gap-1 rounded-full px-2 py-1 font-bold" style={{ color: "var(--accent)" }}>
          <ArrowLeft size={20} aria-hidden /> Bundles
        </button>
      </div>
      <header className="mt-2 flex items-start gap-3">
        <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl text-white" style={{ background: bundle.color }}>
          <BundleIconView name={bundle.icon} size={28} color="#fff" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-extrabold leading-tight">
            {bundle.name}
            {bundle.isExample ? (
              <span className="ml-2 align-middle text-xs font-bold" style={{ color: "var(--dim)" }}>
                EJEMPLO
              </span>
            ) : null}
          </h1>
          {bundle.description ? (
            <p className="text-sm" style={{ color: "var(--dim)" }}>
              {bundle.description}
            </p>
          ) : null}
          <p className="text-xs" style={{ color: "var(--dim)" }}>
            {visibleNotes.length} nota{visibleNotes.length === 1 ? "" : "s"}
          </p>
        </div>
      </header>

      <div className="mt-3 grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() =>
            createNote.mutate(
              { bundleId: bundle.id, title: "", body: "" },
              { onSuccess: (r) => onOpenNote(r.id) },
            )
          }
          className="col-span-2 flex min-h-[2.75rem] items-center justify-center gap-1.5 rounded-2xl px-4 py-2 font-bold text-white"
          style={primaryBtn}
        >
          <Plus size={18} aria-hidden /> Nota nueva
        </button>
        <button type="button" onClick={() => setBatchOpen(true)} className="flex min-h-[2.75rem] items-center justify-center gap-1.5 whitespace-nowrap rounded-2xl px-3 py-2 text-sm font-bold" style={ghostBtn}>
          <Layers size={17} aria-hidden /> Crear muchas
        </button>
        <button
          type="button"
          aria-pressed={boardMode}
          onClick={() => setBoardMode(!boardMode)}
          className="flex min-h-[2.75rem] items-center justify-center gap-1.5 whitespace-nowrap rounded-2xl px-3 py-2 text-sm font-bold"
          style={boardMode ? primaryBtn : ghostBtn}
        >
          <KanbanSquare size={17} aria-hidden /> Tablero
        </button>
        <button type="button" onClick={() => setWheelTarget("bundle")} className="flex min-h-[2.75rem] items-center justify-center gap-1.5 whitespace-nowrap rounded-2xl px-3 py-2 text-sm font-bold" style={ghostBtn}>
          <CircleDot size={17} aria-hidden /> Rueda
        </button>
        <button type="button" aria-label="Ajustes del bundle" onClick={() => setSettingsOpen(true)} className="flex min-h-[2.75rem] items-center justify-center gap-1.5 whitespace-nowrap rounded-2xl px-3 py-2 text-sm font-bold" style={ghostBtn}>
          <Settings2 size={17} aria-hidden /> Ajustes
        </button>
      </div>

      {!boardMode ? (
        <>
          <div
            className="mt-4 rounded-3xl p-3"
            style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
          >
            <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-full p-1" style={{ background: "var(--surface-alt)" }} role="group" aria-label="Vista de las notas">
              {(
                [
                  { value: "compacta", icon: <Rows3 size={16} aria-hidden />, label: "Compacta" },
                  { value: "cuadricula", icon: <LayoutGrid size={16} aria-hidden />, label: "Cuadrícula" },
                  { value: "tarjetas", icon: <List size={16} aria-hidden />, label: "Tarjetas" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={bundle.viewMode === opt.value}
                  aria-label={`Vista ${opt.label}`}
                  onClick={() => updateBundle.mutate({ id: bundle.id, viewMode: opt.value })}
                  className="flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold"
                  style={
                    bundle.viewMode === opt.value
                      ? { background: "var(--surface)", color: "var(--text)" }
                      : { color: "var(--dim)" }
                  }
                >
                  {opt.icon} {opt.label}
                </button>
              ))}
            </div>
            <label className="flex items-center gap-2 text-sm font-semibold">
              Orden
              <select
                aria-label="Orden de las notas"
                value={bundle.sortMode}
                onChange={(e) => updateBundle.mutate({ id: bundle.id, sortMode: e.target.value })}
                className="rounded-full px-3 py-2 text-sm"
                style={inputStyle}
              >
                {SORT_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-2 text-sm font-semibold">
              <input
                type="checkbox"
                checked={showArchived}
                onChange={(e) => setShowArchived(e.target.checked)}
                className="h-5 w-5 accent-[var(--accent)]"
              />
              Ver archivadas
            </label>
          </div>

          {applicableTags.length > 0 ? (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="text-xs font-extrabold" style={{ color: "var(--dim)" }}>
                FILTRAR:
              </span>
              {applicableTags.map((tag) => {
                const active = filterTagIds.includes(tag.id);
                return (
                  <button
                    key={tag.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      setFilterTagIds(active ? filterTagIds.filter((id) => id !== tag.id) : [...filterTagIds, tag.id])
                    }
                    className="rounded-full px-3 py-1 text-xs font-bold"
                    style={{
                      background: active ? tag.color : "var(--surface-alt)",
                      color: active ? "#fff" : "var(--text)",
                    }}
                  >
                    {tag.name}
                  </button>
                );
              })}
              {filterTagIds.length > 0 ? (
                <>
                  <div className="flex rounded-full p-0.5" style={{ background: "var(--surface-alt)" }} role="group" aria-label="Modo del filtro">
                    {(["inclusivo", "exclusivo"] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        aria-pressed={filterMode === m}
                        onClick={() => setFilterMode(m)}
                        className="rounded-full px-2.5 py-1 text-xs font-bold"
                        style={filterMode === m ? { background: "var(--surface)" } : { color: "var(--dim)" }}
                      >
                        {m === "inclusivo" ? "Cualquiera" : "Todas"}
                      </button>
                    ))}
                  </div>
                  <button type="button" onClick={() => setFilterTagIds([])} className="text-xs font-bold" style={{ color: "var(--accent)" }}>
                    Quitar filtro
                  </button>
                  {hiddenByFilter > 0 ? (
                    <span className="text-xs font-semibold" style={{ color: "var(--dim)" }}>
                      {hiddenByFilter} nota{hiddenByFilter === 1 ? "" : "s"} oculta{hiddenByFilter === 1 ? "" : "s"} por el filtro
                    </span>
                  ) : null}
                </>
              ) : null}
            </div>
          ) : null}
          </div>

          {visibleNotes.length === 0 ? (
            <div className="mt-10 rounded-3xl p-8 text-center" style={{ background: "var(--surface)", border: "1px dashed var(--border)" }}>
              <p className="font-bold">Este bundle está vacío.</p>
              <p className="mt-1 text-sm" style={{ color: "var(--dim)" }}>
                Crea tu primera nota con el botón «Nota nueva» o pega una lista con «Crear muchas».
              </p>
            </div>
          ) : grouped ? (
            grouped.map((section) => (
              <section key={section.label} className="mt-6">
                <h2 className="mb-2 flex items-center gap-2 text-sm font-extrabold">
                  {section.color ? <span className="h-3 w-3 rounded-full" style={{ background: section.color }} /> : null}
                  {section.label}
                </h2>
                <div className={bundle.viewMode === "cuadricula" ? "grid grid-cols-2 gap-3 sm:grid-cols-3" : "space-y-3"}>
                  {section.notes.map((n, i) => renderCard(n, i + 1))}
                </div>
              </section>
            ))
          ) : (
            <div className={`mt-5 ${bundle.viewMode === "cuadricula" ? "grid grid-cols-2 gap-3 sm:grid-cols-3" : "space-y-3"}`}>
              {visibleNotes.map((n, i) => renderCard(n, i + 1))}
            </div>
          )}
        </>
      ) : (
        <div className="mt-5 flex gap-3 overflow-x-auto pb-4">
          {columns.cols.map((col) => (
            <BoardColumn
              key={col.label}
              label={col.label}
              color={col.color}
              notes={col.notes}
              hideHeader={bundle.hideColumnHeaders}
              onDropNote={(noteId) => {
                const note = state.notes.find((n) => n.id === noteId);
                if (note) moveInColumn(note, col.tagId);
              }}
              onDragStart={setDragNoteId}
              dragNoteId={dragNoteId}
              onOpen={onOpenNote}
              columns={columns.cols}
              backlogLabel="Sin etiqueta"
              onMoveSelect={(note, tagId) => moveInColumn(note, tagId)}
            />
          ))}
          {!(bundle.hideEmptyBacklog && columns.backlog.length === 0) ? (
            <BoardColumn
              label="Sin etiqueta"
              color={null}
              notes={columns.backlog}
              hideHeader={bundle.hideColumnHeaders}
              onDropNote={(noteId) => {
                const note = state.notes.find((n) => n.id === noteId);
                if (note) moveInColumn(note, null);
              }}
              onDragStart={setDragNoteId}
              dragNoteId={dragNoteId}
              onOpen={onOpenNote}
              columns={columns.cols}
              backlogLabel="Sin etiqueta"
              onMoveSelect={(note, tagId) => moveInColumn(note, tagId)}
            />
          ) : null}
          {bundleTags.length === 0 ? (
            <p className="text-sm" style={{ color: "var(--dim)" }}>
              El tablero usa las etiquetas del bundle como columnas. Crea etiquetas en Ajustes del bundle.
            </p>
          ) : null}
        </div>
      )}

      {batchOpen ? (
        <BatchSheet
          onClose={() => setBatchOpen(false)}
          onCreate={(items, asTitle) =>
            batchCreate.mutate({ bundleId: bundle.id, items, asTitle }, { onSuccess: () => setBatchOpen(false) })
          }
        />
      ) : null}

      {settingsOpen ? (
        <Sheet title={`Ajustes de ${bundle.name}`} icon={<Settings2 size={20} aria-hidden />} onClose={() => setSettingsOpen(false)} wide>
          <BundleSettings
            state={state}
            bundle={bundle}
            templateName={templateName}
            setTemplateName={setTemplateName}
            onSaveTemplate={(includeNotes) =>
              createTemplate.mutate({
                bundleId: bundle.id,
                name: templateName.trim() || bundle.name,
                includeNotes,
              })
            }
            onExportJson={() =>
              exportBundle.mutate(
                { bundleId: bundle.id },
                {
                  onSuccess: (r) => {
                    const blob = new Blob([r.data], { type: "application/json" });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement("a");
                    a.href = url;
                    a.download = `${bundle.name.replace(/\s+/g, "-").toLowerCase()}.atlas.json`;
                    a.click();
                    setTimeout(() => URL.revokeObjectURL(url), 3000);
                  },
                },
              )
            }
            onDeleteBundle={() => setConfirmDeleteBundle(true)}
          />
        </Sheet>
      ) : null}

      {menuNote ? (
        <Sheet title={menuNote.title || "Sin título"} icon={<FileText size={20} aria-hidden />} onClose={() => setMenuNote(null)}>
          <div className="space-y-1">
            <MenuBtn
              icon={<Pin size={18} aria-hidden />}
              label={menuNote.pinned ? "Desfijar" : "Fijar arriba"}
              onClick={() => {
                updateNote.mutate({ id: menuNote.id, pinned: !menuNote.pinned });
                setMenuNote(null);
              }}
            />
            <MenuBtn
              icon={<Copy size={18} aria-hidden />}
              label="Duplicar"
              onClick={() => {
                duplicateNote.mutate({ id: menuNote.id, targetBundleId: null });
                setMenuNote(null);
              }}
            />
            <MenuBtn
              icon={<Download size={18} aria-hidden />}
              label="Convertir con la rueda"
              onClick={() => {
                setWheelTarget(menuNote);
                setMenuNote(null);
              }}
            />
            <MenuBtn
              icon={<Archive size={18} aria-hidden />}
              label={menuNote.archived ? "Desarchivar" : "Archivar"}
              onClick={() => {
                updateNote.mutate({ id: menuNote.id, archived: !menuNote.archived });
                setMenuNote(null);
              }}
            />
            <MenuBtn
              icon={<Trash2 size={18} aria-hidden />}
              label="A la papelera"
              danger
              onClick={() => {
                updateNote.mutate({ id: menuNote.id, trashed: true });
                setMenuNote(null);
              }}
            />
          </div>
        </Sheet>
      ) : null}

      {wheelTarget === "bundle" ? (
        <Wheel
          title={bundle.name}
          subtitle={`${exportNotes.length} notas`}
          options={BUNDLE_WHEEL_OPTIONS}
          onClose={() => setWheelTarget(null)}
          onSelect={(key) => {
            void downloadBundleAs(bundle, exportNotes, key);
            setWheelTarget(null);
          }}
        />
      ) : wheelTarget ? (
        <Wheel
          title={wheelTarget.title || "Sin título"}
          subtitle={bundle.name}
          options={NOTE_WHEEL_OPTIONS}
          onClose={() => setWheelTarget(null)}
          onSelect={(key) => {
            void downloadSourceAs(noteSource(wheelTarget), key);
            setWheelTarget(null);
          }}
        />
      ) : null}

      {confirmDeleteBundle ? (
        <Confirm
          title={`Borrar «${bundle.name}»`}
          message="Se borrará el bundle con todas sus notas y etiquetas. Esto no se puede deshacer."
          confirmLabel="Borrar bundle"
          icon={<Trash2 size={20} aria-hidden />}
          onCancel={() => setConfirmDeleteBundle(false)}
          onConfirm={() => {
            deleteBundle.mutate({ id: bundle.id });
            setConfirmDeleteBundle(false);
            setSettingsOpen(false);
            onBack();
          }}
        />
      ) : null}
    </div>
  );
}

function NoteCard({
  note,
  bundle,
  state,
  rank,
  compact,
  onOpen,
  onMenu,
  onToggleComplete,
  onMoveUp,
  onMoveDown,
}: {
  note: Note;
  bundle: Bundle;
  state: State;
  rank: number | null;
  compact: boolean;
  onOpen: () => void;
  onMenu: () => void;
  onToggleComplete: (v: boolean) => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
}) {
  const tags = state.tags.filter((t) => note.tagIds.includes(t.id));
  const hasTask = tags.some((t) => t.isTask);
  const excerpt = stripMarkdown(note.body).slice(0, compact ? 90 : 220);
  return (
    <article
      className="relative rounded-3xl p-3"
      style={{
        background: note.color && bundle.coloredNotes ? note.color : "var(--surface)",
        border: "1px solid var(--border)",
        opacity: note.archived ? 0.65 : 1,
      }}
    >
      <button type="button" onClick={onOpen} className="block w-full text-left" aria-label={`Abrir nota ${note.title || "sin título"}`}>
        <div className="flex items-start gap-2 pr-8">
          {rank != null ? (
            <span className="text-xs font-extrabold" style={{ color: "var(--dim)" }}>
              {rank}.
            </span>
          ) : null}
          {(hasTask || note.completed) && !compact ? (
            <input
              type="checkbox"
              aria-label={`Marcar «${note.title || "nota"}» como completa`}
              checked={note.completed}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => onToggleComplete(e.target.checked)}
              className="mt-1 h-5 w-5 shrink-0 accent-[var(--sage)]"
            />
          ) : null}
          <h3
            className="min-w-0 flex-1 font-extrabold leading-snug"
            style={{
              textDecoration: note.completed ? "line-through" : "none",
              color: note.completed ? "var(--dim)" : "var(--text)",
            }}
          >
            {note.title || "Sin título"}
          </h3>
          {note.pinned ? <Pin size={15} aria-hidden style={{ color: "var(--accent)" }} className="mt-1 shrink-0" /> : null}
        </div>
        {excerpt ? (
          <p className="mt-1 block overflow-hidden text-sm" style={{ color: "var(--dim)", maxHeight: "4.05em" }}>
            {excerpt}
          </p>
        ) : null}
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {note.reminderAt ? (
            <span
              className="flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold"
              style={{
                background: isOverdue(note) ? "var(--danger)" : "var(--surface-alt)",
                color: isOverdue(note) ? "#fff" : "var(--text)",
              }}
            >
              <Bell size={11} aria-hidden /> {reminderLabel(note)}
              {note.reminderPersistent ? " · fijo" : ""}
            </span>
          ) : null}
          {tags.map((tag) =>
            bundle.compactTags ? (
              <span key={tag.id} className="flex items-center gap-1 text-xs font-bold" style={{ color: tag.color }}>
                <span className="h-2 w-2 rounded-full" style={{ background: tag.color }} />
                {tag.name}
              </span>
            ) : (
              <span key={tag.id} className="rounded-full px-2 py-0.5 text-xs font-bold text-white" style={{ background: tag.color }}>
                {tag.name}
              </span>
            ),
          )}
          {bundle.showTimestamps ? (
            <span className="text-xs" style={{ color: "var(--dim)" }}>
              {formatDateTime(note.updatedAt)}
            </span>
          ) : null}
          {note.archived ? (
            <span className="text-xs font-bold" style={{ color: "var(--dim)" }}>
              Archivada
            </span>
          ) : null}
        </div>
      </button>
      <div className="absolute right-2 top-2 flex">
        {onMoveUp ? (
          <button type="button" aria-label="Subir nota" onClick={onMoveUp} className="rounded-full p-1.5" style={{ color: "var(--dim)" }}>
            <ArrowUp size={15} aria-hidden />
          </button>
        ) : null}
        {onMoveDown ? (
          <button type="button" aria-label="Bajar nota" onClick={onMoveDown} className="rounded-full p-1.5" style={{ color: "var(--dim)" }}>
            <ArrowDown size={15} aria-hidden />
          </button>
        ) : null}
        <button type="button" aria-label={`Acciones de la nota ${note.title || ""}`} onClick={onMenu} className="rounded-full p-1.5" style={{ color: "var(--dim)" }}>
          <MoreVertical size={17} aria-hidden />
        </button>
      </div>
      {note.completed && compact ? (
        <span className="absolute bottom-3 right-3 flex items-center gap-1 text-xs font-bold" style={{ color: "var(--sage)" }}>
          <Check size={13} aria-hidden /> Hecha
        </span>
      ) : null}
    </article>
  );
}

function BoardColumn({
  label,
  color,
  notes,
  hideHeader,
  onDropNote,
  onDragStart,
  dragNoteId,
  onOpen,
  columns,
  backlogLabel,
  onMoveSelect,
}: {
  label: string;
  color: string | null;
  notes: Note[];
  hideHeader: boolean;
  onDropNote: (noteId: number) => void;
  onDragStart: (id: number | null) => void;
  dragNoteId: number | null;
  onOpen: (id: number) => void;
  columns: { tagId: number | null; label: string }[];
  backlogLabel: string;
  onMoveSelect: (note: Note, tagId: number | null) => void;
}) {
  const [over, setOver] = useState(false);
  return (
    <section
      className="flex w-64 shrink-0 flex-col rounded-3xl p-3"
      style={{ background: "var(--surface)", border: over ? "2px dashed var(--accent)" : "1px solid var(--border)" }}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        if (dragNoteId != null) onDropNote(dragNoteId);
        onDragStart(null);
      }}
    >
      {!hideHeader ? (
        <h2 className="mb-2 flex items-center gap-2 px-1 text-sm font-extrabold">
          {color ? <span className="h-3 w-3 rounded-full" style={{ background: color }} /> : null}
          {label}
          <span className="text-xs font-bold" style={{ color: "var(--dim)" }}>
            {notes.length}
          </span>
        </h2>
      ) : null}
      <div className="space-y-2">
        {notes.map((note) => (
          <div
            key={note.id}
            draggable
            onDragStart={() => onDragStart(note.id)}
            onDragEnd={() => onDragStart(null)}
            className="cursor-grab rounded-2xl p-3"
            style={{ background: "var(--surface-alt)", border: "1px solid var(--border)" }}
          >
            <button type="button" onClick={() => onOpen(note.id)} className="block w-full text-left" aria-label={`Abrir nota ${note.title || "sin título"}`}>
              <p className="font-bold leading-snug" style={{ textDecoration: note.completed ? "line-through" : "none" }}>
                {note.title || "Sin título"}
              </p>
              <p className="mt-0.5 block overflow-hidden text-xs" style={{ color: "var(--dim)", maxHeight: "2.7em" }}>
                {stripMarkdown(note.body).slice(0, 90)}
              </p>
            </button>
            <label className="mt-2 block text-xs font-semibold" style={{ color: "var(--dim)" }}>
              Columna
              <select
                aria-label={`Columna de la nota ${note.title || ""}`}
                value={label}
                onChange={(e) => {
                  const target = e.target.value;
                  if (target === backlogLabel) onMoveSelect(note, null);
                  else {
                    const col = columns.find((c) => c.label === target);
                    if (col) onMoveSelect(note, col.tagId);
                  }
                }}
                className="mt-1 w-full rounded-lg px-2 py-1.5 text-xs"
                style={inputStyle}
              >
                {[...columns.map((c) => c.label), backlogLabel].map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
          </div>
        ))}
        {notes.length === 0 ? (
          <p className="px-1 py-3 text-center text-xs" style={{ color: "var(--dim)" }}>
            Arrastra notas aquí.
          </p>
        ) : null}
      </div>
    </section>
  );
}

function BatchSheet({
  onClose,
  onCreate,
}: {
  onClose: () => void;
  onCreate: (items: string[], asTitle: boolean) => void;
}) {
  const [text, setText] = useState("");
  const [asTitle, setAsTitle] = useState(true);
  const items = useMemo(() => {
    if (!text.trim()) return [];
    const parts = text.includes("\n") ? text.split("\n") : text.split(",");
    return parts.map((p) => p.trim()).filter(Boolean);
  }, [text]);
  return (
    <Sheet title="Crear muchas notas de una vez" icon={<Layers size={20} aria-hidden />} onClose={onClose}>
      <p className="text-sm" style={{ color: "var(--dim)" }}>
        Pega texto separado por líneas o por comas. Se creará una nota por cada pieza.
      </p>
      <label className="mt-3 block text-sm font-bold" htmlFor="batch-text">Texto</label>
      <textarea
        id="batch-text"
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={7}
        placeholder={"Leche\nPan\nHuevos\n\no bien: Leche, Pan, Huevos"}
        className="mt-1 w-full rounded-2xl px-3 py-2"
        style={inputStyle}
      />
      <div className="mt-3 space-y-1" role="radiogroup" aria-label="Crear cada pieza como">
        <label className="flex items-center gap-2 text-sm font-semibold">
          <input type="radio" name="batch-mode" checked={asTitle} onChange={() => setAsTitle(true)} className="h-5 w-5 accent-[var(--accent)]" />
          Cada pieza como título de la nota
        </label>
        <label className="flex items-center gap-2 text-sm font-semibold">
          <input type="radio" name="batch-mode" checked={!asTitle} onChange={() => setAsTitle(false)} className="h-5 w-5 accent-[var(--accent)]" />
          Cada pieza como cuerpo de la nota
        </label>
      </div>
      <button
        type="button"
        disabled={items.length === 0}
        onClick={() => onCreate(items, asTitle)}
        className="mt-4 w-full rounded-full px-4 py-2.5 font-bold text-white disabled:opacity-40"
        style={primaryBtn}
      >
        Crear {items.length} nota{items.length === 1 ? "" : "s"}
      </button>
    </Sheet>
  );
}

function MenuBtn({
  icon,
  label,
  onClick,
  danger,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-left font-semibold"
      style={{ color: danger ? "var(--danger)" : "var(--text)" }}
    >
      {icon} {label}
    </button>
  );
}

function BundleSettings({
  state,
  bundle,
  templateName,
  setTemplateName,
  onSaveTemplate,
  onExportJson,
  onDeleteBundle,
}: {
  state: State;
  bundle: Bundle;
  templateName: string;
  setTemplateName: (v: string) => void;
  onSaveTemplate: (includeNotes: boolean) => void;
  onExportJson: () => void;
  onDeleteBundle: () => void;
}) {
  const updateBundle = useMut((args: Parameters<typeof api.updateBundle>[0]) => api.updateBundle(args));
  const [name, setName] = useState(bundle.name);
  const [icon, setIcon] = useState(bundle.icon);
  const [color, setColor] = useState(bundle.color);
  const [description, setDescription] = useState(bundle.description);
  const [templateSaved, setTemplateSaved] = useState(false);
  const [includeNotes, setIncludeNotes] = useState(true);

  return (
    <div className="space-y-6">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          updateBundle.mutate({ id: bundle.id, name: name.trim() || bundle.name, icon, color, description });
        }}
      >
        <div>
          <label className="mb-1 block text-sm font-bold" htmlFor="bundle-name">Nombre</label>
          <input id="bundle-name" {...FIELDS.updateBundle.name} value={name} onChange={(e) => setName(e.target.value)} className="w-full rounded-xl px-3 py-2" style={inputStyle} />
        </div>
        <div>
          <label className="mb-1 block text-sm font-bold" htmlFor="bundle-desc">Descripción (opcional)</label>
          <input id="bundle-desc" {...FIELDS.updateBundle.description} value={description} onChange={(e) => setDescription(e.target.value)} className="w-full rounded-xl px-3 py-2" style={inputStyle} />
        </div>
        <IconGrid value={icon} onChange={setIcon} color={color} />
        <ColorRow label="Color del bundle" value={color} onChange={setColor} colors={BUNDLE_COLORS} />
        <div>
          <label className="mb-1 block text-sm font-bold" htmlFor="bundle-group">Grupo</label>
          <select
            id="bundle-group"
            value={bundle.groupId ?? ""}
            onChange={(e) =>
              updateBundle.mutate({ id: bundle.id, groupId: e.target.value === "" ? null : Number(e.target.value) })
            }
            className="w-full rounded-xl px-3 py-2"
            style={inputStyle}
          >
            <option value="">Sin grupo</option>
            {state.groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className="w-full rounded-full px-4 py-2.5 font-bold text-white" style={primaryBtn}>
          Guardar nombre, icono y color
        </button>
      </form>

      <section>
        <h3 className="text-sm font-extrabold">Presentación de las notas</h3>
        <Toggle label="Recordatorios primero" checked={bundle.remindersFirst} onChange={(v) => updateBundle.mutate({ id: bundle.id, remindersFirst: v })} />
        <Toggle label="Agrupar por etiqueta principal" checked={bundle.groupByTag} onChange={(v) => updateBundle.mutate({ id: bundle.id, groupByTag: v })} />
        <Toggle label="Completadas al fondo" checked={bundle.completedLast} onChange={(v) => updateBundle.mutate({ id: bundle.id, completedLast: v })} />
        <Toggle label="Notas de colores" hint="Cada nota puede llevar su propio color de fondo." checked={bundle.coloredNotes} onChange={(v) => updateBundle.mutate({ id: bundle.id, coloredNotes: v })} />
        <Toggle label="Etiquetas compactas" hint="Puntos de color en vez de pastillas." checked={bundle.compactTags} onChange={(v) => updateBundle.mutate({ id: bundle.id, compactTags: v })} />
        <Toggle label="Números de rango" checked={bundle.rankNumbers} onChange={(v) => updateBundle.mutate({ id: bundle.id, rankNumbers: v })} />
        <Toggle label="Mostrar hora de edición" checked={bundle.showTimestamps} onChange={(v) => updateBundle.mutate({ id: bundle.id, showTimestamps: v })} />
        <Toggle label="Abrir las notas en modo lectura" hint="Las notas de este bundle se abren ya hechas lectura; editar es un toque." checked={bundle.openInReading} onChange={(v) => updateBundle.mutate({ id: bundle.id, openInReading: v })} />
      </section>

      <section>
        <h3 className="text-sm font-extrabold">Tablero</h3>
        <Toggle label="Ocultar la columna «Sin etiqueta» cuando está vacía" checked={bundle.hideEmptyBacklog} onChange={(v) => updateBundle.mutate({ id: bundle.id, hideEmptyBacklog: v })} />
        <Toggle label="Ocultar los encabezados de columna" checked={bundle.hideColumnHeaders} onChange={(v) => updateBundle.mutate({ id: bundle.id, hideColumnHeaders: v })} />
      </section>

      <TagManager state={state} bundleId={bundle.id} heading="Etiquetas de este bundle" />

      <section className="space-y-3">
        <h3 className="text-sm font-extrabold">Plantilla y respaldo</h3>
        <label className="block text-sm font-bold" htmlFor="tpl-bundle-name">Nombre de la plantilla</label>
        <div className="flex gap-2">
          <input id="tpl-bundle-name" {...FIELDS.createTemplate.name} value={templateName} onChange={(e) => setTemplateName(e.target.value)} className="flex-1 rounded-xl px-3 py-2" style={inputStyle} />
          <button
            type="button"
            onClick={() => {
              onSaveTemplate(includeNotes);
              setTemplateSaved(true);
              setTimeout(() => setTemplateSaved(false), 1500);
            }}
            className="flex items-center gap-1.5 rounded-full px-4 py-2 font-bold"
            style={ghostBtn}
          >
            <Save size={16} aria-hidden /> {templateSaved ? "Guardada" : "Guardar"}
          </button>
        </div>
        <Toggle
          label="Incluir las notas actuales en la plantilla"
          hint="Sin marcar, la plantilla guarda solo los ajustes y las etiquetas del bundle."
          checked={includeNotes}
          onChange={setIncludeNotes}
        />
        <button type="button" onClick={onExportJson} className="flex w-full items-center justify-center gap-2 rounded-full px-4 py-2.5 font-bold" style={ghostBtn}>
          <Download size={16} aria-hidden /> Exportar este bundle (JSON)
        </button>
      </section>

      <section className="space-y-2 border-t pt-4" style={{ borderColor: "var(--border)" }}>
        <button
          type="button"
          onClick={() => updateBundle.mutate({ id: bundle.id, archived: !bundle.archived })}
          className="w-full rounded-full px-4 py-2.5 font-bold"
          style={ghostBtn}
        >
          {bundle.archived ? "Desarchivar bundle" : "Archivar bundle"}
        </button>
        <button type="button" onClick={onDeleteBundle} className="w-full rounded-full px-4 py-2.5 font-bold text-white" style={{ background: "var(--danger)" }}>
          Borrar bundle para siempre
        </button>
      </section>
    </div>
  );
}
