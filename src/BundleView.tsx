import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import {
  AlignLeft, Archive, ArchiveRestore, Bell, BellRing, Check, CheckCheck, Copy, Disc3, Download, FileText, FolderInput,
  GripVertical, KanbanSquare, Layers, LayoutGrid, List, ListChecks, ListOrdered, MoreVertical, Pin, PinOff, Plus, Rows3, Save, Search, Settings2,
  Smartphone, Tags as TagsIcon, Trash2, Upload, X,
} from "lucide-react";
import { SendSheet, TagButtons, TagSheet, useTagButtons, type TagButton } from "./Actions";
import { api } from "./api";
import { CardFiles, SaveSheet, TagPick } from "./Attach";
import { bundleSource, noteSource } from "./convert";
import { excerpt } from "./docs";
import { GroupSelect, deleteMessage } from "./Home";
import {
  BUNDLE_COLORS, countLabel, fold, formatDateTime, isOverdue, noteName, plural, previewText, reminderCount, reminderLabel, saveJson, tagsFor,
  type Bundle, type Note, type State, type Tag,
} from "./lib";
import { go, up, useOverlay } from "./nav";
import { Over } from "./Over";
import { carrying, startCarry, useFileDrop, usePanes } from "./Panes";
import { pinShortcut } from "./phone";
import { ReminderSheet } from "./Reminders";
import { can } from "./shell";
import { SortList } from "./Sort";
import {
  BackButton, BundleIconView, ColorRow, Confirm, Contours, Field, Fold, IconGrid, MenuRow, Segmented, Sheet, Toggle, coverStyle, tagStyle,
  useMut, useSay,
} from "./ui";
import { TagManager } from "./Tags";
import { Wheel } from "./Wheel";

const SORT_OPTIONS: { value: string; label: string }[] = [
  { value: "manual", label: "A tu orden" },
  { value: "creacion-nuevo", label: "Nuevas primero" },
  { value: "creacion-viejo", label: "Viejas primero" },
  { value: "edicion-nuevo", label: "Edición reciente" },
  { value: "edicion-viejo", label: "Edición antigua" },
  { value: "alfabetico", label: "De la A a la Z" },
  { value: "alfabetico-inverso", label: "De la Z a la A" },
];

/** Notas con el mismo rango se ordenan entre sí; el rango manda siempre. */
function rank(n: Note, b: Bundle): string {
  return [b.completedLast && n.completed ? 1 : 0, n.pinned ? 0 : 1, b.remindersFirst && n.reminderAt == null ? 1 : 0].join("");
}

export function sortNotes(notes: Note[], bundle: Bundle): Note[] {
  const by = (a: Note, b: Note): number => {
    switch (bundle.sortMode) {
      case "creacion-nuevo": return b.createdAt.localeCompare(a.createdAt);
      case "creacion-viejo": return a.createdAt.localeCompare(b.createdAt);
      case "edicion-nuevo": return b.updatedAt.localeCompare(a.updatedAt);
      case "edicion-viejo": return a.updatedAt.localeCompare(b.updatedAt);
      case "alfabetico": return (a.title || a.body).localeCompare(b.title || b.body, "es");
      case "alfabetico-inverso": return (b.title || b.body).localeCompare(a.title || a.body, "es");
      default: return a.position - b.position || a.id - b.id;
    }
  };
  return notes.slice().sort((a, b) => rank(a, bundle).localeCompare(rank(b, bundle)) || by(a, b) || a.id - b.id);
}

/** Etiquetas que son columna del tablero, en su orden. */
export function boardTags(state: State, b: Bundle): Tag[] {
  if (!b.boardColumns) return state.tags.filter((t) => t.bundleId === b.id);
  return b.boardColumns.map((id) => state.tags.find((t) => t.id === id)).filter((t) => t != null);
}

export function BundleView({ state, bundle, openId = null }: { state: State; bundle: Bundle; openId?: number | null }) {
  const board = bundle.board;
  const [ordering, setOrdering] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [filter, setFilter] = useState<number[]>([]);
  const [matchAll, setMatchAll] = useState(false);
  const [query, setQuery] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [batchOpen, setBatchOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState<File[] | null>(null);
  const files = useFileDrop(setUploadOpen);
  const [wheel, setWheel] = useState<"bundle" | Note | null>(null);
  const [menuId, setMenuId] = useState<number | null>(null);
  const [remindId, setRemindId] = useState<number | null>(null);
  const [sendIds, setSendIds] = useState<number[] | null>(null);
  const [tagIds, setTagIds] = useState<number[] | null>(null);
  const [picked, setPicked] = useState<number[] | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const say = useSay();

  const createNote = useMut(api.createNote);
  const batchCreate = useMut(api.batchCreateNotes);
  const updateNote = useMut(api.updateNote);
  const updateBundle = useMut(api.updateBundle);
  const deleteBundle = useMut(api.deleteBundle);
  const duplicateNote = useMut(api.duplicateNote);
  const setNoteTags = useMut(api.setNoteTags);
  const reorderNotes = useMut(api.reorderNotes);
  const { of: tagButtons, sheet: tagSheet } = useTagButtons(state, bundle);

  const own = useMemo(() => state.tags.filter((t) => t.bundleId === bundle.id), [state.tags, bundle.id]);
  const tags = useMemo(() => tagsFor(state, bundle), [state, bundle]);
  const columnTags = useMemo(() => boardTags(state, bundle), [state, bundle]);
  const inBundle = useMemo(() => state.notes.filter((n) => n.bundleId === bundle.id && !n.trashed), [state.notes, bundle.id]);
  const archivedCount = inBundle.filter((n) => n.archived).length;
  const q = fold((query ?? "").trim());
  const reachable = (showArchived ? inBundle : inBundle.filter((n) => !n.archived))
    .filter((n) => !q || fold(`${n.title}\n${n.body}\n${n.attachments.map((a) => a.name ?? a.url).join("\n")}`).includes(q));
  // Una etiqueta borrada no puede seguir filtrando.
  const activeFilter = filter.filter((id) => tags.some((t) => t.id === id));
  const visible = sortNotes(
    activeFilter.length === 0
      ? reachable
      : reachable.filter((n) => (matchAll ? activeFilter.every((id) => n.tagIds.includes(id)) : activeFilter.some((id) => n.tagIds.includes(id)))),
    bundle,
  );
  const hidden = reachable.length - visible.length;
  const topTag = (n: Note): Tag | null => own.find((t) => n.tagIds.includes(t.id)) ?? null;

  const sections = useMemo(() => {
    if (!bundle.groupByTag) return [{ key: "todas", tag: null as Tag | null, title: "", notes: visible }];
    const out = own.map((t) => ({ key: `t${t.id}`, tag: t as Tag | null, title: t.name, notes: visible.filter((n) => topTag(n)?.id === t.id) }));
    out.push({ key: "sin", tag: null, title: "Sin etiqueta", notes: visible.filter((n) => !topTag(n)) });
    return out.filter((s) => s.notes.length > 0);
  }, [visible, bundle.groupByTag, own]);
  /** Solo se cambian de sitio entre sí las notas del mismo rango (fijadas, hechas…). */
  const lanes = (notes: Note[]) => {
    const out: Note[][] = [];
    for (const n of notes) {
      const last = out[out.length - 1];
      if (last && rank(last[0]!, bundle) === rank(n, bundle)) last.push(n);
      else out.push([n]);
    }
    return out;
  };

  const complete = (n: Note, completed: boolean) =>
    updateNote.mutate({ id: n.id, completed }, { onSuccess: (r) => { if (r.next) say(`Hecha. Vuelve el ${formatDateTime(new Date(r.next).toISOString())}.`, { undo: true }); } });

  const moveInColumn = (note: Note, target: number | null) => {
    const order = columnTags.map((t) => t.id);
    const origin = columnTags.find((t) => note.tagIds.includes(t.id));
    if ((origin?.id ?? null) === target) return;
    const at = target == null ? order.length : order.indexOf(target);
    // Sale la etiqueta de la columna y las que irían por delante de la nueva,
    // porque la nota volvería a esa columna; las demás se conservan.
    const keep = note.tagIds.filter((id) => {
      const i = order.indexOf(id);
      return i < 0 || (i > at && id !== origin?.id);
    });
    const tag = columnTags.find((t) => t.id === target);
    setNoteTags.mutate({ noteId: note.id, tagIds: target == null ? keep : [...keep, target] }, { onSuccess: () => say(`Movida a «${tag?.name ?? (bundle.backlogName || "Sin etiqueta")}».`, { undo: true }) });
  };

  const swipe = (n: Note, what: string) => {
    if (what === "archivar") updateNote.mutate({ id: n.id, archived: !n.archived }, { onSuccess: () => say(n.archived ? "Nota de vuelta en el bundle." : "Nota archivada.", { undo: true }) });
    else if (what === "papelera") updateNote.mutate({ id: n.id, trashed: true }, { onSuccess: () => say("Nota en la papelera.", { undo: true }) });
    else if (what === "fijar") updateNote.mutate({ id: n.id, pinned: !n.pinned }, { onSuccess: () => say(n.pinned ? "Nota sin fijar." : "Nota fijada arriba.", { undo: true }) });
    else if (what === "completar") updateNote.mutate({ id: n.id, completed: !n.completed }, { onSuccess: () => say(n.completed ? "Nota abierta otra vez." : "Nota hecha.", { undo: true }) });
    else if (what === "recordar") setRemindId(n.id);
  };

  const menu = menuId != null ? inBundle.find((n) => n.id === menuId) : undefined;
  const remind = remindId != null ? inBundle.find((n) => n.id === remindId) : undefined;
  const some = (ids: number[] | null) => (ids ? inBundle.filter((n) => ids.includes(n.id)) : []);
  const openNote = (id: number) => go({ name: "note", bundleId: bundle.id, noteId: id });
  const addNote = (withTags?: number[]) => createNote.mutate({ bundleId: bundle.id, tagIds: withTags }, { onSuccess: (r) => openNote(r.id) });
  // Si las elegidas se fueron a otro bundle, la selección se cierra sola.
  const emptied = picked != null && picked.length > 0 && !picked.some((id) => state.notes.some((n) => n.id === id && n.bundleId === bundle.id && !n.trashed));
  useEffect(() => { if (emptied) setPicked(null); }, [emptied]);
  const toggle = (id: number) => setPicked((p) => (p ? (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]) : [id]));

  return (
    <main className={`page page-wide ${files.over ? "drop-here" : ""}`} {...files.handlers}>
      <header className="cover -mx-4 rounded-none @[40rem]:mx-0 @[40rem]:mt-3 @[40rem]:rounded-2xl" style={coverStyle(bundle.color)}>
        <Contours seed={bundle.id} />
        <div className="flex items-center px-3.5 pt-1.5">
          <BackButton label="Volver a los bundles" onClick={up} />
          <span className="flex-1" />
          {inBundle.length > 0 ? <button type="button" aria-label="Buscar en este bundle" aria-pressed={query != null} title="Buscar en este bundle" onClick={() => setQuery(query == null ? "" : null)} className="icon-btn"><Search size={20} aria-hidden /></button> : null}
          <button type="button" aria-label="Ajustes del bundle" title="Ajustes del bundle" onClick={() => setSettingsOpen(true)} className="icon-btn -mr-2">
            <Settings2 size={20} aria-hidden />
          </button>
        </div>
        <div className="flex items-start gap-3.5 px-4 pb-4 pt-3">
          <span className="mt-0.5 shrink-0"><BundleIconView name={bundle.icon} size={32} /></span>
          <div className="min-w-0 flex-1">
            <h1 className="title">{bundle.name}</h1>
            <p className="tiny mt-0.5 font-bold">
              {countLabel(bundle, inBundle.length - archivedCount)}{archivedCount > 0 ? ` y ${plural(archivedCount, "archivada")}` : ""}
            </p>
            {bundle.description ? <p className="small mt-1.5">{bundle.description}</p> : null}
          </div>
        </div>
      </header>

      <div className="bundle-tools mt-3.5 grid grid-cols-4 gap-2 @[40rem]:flex @[40rem]:items-stretch">
        <button type="button" onClick={() => addNote()} className="btn btn-main col-span-4 @[40rem]:px-6">
          <Plus size={19} aria-hidden /> {bundle.itemOne ? `Añadir ${bundle.itemOne}` : "Nota nueva"}
        </button>
        <button type="button" onClick={() => setBatchOpen(true)} className="tool" title="Crear muchas"><Layers size={19} aria-hidden /> <span>Crear muchas</span></button>
        <button type="button" onClick={() => setUploadOpen([])} className="tool" title="Subir archivos"><Upload size={19} aria-hidden /> <span>Subir archivos</span></button>
        <button type="button" aria-pressed={board} onClick={() => { setPicked(null); updateBundle.mutate({ id: bundle.id, board: !board }); }} className="tool" title="Tablero"><KanbanSquare size={19} aria-hidden /> <span>Tablero</span></button>
        <button type="button" onClick={() => (inBundle.length > 0 ? setWheel("bundle") : say("Este bundle no tiene notas que convertir."))} className="tool" title="Rueda"><Disc3 size={19} aria-hidden /> <span>Rueda</span></button>
      </div>

      {inBundle.length > 0 ? (
        <div className="mt-3.5 space-y-2.5">
          {query != null ? <input autoFocus aria-label="Texto a buscar en este bundle" type="search" enterKeyHint="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`Buscar en ${bundle.name}`} className="field" style={{ background: "var(--surface)" }} /> : null}
          {board ? null : (
            <div className="flex gap-1.5">
              <Segmented
                label="Vista de las notas"
                value={bundle.viewMode}
                onChange={(viewMode) => updateBundle.mutate({ id: bundle.id, viewMode })}
                options={[
                  { value: "tarjetas", label: "", name: "Vista Tarjetas", icon: <List size={18} aria-hidden /> },
                  { value: "cuadricula", label: "", name: "Vista Cuadrícula", icon: <LayoutGrid size={18} aria-hidden /> },
                  { value: "compacta", label: "", name: "Vista Compacta", icon: <Rows3 size={18} aria-hidden /> },
                ]}
              />
              <select aria-label="Orden de las notas" value={bundle.sortMode} onChange={(e) => { setOrdering(false); updateBundle.mutate({ id: bundle.id, sortMode: e.target.value }); }} className="field min-w-0 flex-1 @[40rem]:max-w-64" style={{ fontSize: "0.9375rem", background: "var(--surface)", paddingLeft: "0.75rem", paddingRight: "0.25rem" }}>
                {SORT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
              {bundle.sortMode === "manual" ? (
                <button type="button" aria-pressed={ordering} aria-label="Mover notas de sitio" title="Mover notas de sitio" onClick={() => { setPicked(null); setOrdering(!ordering); }} className="icon-btn"><ListOrdered size={20} aria-hidden /></button>
              ) : null}
              <button type="button" aria-pressed={picked != null} aria-label="Seleccionar varias notas" title="Seleccionar varias notas" onClick={() => { setOrdering(false); setPicked(picked ? null : []); }} className="icon-btn"><ListChecks size={20} aria-hidden /></button>
            </div>
          )}
          {tags.length > 0 || archivedCount > 0 ? (
            <div className="scroll-x -mx-4 flex items-center gap-2 px-4" role="group" aria-label="Filtrar las notas">
              {tags.map((t) => {
                const on = activeFilter.includes(t.id);
                // En el tablero, las etiquetas que son columna no hacen falta.
                if (board && !on && columnTags.some((c) => c.id === t.id)) return null;
                return (
                  <button key={t.id} type="button" aria-pressed={on} onClick={() => setFilter(on ? activeFilter.filter((x) => x !== t.id) : [...activeFilter, t.id])} className="chip" style={tagStyle(t.color)}>
                    {on ? null : <span className="dot" aria-hidden />}
                    {t.name}
                  </button>
                );
              })}
              {archivedCount > 0 ? (
                <button type="button" aria-pressed={showArchived} onClick={() => setShowArchived(!showArchived)} className="chip"><Archive size={15} aria-hidden /> Ver archivadas</button>
              ) : null}
            </div>
          ) : null}
          {activeFilter.length > 0 ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              {activeFilter.length > 1 ? (
                <Segmented label="Modo del filtro" value={matchAll ? "todas" : "alguna"} onChange={(v) => setMatchAll(v === "todas")} options={[{ value: "alguna", label: "Con alguna" }, { value: "todas", label: "Con todas" }]} />
              ) : null}
              {hidden > 0 ? <span className="small dim">{plural(hidden, "nota")} fuera del filtro</span> : null}
              <button type="button" onClick={() => setFilter([])} className="btn btn-sm btn-plain -ml-3">Quitar filtro</button>
            </div>
          ) : null}
        </div>
      ) : null}

      {board ? (
        <Board openId={openId} columnTags={columnTags} notes={visible} bundle={bundle} onMove={moveInColumn} onOpen={openNote} onAdd={addNote} onSettings={() => setSettingsOpen(true)} buttons={tagButtons} />
      ) : visible.length === 0 ? (
        <div className="empty mt-6">
          <p className="section">{inBundle.length === 0 ? "Este bundle está vacío." : q ? "Nada coincide con esa búsqueda." : activeFilter.length > 0 ? "Ninguna nota lleva ese filtro." : "Todas sus notas están archivadas."}</p>
          <p className="small dim mt-1.5">
            {inBundle.length === 0 ? "Escribe la primera, pega una lista en «Crear muchas» o sube fotos y archivos." : q ? "Prueba con menos letras." : activeFilter.length > 0 ? "Quita el filtro para volver a verlas." : "Toca «Ver archivadas» para verlas."}
          </p>
        </div>
      ) : (
        sections.map((s) => (
          <section key={s.key} className="mt-4" aria-label={s.title || "Notas"}>
            {s.title ? (
              <h2 className="section mb-2 flex items-center gap-2" style={s.tag ? tagStyle(s.tag.color) : undefined}>
                <span className="dot" aria-hidden />{s.title}
              </h2>
            ) : null}
            {ordering ? (
              <div className="space-y-2.5">
                {lanes(s.notes).map((lane) => (
                  <SortList key={lane[0]!.id} what="nota" items={lane.map((n) => ({ id: n.id, name: noteName(n), note: n.pinned ? "Fijada" : undefined }))} onChange={(ids) => reorderNotes.mutate({ ids })} />
                ))}
              </div>
            ) : (
              <div className={bundle.viewMode === "cuadricula" ? "grid grid-cols-2 gap-2.5 @[40rem]:grid-cols-3 @[60rem]:grid-cols-4 @[76rem]:grid-cols-5 @[92rem]:grid-cols-6" : bundle.viewMode === "compacta" ? "card list list-cols" : "grid gap-2.5 @[46rem]:grid-cols-2 @[72rem]:grid-cols-3 @[96rem]:grid-cols-4"}>
                {s.notes.map((n, i) => (
                  <NoteCard
                    key={n.id}
                    note={n}
                    bundle={bundle}
                    tags={tags.filter((t) => n.tagIds.includes(t.id))}
                    rankNumber={bundle.rankNumbers ? i + 1 : null}
                    picked={picked ? picked.includes(n.id) : null}
                    onPick={() => toggle(n.id)}
                    open={openId === n.id}
                    onOpen={() => openNote(n.id)}
                    onCarry={(x, y) => startCarry(picked?.includes(n.id) ? some(picked) : [n], x, y)}
                    onMenu={() => setMenuId(n.id)}
                    onComplete={(v) => complete(n, v)}
                    buttons={bundle.viewMode === "tarjetas" && !picked ? tagButtons(n) : []}
                    swipes={[state.settings.swipeRight ?? "fijar", state.settings.swipeLeft ?? "archivar"]}
                    onSwipe={(what) => swipe(n, what)}
                  />
                ))}
              </div>
            )}
          </section>
        ))
      )}

      {picked ? (
        <SelectBar notes={some(picked)} total={visible.length} onAll={() => setPicked(picked.length === visible.length ? [] : visible.map((n) => n.id))} onClose={() => setPicked(null)} onTags={() => setTagIds(picked)} onSend={() => setSendIds(picked)} />
      ) : null}
      {tagSheet}
      {remind ? <ReminderSheet note={remind} onClose={() => setRemindId(null)} /> : null}
      {sendIds ? <SendSheet state={state} notes={some(sendIds)} from={bundle} onClose={() => setSendIds(null)} onSent={() => setPicked(null)} /> : null}
      {tagIds ? <TagSheet state={state} bundle={bundle} notes={some(tagIds)} onClose={() => { setTagIds(null); setPicked(null); }} /> : null}
      {uploadOpen ? <SaveSheet state={state} bundle={bundle} incoming={uploadOpen.length > 0 ? { files: uploadOpen, text: "", subject: "" } : undefined} onClose={() => setUploadOpen(null)} /> : null}
      {batchOpen ? (
        <BatchSheet tags={tags} initialTags={bundle.defaultTagIds} onClose={() => setBatchOpen(false)} onCreate={(items, asTitle, withTags) => batchCreate.mutate({ bundleId: bundle.id, items, asTitle, tagIds: withTags }, { onSuccess: (r) => { setBatchOpen(false); say(`${plural(r.created, "nota creada", "notas creadas")}.`, { undo: true }); } })} />
      ) : null}
      {settingsOpen ? (
        <Sheet title={`Ajustes de ${bundle.name}`} icon={<Settings2 size={21} aria-hidden />} onClose={() => setSettingsOpen(false)} wide>
          <BundleSettings
            state={state}
            bundle={bundle}
            onArchive={() => {
              const was = bundle.archived;
              updateBundle.mutate({ id: bundle.id, archived: !was }, { onSuccess: () => say(was ? "Bundle de vuelta en la portada." : "Bundle archivado. Está al final de la portada.", { undo: true }) });
            }}
            onDelete={() => setConfirmDelete(true)}
          />
        </Sheet>
      ) : null}

      {menu ? (
        <Sheet title={noteName(menu)} icon={<FileText size={21} aria-hidden />} onClose={() => setMenuId(null)}>
          <MenuRow icon={menu.pinned ? <PinOff size={19} aria-hidden /> : <Pin size={19} aria-hidden />} label={menu.pinned ? "Desfijar" : "Fijar arriba"} onClick={() => { updateNote.mutate({ id: menu.id, pinned: !menu.pinned }); setMenuId(null); }} />
          <MenuRow icon={<TagsIcon size={19} aria-hidden />} label="Etiquetas" onClick={() => { setTagIds([menu.id]); setMenuId(null); }} />
          <MenuRow icon={<Bell size={19} aria-hidden />} label={menu.reminderAt != null ? "Recordatorio" : "Poner recordatorio"} onClick={() => { setRemindId(menu.id); setMenuId(null); }} />
          <MenuRow icon={<FolderInput size={19} aria-hidden />} label="Mover o copiar a otro bundle" onClick={() => { setSendIds([menu.id]); setMenuId(null); }} />
          <MenuRow icon={<ListChecks size={19} aria-hidden />} label="Seleccionar" disabled={board} onClick={() => { setPicked([menu.id]); setMenuId(null); }} />
          <MenuRow icon={<Copy size={19} aria-hidden />} label="Duplicar" onClick={() => { duplicateNote.mutate({ id: menu.id }, { onSuccess: () => say("Nota duplicada, al final del bundle.", { undo: true }) }); setMenuId(null); }} />
          <MenuRow icon={<Disc3 size={19} aria-hidden />} label="Convertir con la rueda" onClick={() => { setWheel(menu); setMenuId(null); }} />
          <MenuRow
            icon={menu.archived ? <ArchiveRestore size={19} aria-hidden /> : <Archive size={19} aria-hidden />}
            label={menu.archived ? "Desarchivar" : "Archivar"}
            onClick={() => { swipe(menu, "archivar"); setMenuId(null); }}
          />
          <MenuRow icon={<Trash2 size={19} aria-hidden />} label="A la papelera" danger onClick={() => { swipe(menu, "papelera"); setMenuId(null); }} />
        </Sheet>
      ) : null}

      {wheel ? (
        <Wheel
          title={wheel === "bundle" ? `${bundle.name}, ${plural(inBundle.length, "nota")}` : noteName(wheel)}
          source={async () => (wheel === "bundle" ? bundleSource(bundle, sortNotes(inBundle, bundle), state, (await api.exportBundle({ bundleId: bundle.id })).data) : noteSource(wheel))}
          onClose={() => setWheel(null)}
        />
      ) : null}

      {confirmDelete ? (
        <Confirm
          title={`Borrar «${bundle.name}»`}
          message={deleteMessage(state, bundle)}
          confirmLabel="Borrar bundle"
          onCancel={() => setConfirmDelete(false)}
          onConfirm={() => {
            up();
            deleteBundle.mutate({ id: bundle.id }, { onSuccess: () => say(`«${bundle.name}» borrado.`, { undo: true }) });
          }}
        />
      ) : null}
    </main>
  );
}

function ReminderTag({ note }: { note: Note }) {
  if (note.reminderAt == null && !note.reminderPersistent) return null;
  const more = reminderCount(note) - 1;
  return (
    <span className={`tag ${isOverdue(note) ? "tag-late" : ""}`} style={{ "--t": "var(--dim)", "--t-soft": "var(--dim)" } as CSSProperties}>
      {note.reminderLevel === "alarma" ? <BellRing size={12} aria-hidden /> : <Bell size={12} aria-hidden />} {reminderLabel(note) ?? "Permanente"}{more > 0 ? ` y ${more} más` : ""}
    </span>
  );
}

const SWIPES: Record<string, { label: string; icon: ReactNode }> = {
  archivar: { label: "Archivar", icon: <Archive size={20} aria-hidden /> },
  papelera: { label: "Papelera", icon: <Trash2 size={20} aria-hidden /> },
  fijar: { label: "Fijar", icon: <Pin size={20} aria-hidden /> },
  completar: { label: "Hecha", icon: <Check size={20} aria-hidden /> },
  recordar: { label: "Recordar", icon: <Bell size={20} aria-hidden /> },
};

/** Deslizar una nota con el dedo, y mantenerla tocada para seleccionarla. */
function useTouch(swipes: [string, string], active: boolean, onSwipe: (what: string) => void, onHold: () => void) {
  const [dx, setDx] = useState(0);
  const at = useRef<{ x: number; y: number; mode: "" | "x" | "no"; hold: ReturnType<typeof setTimeout> } | null>(null);
  const done = useRef(false);
  const end = () => {
    if (at.current) clearTimeout(at.current.hold);
    at.current = null;
    setDx(0);
  };
  useEffect(() => () => { if (at.current) clearTimeout(at.current.hold); }, []);
  const what = (d: number) => (d > 0 ? swipes[0] : swipes[1]);
  return {
    dx,
    ready: Math.abs(dx) > 84,
    side: SWIPES[what(dx)],
    handlers: active ? {
      onPointerDown: (e: React.PointerEvent) => {
        done.current = false;
        if (e.pointerType === "mouse") return;
        const hold = setTimeout(() => { done.current = true; at.current = null; navigator.vibrate?.(12); onHold(); }, 480);
        at.current = { x: e.clientX, y: e.clientY, mode: "", hold };
      },
      onPointerMove: (e: React.PointerEvent) => {
        const p = at.current;
        if (!p) return;
        const x = e.clientX - p.x, y = e.clientY - p.y;
        if (p.mode === "" && Math.hypot(x, y) > 9) {
          clearTimeout(p.hold);
          p.mode = Math.abs(x) > Math.abs(y) * 1.4 ? "x" : "no";
          if (p.mode === "x") e.currentTarget.setPointerCapture(e.pointerId);
        }
        if (p.mode === "x") {
          done.current = true;
          setDx(SWIPES[what(x)] ? Math.max(-150, Math.min(150, x)) : 0);
        }
      },
      onPointerUp: () => {
        if (at.current?.mode === "x" && Math.abs(dx) > 84 && SWIPES[what(dx)]) onSwipe(what(dx));
        end();
      },
      onPointerCancel: end,
      // Después de deslizar o mantener, soltar no abre la nota.
      onClickCapture: (e: React.MouseEvent) => { if (done.current) { e.preventDefault(); e.stopPropagation(); done.current = false; } },
      onContextMenu: (e: React.MouseEvent) => { if (at.current || done.current) e.preventDefault(); },
    } : {},
  };
}

function NoteCard({ note, bundle, tags, rankNumber, picked, open, onPick, onOpen, onCarry, onMenu, onComplete, buttons, swipes, onSwipe }: {
  open: boolean; onCarry: (x: number, y: number) => void;
  note: Note; bundle: Bundle; tags: Tag[]; rankNumber: number | null; picked: boolean | null; onPick: () => void; onOpen: () => void; onMenu: () => void;
  onComplete: (v: boolean) => void; buttons: TagButton[]; swipes: [string, string]; onSwipe: (what: string) => void;
}) {
  const compact = bundle.viewMode === "compacta";
  const grid = bundle.viewMode === "cuadricula";
  const task = tags.some((t) => t.isTask) || note.completed;
  const main = bundle.tagTint !== "no" && !(bundle.coloredNotes && note.color) ? tags[0] : undefined;
  const tint = bundle.coloredNotes && note.color ? ({ "--tint": note.color } as CSSProperties) : undefined;
  const skin = tint ? "tinted" : main ? (bundle.tagTint === "vivo" ? "vivid" : "tag-tint") : "";
  const style = tint ?? (main ? (bundle.tagTint === "vivo" ? coverStyle(main.color) : ({ "--tc": main.color } as CSSProperties)) : undefined);
  const shownTags = main && bundle.hideTintTag ? tags.filter((t) => t.id !== main.id) : tags;
  const rows = compact ? 0 : bundle.previewLines;
  const name = noteName(note);
  const text = previewText(note.title ? note.body : note.body.replace(/^.*(\n|$)/, ""), rows);
  const mute = !compact && rows === 0 && note.body.trim() !== "" && note.title !== "";
  const meta = shownTags.length > 0 || note.reminderAt != null || note.reminderPersistent || bundle.showTimestamps || bundle.showCreated || note.archived || mute;
  const touch = useTouch(swipes, picked == null, onSwipe, onPick);
  const carry = useCarryFrom(onCarry);
  const swiping = touch.dx !== 0;
  return (
    <div data-note={note.id} {...carry} onContextMenuCapture={(e) => { if (picked == null && window.matchMedia("(pointer: fine)").matches && !carrying()) { e.preventDefault(); onMenu(); } }} className={`note-card relative ${swiping ? "overflow-hidden" : ""} ${compact ? "" : "rounded-2xl"}`} style={swiping ? { background: touch.ready ? "var(--accent)" : "var(--surface-alt)", color: touch.ready ? "var(--on-accent)" : "var(--dim)" } : undefined}>
      {swiping && touch.side ? (
        <span className={`absolute inset-y-0 flex items-center gap-2 px-4 font-bold ${touch.dx > 0 ? "left-0" : "right-0"}`} aria-hidden>{touch.side.icon}{grid ? null : touch.side.label}</span>
      ) : null}
      <article
        className={`relative flex h-full flex-col ${compact ? "" : "card"} ${skin}`}
        style={{ ...style, ...(compact && !skin ? { background: "var(--surface)" } : {}), ...(swiping ? { transform: `translateX(${touch.dx}px)` } : {}), ...(picked || open ? { boxShadow: "inset 0 0 0 2.5px var(--accent)" } : {}), touchAction: "pan-y" }}
        {...touch.handlers}
      >
        <div className="flex flex-1 items-start">
          {picked != null ? (
            <span className="flex min-h-11 items-center pl-3.5 pt-0.5" aria-hidden><span className={`pick ${picked ? "pick-on" : ""}`}>{picked ? <Check size={15} strokeWidth={3} /> : null}</span></span>
          ) : task ? (
            <label className="flex min-h-11 items-center pl-3.5 pt-0.5">
              <input type="checkbox" aria-label={`Marcar «${name}» como completa`} checked={note.completed} onChange={(e) => onComplete(e.target.checked)} className="check" />
            </label>
          ) : null}
          <button type="button" onClick={picked != null ? onPick : onOpen} aria-pressed={picked ?? undefined} aria-current={open ? "true" : undefined} className={`flex min-w-0 flex-1 flex-col self-stretch pl-3.5 text-left ${compact ? "min-h-12 py-2.5" : "py-3"} ${picked != null ? "pr-3" : ""}`} aria-label={picked != null ? `Seleccionar ${name}` : `Abrir nota ${name}`}>
            <span className="flex items-baseline gap-2">
              {rankNumber != null ? <span className="tiny dim font-bold tabular-nums">{rankNumber}</span> : null}
              <span className="min-w-0 font-bold leading-snug" style={{ overflowWrap: "anywhere", textDecoration: note.completed ? "line-through" : "none", color: note.completed && skin !== "vivid" ? "var(--dim)" : undefined }}>{name}</span>
              {note.pinned ? <Pin size={14} aria-label="Fijada" className="shrink-0 self-center" style={{ color: skin === "vivid" ? "inherit" : "var(--accent-text)" }} /> : null}
            </span>
            {text ? <span className={`preview mt-1 ${skin ? "" : "dim"}`} style={{ maxHeight: `${rows * 1.45}em` }}>{text}</span> : null}
            {compact ? null : <CardFiles note={note} max={bundle.previewFiles} big={!note.body} />}
            {meta ? (
              <span className={`flex flex-wrap items-center gap-1.5 ${compact ? "mt-1" : "mt-2"}`}>
                <ReminderTag note={note} />
                {shownTags.map((t) =>
                  bundle.compactTags ? (
                    <span key={t.id} className="dot" style={tagStyle(t.color)} role="img" aria-label={t.name} title={t.name} />
                  ) : (
                    <span key={t.id} className="tag" style={tagStyle(t.color)}>{t.name}</span>
                  ),
                )}
                {mute ? <AlignLeft size={15} aria-label="Tiene texto" /> : null}
                {note.archived ? <span className="tag"><Archive size={12} aria-hidden /> Archivada</span> : null}
                {bundle.showCreated ? <span className={`tiny ${skin ? "" : "dim"}`}>Creada {formatDateTime(note.createdAt)}</span> : null}
                {bundle.showTimestamps ? <span className={`tiny ${skin ? "" : "dim"}`}>Editada {formatDateTime(note.updatedAt)}</span> : null}
              </span>
            ) : null}
          </button>
          {picked != null ? null : <button type="button" aria-label={`Acciones de la nota ${name}`} onClick={onMenu} className="icon-btn"><MoreVertical size={18} aria-hidden /></button>}
        </div>
        {buttons.length > 0 ? <div className="px-3 pb-3"><TagButtons buttons={buttons} small /></div> : null}
      </article>
    </div>
  );
}

/** Tomar una nota para llevarla a otro bundle: con el ratón, al moverla; con el
    dedo o el lápiz, después de mantenerla tocada. Solo donde caben paneles. */
function useCarryFrom(onCarry: (x: number, y: number) => void) {
  const wide = usePanes() > 0;
  const ref = useRef<HTMLDivElement>(null);
  const run = useRef(onCarry);
  run.current = onCarry;
  useEffect(() => {
    const el = ref.current;
    if (!el || !wide) return;
    let from: { x: number; y: number; mouse: boolean; at: number } | null = null;
    let took = false;
    const down = (e: PointerEvent) => {
      took = false;
      from = e.button === 0 ? { x: e.clientX, y: e.clientY, mouse: e.pointerType === "mouse", at: Date.now() } : null;
    };
    const move = (e: PointerEvent) => {
      if (!from || took) return;
      const far = Math.hypot(e.clientX - from.x, e.clientY - from.y);
      if (from.mouse ? far > 8 : held() && far > 8) { took = true; run.current(e.clientX, e.clientY); }
      else if (!from.mouse && !held() && far > 9) from = null;
    };
    const held = () => from != null && Date.now() - from.at > 500;
    const up = () => { from = null; };
    // Tras mantener tocado, mover el dedo lleva la nota y no desplaza la lista.
    const hold = (e: TouchEvent) => { if (took || held()) e.preventDefault(); };
    const click = (e: MouseEvent) => { if (took) { took = false; e.preventDefault(); e.stopPropagation(); } };
    const native = (e: DragEvent) => e.preventDefault();
    el.addEventListener("pointerdown", down);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    el.addEventListener("touchmove", hold, { passive: false });
    el.addEventListener("click", click, true);
    el.addEventListener("dragstart", native);
    return () => {
      el.removeEventListener("pointerdown", down);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      el.removeEventListener("touchmove", hold);
      el.removeEventListener("click", click, true);
      el.removeEventListener("dragstart", native);
    };
  }, [wide]);
  return { ref };
}

// ---------- Varias notas a la vez ----------

/** Con paneles la barra se queda dentro del suyo; sin ellos, abajo del todo. */
const Place = ({ children }: { children: ReactNode }) => (usePanes() > 0 ? <>{children}</> : <Over>{children}</Over>);

function SelectBar({ notes, total, onAll, onClose, onTags, onSend }: { notes: Note[]; total: number; onAll: () => void; onClose: () => void; onTags: () => void; onSend: () => void }) {
  useOverlay(onClose);
  const updateNotes = useMut(api.updateNotes);
  const say = useSay();
  const none = notes.length === 0;
  const act = (patch: Parameters<typeof api.updateNotes>[0]["patch"], text: string) => {
    updateNotes.mutate({ ids: notes.map((n) => n.id), patch }, { onSuccess: (r) => say(`${plural(r.changed, "nota")} ${text}${r.changed === 1 ? "" : "s"}.`, { undo: true }) });
    onClose();
  };
  const pinned = !none && notes.every((n) => n.pinned), archived = !none && notes.every((n) => n.archived), done = !none && notes.every((n) => n.completed);
  const tool = (label: string, icon: ReactNode, run: () => void, danger = false) => (
    <button type="button" disabled={none} onClick={run} className="bar-tool" style={danger ? { color: "var(--danger)" } : undefined}>{icon}<span>{label}</span></button>
  );
  return (
    <Place><div className="select-bar" role="toolbar" aria-label="Acciones de las notas seleccionadas">
      <div className="flex items-center gap-1 pl-3.5 pr-1">
        <span className="min-w-0 flex-1 font-extrabold" aria-live="polite">{none ? "Toca las notas" : plural(notes.length, "seleccionada")}</span>
        <button type="button" onClick={onAll} className="btn btn-sm btn-plain"><CheckCheck size={17} aria-hidden /> {notes.length === total ? "Ninguna" : "Todas"}</button>
        <button type="button" aria-label="Salir de la selección" onClick={onClose} className="icon-btn"><X size={20} aria-hidden /></button>
      </div>
      <div className="grid grid-cols-6">
        {tool("Etiquetas", <TagsIcon size={20} aria-hidden />, onTags)}
        {tool("Mover", <FolderInput size={20} aria-hidden />, onSend)}
        {tool(pinned ? "Desfijar" : "Fijar", pinned ? <PinOff size={20} aria-hidden /> : <Pin size={20} aria-hidden />, () => act({ pinned: !pinned }, pinned ? "desfijada" : "fijada"))}
        {tool(done ? "Reabrir" : "Hecha", <Check size={20} aria-hidden />, () => act({ completed: !done }, done ? "abierta" : "hecha"))}
        {tool(archived ? "Devolver" : "Archivar", archived ? <ArchiveRestore size={20} aria-hidden /> : <Archive size={20} aria-hidden />, () => act({ archived: !archived }, archived ? "desarchivada" : "archivada"))}
        {tool("Papelera", <Trash2 size={20} aria-hidden />, () => act({ trashed: true }, "borrada"), true)}
      </div>
    </div></Place>
  );
}

// ---------- Tablero ----------

interface Column { key: string; id: number | null; label: string; tag: Tag | null; notes: Note[]; all?: boolean }

function Board({ openId, columnTags, notes, bundle, onMove, onOpen, onAdd, onSettings, buttons }: {
  openId: number | null; columnTags: Tag[]; notes: Note[]; bundle: Bundle; onMove: (n: Note, tagId: number | null) => void;
  onOpen: (id: number) => void; onAdd: (tagIds?: number[]) => void; onSettings: () => void; buttons: (n: Note) => TagButton[];
}) {
  const [drag, setDrag] = useState<{ note: Note; x: number; y: number; over: string | null } | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const dragRef = useRef(drag);
  dragRef.current = drag;
  const backlog = bundle.backlogName || "Sin etiqueta";
  const topColumn = (n: Note) => columnTags.find((t) => n.tagIds.includes(t.id)) ?? null;

  // Cerca del borde, el tablero corre solo para llegar a otra columna.
  const dragging = drag != null;
  useEffect(() => {
    if (!dragging) return;
    const t = setInterval(() => {
      const d = dragRef.current, el = scroller.current;
      if (!d || !el) return;
      const r = el.getBoundingClientRect();
      if (d.x < r.left + 48) el.scrollLeft -= 12;
      else if (d.x > r.right - 48) el.scrollLeft += 12;
    }, 16);
    return () => clearInterval(t);
  }, [dragging]);

  const overAt = (x: number, y: number) => document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-col]")?.dataset.col ?? null;
  const columns: Column[] = [
    ...(bundle.boardAll ? [{ key: "todas", id: null, label: "Todas", tag: null, notes, all: true }] : []),
    ...columnTags.map((t) => ({ key: String(t.id), id: t.id, label: t.name, tag: t, notes: notes.filter((n) => topColumn(n)?.id === t.id) })),
    { key: "sin", id: null, label: backlog, tag: null, notes: notes.filter((n) => !topColumn(n)) },
  ].filter((c) => !(c.key === "sin" && bundle.hideEmptyBacklog && c.notes.length === 0));

  if (columnTags.length === 0) {
    return (
      <div className="empty mt-5">
        <p className="section">Cada etiqueta del bundle es una columna.</p>
        <p className="small dim mt-1.5">Este tablero aún no tiene etiquetas que usar como columnas.</p>
        <button type="button" onClick={onSettings} className="btn btn-main mt-4">Abrir los ajustes</button>
      </div>
    );
  }
  const grip = bundle.boardMove !== "lista", select = bundle.boardMove !== "arrastrar";
  return (
    <div ref={scroller} className="board scroll-x -mx-4 mt-4 flex items-start gap-3 px-4 pb-4">
      {columns.map((c) => (
        <section key={c.key} data-col={c.all ? undefined : c.key} className="board-col card w-[17.5rem] shrink-0 p-2.5" style={{ ...(c.tag ? tagStyle(c.tag.color) : {}), ...(drag?.over === c.key ? { borderColor: "var(--accent)", background: "var(--accent-soft)" } : {}) }} aria-label={c.label}>
          {bundle.hideColumnHeaders ? null : (
            <h2 className="mb-1 flex items-center gap-2 pl-1 font-extrabold">
              {c.all ? <Layers size={15} aria-hidden className="dim" /> : <span className="dot" aria-hidden />}
              <span className="min-w-0 flex-1" style={{ overflowWrap: "anywhere" }}>{c.label}</span>
              <span className="tiny dim font-bold">{c.notes.length}</span>
              <button type="button" aria-label={`Nota nueva en ${c.label}`} title={`Nota nueva en ${c.label}`} onClick={() => onAdd(c.all ? undefined : c.id == null ? [] : [c.id])} className="icon-btn"><Plus size={19} aria-hidden /></button>
            </h2>
          )}
          <div className="space-y-2">
            {c.notes.map((n) => {
              const mine = topColumn(n);
              return (
                <div key={n.id} data-note={n.id} className="rounded-xl border" style={{ background: "var(--raised)", borderColor: openId === n.id ? "var(--accent)" : "var(--border)", opacity: drag?.note.id === n.id ? 0.4 : 1 }}>
                  <div className="flex items-start">
                    <button type="button" onClick={() => onOpen(n.id)} className="min-w-0 flex-1 py-2.5 pl-3 pr-1 text-left" aria-label={`Abrir nota ${noteName(n)}`}>
                      <span className="block font-bold leading-snug" style={{ overflowWrap: "anywhere", textDecoration: n.completed ? "line-through" : "none" }}>{noteName(n)}</span>
                      {n.title && n.body ? <span className="tiny dim mt-0.5 block">{excerpt(n.body, 70)}</span> : null}
                      <CardFiles note={n} max={bundle.previewFiles} big={!n.body} />
                      {n.reminderAt != null || n.reminderPersistent || (c.all && mine) ? <span className="mt-1.5 flex flex-wrap gap-1.5"><ReminderTag note={n} />{c.all && mine ? <span className="tag" style={tagStyle(mine.color)}>{mine.name}</span> : null}</span> : null}
                    </button>
                    {grip ? (
                      <span
                        role="img"
                        aria-label={`Arrastrar ${noteName(n)} a otra columna`}
                        className="icon-btn cursor-grab"
                        style={{ touchAction: "none" }}
                        onPointerDown={(e) => {
                          e.preventDefault();
                          e.currentTarget.setPointerCapture(e.pointerId);
                          setDrag({ note: n, x: e.clientX, y: e.clientY, over: c.key });
                        }}
                        onPointerMove={(e) => {
                          if (dragRef.current) setDrag({ note: n, x: e.clientX, y: e.clientY, over: overAt(e.clientX, e.clientY) });
                        }}
                        onPointerUp={(e) => {
                          const over = overAt(e.clientX, e.clientY);
                          if (dragRef.current && over) onMove(n, over === "sin" ? null : Number(over));
                          setDrag(null);
                        }}
                        onPointerCancel={() => setDrag(null)}
                      >
                        <GripVertical size={19} aria-hidden />
                      </span>
                    ) : null}
                  </div>
                  <div className="space-y-1.5 px-2 pb-2">
                    <TagButtons buttons={buttons(n)} small />
                    {select ? (
                      <select aria-label={`Columna de la nota ${noteName(n)}`} value="" onChange={(e) => onMove(n, e.target.value === "sin" ? null : Number(e.target.value))} className="field" style={{ minHeight: "2.5rem", fontSize: "0.875rem", paddingBlock: "0.25rem" }}>
                        <option value="" disabled>Pasar a otra columna</option>
                        {columnTags.filter((t) => t.id !== mine?.id).map((t) => <option key={t.id} value={String(t.id)}>{t.name}</option>)}
                        {mine == null ? null : <option value="sin">{backlog}</option>}
                      </select>
                    ) : null}
                  </div>
                </div>
              );
            })}
            {c.notes.length === 0 ? <p className="tiny dim px-1 py-4 text-center">{grip ? "Suelta aquí una nota." : "Sin notas."}</p> : null}
          </div>
        </section>
      ))}
      {drag ? (
        <Over><div className="pointer-events-none fixed z-50 max-w-60 rounded-xl px-3 py-2 font-bold" style={{ left: drag.x, top: drag.y, transform: "translate(-85%, -50%) rotate(-2deg)", background: "var(--raised)", boxShadow: "var(--shadow-up)" }}>
          {noteName(drag.note)}
        </div></Over>
      ) : null}
    </div>
  );
}

// ---------- Crear muchas ----------

function BatchSheet({ tags, initialTags, onClose, onCreate }: { tags: Tag[]; initialTags: number[]; onClose: () => void; onCreate: (items: string[], asTitle: boolean, tagIds: number[]) => void }) {
  const [text, setText] = useState("");
  const [tagIds, setTagIds] = useState(initialTags);
  const [as, setAs] = useState<"titulo" | "cuerpo">("titulo");
  const items = (text.includes("\n") ? text.split("\n") : text.split(",")).map((p) => p.trim()).filter(Boolean);
  return (
    <Sheet title="Crear muchas notas" icon={<Layers size={21} aria-hidden />} onClose={onClose}>
      <div className="space-y-4">
        <div>
          <label className="label" htmlFor="batch-text">Una nota por renglón, o separadas por comas</label>
          <textarea id="batch-text" value={text} onChange={(e) => setText(e.target.value)} rows={7} placeholder={"Leche\nPan\nHuevos"} className="field resize-none" />
        </div>
        <div>
          <span className="label">Cada texto va en</span>
          <Segmented label="Cada texto va en" value={as} onChange={setAs} options={[{ value: "titulo", label: "El título" }, { value: "cuerpo", label: "El cuerpo" }]} />
        </div>
        <TagPick label="Todas con estas etiquetas" tags={tags} value={tagIds} onChange={setTagIds} />
        <button type="button" disabled={items.length === 0} onClick={() => onCreate(items, as === "titulo", tagIds)} className="btn btn-main w-full">
          Crear {plural(items.length, "nota")}
        </button>
      </div>
    </Sheet>
  );
}

// ---------- Ajustes del bundle ----------

type Flag = "remindersFirst" | "groupByTag" | "completedLast" | "coloredNotes" | "compactTags" | "rankNumbers" | "showTimestamps" | "showCreated" | "openInReading" | "hideEmptyBacklog" | "hideColumnHeaders" | "hideTintTag" | "boardAll";

function BundleSettings({ state, bundle, onArchive, onDelete }: { state: State; bundle: Bundle; onArchive: () => void; onDelete: () => void }) {
  const updateBundle = useMut(api.updateBundle);
  const createTemplate = useMut(api.createTemplate);
  const say = useSay();
  const [name, setName] = useState(bundle.name);
  const [description, setDescription] = useState(bundle.description);
  const [one, setOne] = useState(bundle.itemOne);
  const [many, setMany] = useState(bundle.itemMany);
  const [backlog, setBacklog] = useState(bundle.backlogName);
  const [templateName, setTemplateName] = useState(bundle.name);
  const [includeNotes, setIncludeNotes] = useState(true);
  const set = (patch: Partial<Omit<Bundle, "id" | "createdAt" | "updatedAt">>) => updateBundle.mutate({ id: bundle.id, ...patch });
  const flag = (key: Flag, label: string, hint?: string) => <Toggle label={label} hint={hint} checked={bundle[key]} onChange={(v) => set({ [key]: v })} />;
  const own = state.tags.filter((t) => t.bundleId === bundle.id);
  const globals = state.tags.filter((t) => t.bundleId === null);
  const visible = tagsFor(state, bundle);
  const columns = boardTags(state, bundle);
  const amount = (label: string, value: number, options: [number, string][], onChange: (n: number) => void) => (
    <div>
      <span className="label">{label}</span>
      <Segmented label={label} value={String(value)} onChange={(v) => onChange(Number(v))} options={options.map(([n, l]) => ({ value: String(n), label: l }))} />
    </div>
  );
  return (
    <div className="space-y-2.5">
      <p className="small dim">Cada cambio se guarda al momento.</p>
      <Fold title="Nombre e icono" hint={bundle.name} startOpen>
        <div className="space-y-5">
          <Field label="Nombre" error={name.trim() ? "" : "El nombre no puede quedar vacío; se conserva el anterior."}>
            {(id) => <input id={id} value={name} onChange={(e) => { setName(e.target.value); if (e.target.value.trim()) set({ name: e.target.value.trim() }); }} className="field" />}
          </Field>
          <Field label="Descripción (opcional)">
            {(id) => <input id={id} value={description} onChange={(e) => { setDescription(e.target.value); set({ description: e.target.value.trim() }); }} className="field" />}
          </Field>
          <div>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Una cosa se llama">{(id) => <input id={id} value={one} placeholder="nota" onChange={(e) => { setOne(e.target.value); set({ itemOne: e.target.value.trim() }); }} className="field" />}</Field>
              <Field label="Y varias">{(id) => <input id={id} value={many} placeholder="notas" onChange={(e) => { setMany(e.target.value); set({ itemMany: e.target.value.trim() }); }} className="field" />}</Field>
            </div>
            <p className="tiny dim mt-1.5">Por ejemplo, película y películas. Sale en el botón de añadir y en la cuenta.</p>
          </div>
          <IconGrid value={bundle.icon} onChange={(icon) => set({ icon })} color={bundle.color} />
          <ColorRow label="Color" value={bundle.color} onChange={(color) => set({ color })} colors={BUNDLE_COLORS} />
          <GroupSelect state={state} value={bundle.groupId} onChange={(groupId) => set({ groupId })} />
        </div>
      </Fold>
      <Fold title="Etiquetas" hint={own.length > 0 ? `${plural(own.length, "propia")}, en orden de importancia` : "Todavía ninguna propia"}>
        <div className="space-y-5">
          <TagManager state={state} bundleId={bundle.id} />
          <div>
            <TagPick label="Las notas nuevas nacen con" tags={visible} value={bundle.defaultTagIds} onChange={(defaultTagIds) => set({ defaultTagIds })} />
          </div>
          {globals.length > 0 ? (
            <div>
              <TagPick label="Etiquetas globales a la vista aquí" tags={globals} value={bundle.globalTagIds ?? globals.map((t) => t.id)} onChange={(l) => set({ globalTagIds: l.length === globals.length ? null : l })} />
              <p className="tiny dim mt-1.5">Una que ya lleve alguna nota se ve siempre.</p>
            </div>
          ) : null}
        </div>
      </Fold>
      <Fold title="Tarjetas" hint="Cuánto enseñan y de qué color">
        <div className="space-y-4">
          {amount("Renglones de texto", bundle.previewLines, [[0, "Ninguno"], [1, "1"], [3, "3"], [6, "6"], [12, "12"]], (previewLines) => set({ previewLines }))}
          {amount("Fotos y archivos", bundle.previewFiles, [[0, "Ninguno"], [1, "1"], [3, "3"], [6, "6"]], (previewFiles) => set({ previewFiles }))}
          <div>
            <span className="label">Color de su primera etiqueta</span>
            <Segmented label="Color de su primera etiqueta" value={bundle.tagTint} onChange={(tagTint) => set({ tagTint })} options={[{ value: "no", label: "No" }, { value: "suave", label: "Suave" }, { value: "vivo", label: "Vivo" }]} />
          </div>
          <div>
            {bundle.tagTint !== "no" ? flag("hideTintTag", "Ocultar la etiqueta que da el color") : null}
            {flag("coloredNotes", "Color a mano", "Se elige en el menú de cada nota y manda sobre el de la etiqueta.")}
            {flag("compactTags", "Etiquetas como puntos de color")}
            {flag("rankNumbers", "Numerar las notas")}
            {flag("showCreated", "Mostrar cuándo se crearon")}
            {flag("showTimestamps", "Mostrar cuándo se editaron")}
            {flag("openInReading", "Abrir en modo lectura")}
          </div>
        </div>
      </Fold>
      <Fold title="Orden" hint={SORT_OPTIONS.find((o) => o.value === bundle.sortMode)?.label}>
        <Field label="Ordenar por">
          {(id) => <select id={id} value={bundle.sortMode} onChange={(e) => set({ sortMode: e.target.value })} className="field">{SORT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>}
        </Field>
        <div className="mt-2">
          {flag("remindersFirst", "Recordatorios primero")}
          {flag("completedLast", "Completadas al final")}
          {flag("groupByTag", "Agrupar por etiqueta", "Cada nota va en el grupo de su primera etiqueta.")}
        </div>
      </Fold>
      <Fold title="Tablero" hint={`${plural(columns.length, "columna")} de etiquetas`}>
        <div className="space-y-4">
          <TagPick label="Etiquetas que son columna" tags={visible} value={columns.map((t) => t.id)} onChange={(boardColumns) => set({ boardColumns })} />
          {columns.length > 1 ? (
            <div>
              <span className="label">Orden de las columnas</span>
              <SortList what="columna" items={columns.map((t) => ({ id: t.id, name: t.name, lead: <span className="dot" aria-hidden />, style: tagStyle(t.color) }))} onChange={(boardColumns) => set({ boardColumns })} />
            </div>
          ) : null}
          <Field label="Nombre de la columna sin etiqueta">{(id) => <input id={id} value={backlog} placeholder="Sin etiqueta" onChange={(e) => { setBacklog(e.target.value); set({ backlogName: e.target.value.trim() }); }} className="field" />}</Field>
          <div>
            <span className="label">Cambiar de columna</span>
            <Segmented label="Cambiar de columna" value={bundle.boardMove} onChange={(boardMove) => set({ boardMove })} options={[{ value: "ambas", label: "Las dos" }, { value: "arrastrar", label: "Arrastrando" }, { value: "lista", label: "Con la lista" }]} />
          </div>
          <div>
            {flag("boardAll", "Añadir la columna «Todas»")}
            {flag("hideEmptyBacklog", `Ocultar «${bundle.backlogName || "Sin etiqueta"}» si está vacía`)}
            {flag("hideColumnHeaders", "Ocultar los títulos de las columnas", "También se oculta su botón de nota nueva.")}
          </div>
        </div>
      </Fold>
      <Fold title="Guardar como plantilla" hint="Para crear otros iguales">
        <div className="space-y-3">
          <Field label="Nombre de la plantilla">
            {(id) => <input id={id} value={templateName} onChange={(e) => setTemplateName(e.target.value)} className="field" />}
          </Field>
          <Toggle label="Incluir las notas de ahora" hint="Si no, guarda solo los ajustes y las etiquetas." checked={includeNotes} onChange={setIncludeNotes} />
          <button
            type="button"
            className="btn w-full"
            onClick={() => createTemplate.mutate({ bundleId: bundle.id, name: templateName.trim() || bundle.name, includeNotes }, { onSuccess: () => say("Plantilla guardada. Sale al crear un bundle y en Ajustes.") })}
          >
            <Save size={18} aria-hidden /> Guardar plantilla
          </button>
        </div>
      </Fold>
      <div className="space-y-2.5 pt-3">
        {can("atajos") ? (
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="btn" onClick={() => void pinShortcut(bundle, false).then((ok) => { if (!ok) say("Tu pantalla de inicio no acepta accesos directos."); })}><Smartphone size={18} aria-hidden /> Acceso directo</button>
            <button type="button" className="btn" onClick={() => void pinShortcut(bundle, true).then((ok) => { if (!ok) say("Tu pantalla de inicio no acepta accesos directos."); })}><Plus size={18} aria-hidden /> Atajo de nota</button>
          </div>
        ) : null}
        <button type="button" className="btn w-full" onClick={() => void api.exportBundle({ bundleId: bundle.id }).then((r) => saveJson(`${bundle.name}`, r.data)).then((n) => say(`Descargado: ${n}. Se recupera en Ajustes, «Importar archivo».`), () => say("No se pudo exportar este bundle."))}>
          <Download size={18} aria-hidden /> Exportar este bundle
        </button>
        <button type="button" onClick={onArchive} className="btn w-full">
          {bundle.archived ? <ArchiveRestore size={18} aria-hidden /> : <Archive size={18} aria-hidden />}
          {bundle.archived ? "Desarchivar bundle" : "Archivar bundle"}
        </button>
        <button type="button" onClick={onDelete} className="btn btn-danger w-full"><Trash2 size={18} aria-hidden /> Borrar bundle</button>
      </div>
    </div>
  );
}
