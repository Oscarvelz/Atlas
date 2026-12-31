import { useMemo, useState } from "react";
import {
  Archive, ArchiveRestore, ArrowDown, ArrowUp, Bell, ChevronDown, ChevronRight, Folder, FolderPlus, MoreVertical, Pencil, Pin, Plus,
  Search, Trash2, X,
} from "lucide-react";
import { api } from "./api";
import { excerpt } from "./docs";
import { BUNDLE_COLORS, fold, formatDateTime, isOverdue, plural, type Bundle, type Group, type Note, type State } from "./lib";
import { go } from "./nav";
import {
  BundleIconView, ColorRow, Confirm, Contours, Field, IconGrid, MenuRow, Sheet, coverStyle, tagStyle, useMut, useSay,
} from "./ui";

const openNote = (n: Note) => go({ name: "note", bundleId: n.bundleId, noteId: n.id });

export function Home({ state }: { state: State }) {
  const [query, setQuery] = useState("");
  const [searchTagId, setSearchTagId] = useState<number | null>(null);
  const [limit, setLimit] = useState(60);
  const [createOpen, setCreateOpen] = useState(false);
  const [groupForm, setGroupForm] = useState(false);
  const [menuId, setMenuId] = useState<number | null>(null);
  const [editBundle, setEditBundle] = useState<Bundle | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Bundle | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [groupMenu, setGroupMenu] = useState<Group | null>(null);
  const [confirmGroup, setConfirmGroup] = useState<Group | null>(null);
  const say = useSay();

  const updateBundle = useMut(api.updateBundle);
  const deleteBundle = useMut(api.deleteBundle);
  const reorderBundles = useMut(api.reorderBundles);
  const deleteGroup = useMut(api.deleteGroup);

  const q = fold(query.trim());
  const searching = q.length > 0 || searchTagId != null;

  const found = useMemo(() => {
    if (!searching) return { notes: [] as Note[], bundles: [] as Bundle[] };
    const tagText = new Map(state.tags.map((t) => [t.id, fold(t.name)]));
    return {
      bundles: q && searchTagId == null ? state.bundles.filter((b) => fold(b.name).includes(q)) : [],
      notes: state.notes
        .filter((n) => !n.trashed && (searchTagId == null || n.tagIds.includes(searchTagId)))
        .filter((n) => !q || fold(n.title).includes(q) || fold(n.body).includes(q) || n.tagIds.some((id) => tagText.get(id)?.includes(q)))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    };
  }, [searching, q, searchTagId, state]);

  const active = state.bundles.filter((b) => !b.archived);
  const archived = state.bundles.filter((b) => b.archived);
  const recent = useMemo(() => {
    const open = new Set(state.bundles.filter((b) => !b.archived).map((b) => b.id));
    return state.notes
      .filter((n) => !n.trashed && !n.archived && open.has(n.bundleId))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, 4);
  }, [state]);

  // Grupos en orden de portada: cada grupo padre seguido de sus subgrupos.
  const orderedGroups = useMemo(() => {
    const out: { group: Group; depth: number }[] = [];
    const ids = new Set(state.groups.map((g) => g.id));
    for (const top of state.groups.filter((g) => g.parentId == null || !ids.has(g.parentId))) {
      out.push({ group: top, depth: 0 });
      for (const child of state.groups.filter((g) => g.parentId === top.id)) out.push({ group: child, depth: 1 });
    }
    return out;
  }, [state.groups]);

  const count = (id: number) => state.notes.filter((n) => n.bundleId === id && !n.trashed && !n.archived).length;
  const bundleName = (id: number) => state.bundles.find((b) => b.id === id);
  // Los vecinos con los que un bundle cambia de sitio son los que se ven junto a él.
  const neighbours = (b: Bundle) => (b.archived ? archived : active.filter((x) => x.groupId === b.groupId));
  const move = (b: Bundle, dir: -1 | 1) => {
    const ids = neighbours(b).map((x) => x.id);
    const i = ids.indexOf(b.id);
    [ids[i], ids[i + dir]] = [ids[i + dir]!, ids[i]!];
    reorderBundles.mutate({ ids });
  };

  const menu = menuId != null ? state.bundles.find((b) => b.id === menuId) : undefined;
  const menuIndex = menu ? neighbours(menu).findIndex((b) => b.id === menu.id) : -1;

  const cards = (bundles: Bundle[]) => (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {bundles.map((b) => (
        <article key={b.id} className="cover flex flex-col" style={coverStyle(b.color)}>
          <Contours seed={b.id} />
          <button type="button" onClick={() => go({ name: "bundle", bundleId: b.id })} aria-label={`Abrir bundle ${b.name}`} className="flex min-h-36 w-full flex-1 flex-col p-3.5 text-left">
            <BundleIconView name={b.icon} size={26} />
            <span className="mt-auto block pt-5 text-[1.0625rem] font-extrabold leading-tight" style={{ overflowWrap: "anywhere" }}>{b.name}</span>
            {b.description ? <span className="tiny mt-1 block">{b.description}</span> : null}
            <span className="tiny mt-1 block font-bold">{plural(count(b.id), "nota")}</span>
          </button>
          <button type="button" aria-label={`Acciones del bundle ${b.name}`} onClick={() => setMenuId(b.id)} className="icon-btn absolute right-1 top-1">
            <MoreVertical size={19} aria-hidden />
          </button>
        </article>
      ))}
    </div>
  );

  const loose = active.filter((b) => b.groupId == null || !state.groups.some((g) => g.id === b.groupId));

  return (
    <main className="page page-wide">
      <h1 className="flex items-center gap-2.5 pb-3 pt-4">
        <img src="./icon-192.png" alt="" className="h-10 w-10" />
        <span className="title">Atlas</span>
      </h1>
      <div className="relative">
        <Search size={19} aria-hidden className="dim pointer-events-none absolute left-3.5 top-3.5" />
        <label className="sr-only" htmlFor="global-search">Buscar en todos los bundles</label>
        <input id="global-search" type="search" enterKeyHint="search" value={query} onChange={(e) => { setQuery(e.target.value); setLimit(60); }} placeholder="Buscar en todos los bundles" className="field" style={{ minHeight: "3rem", paddingLeft: "2.75rem", paddingRight: query ? "3rem" : undefined, background: "var(--surface)" }} />
        {query ? (
          <button type="button" aria-label="Borrar la búsqueda" onClick={() => setQuery("")} className="icon-btn absolute right-0.5 top-0.5">
            <X size={18} aria-hidden />
          </button>
        ) : null}
      </div>
      {state.tags.length > 0 ? (
        <div className="scroll-x -mx-4 mt-2.5 flex gap-2 px-4" role="group" aria-label="Buscar por etiqueta">
          {state.tags.map((tag) => (
            <button key={tag.id} type="button" aria-pressed={searchTagId === tag.id} onClick={() => { setSearchTagId(searchTagId === tag.id ? null : tag.id); setLimit(60); }} className="chip" style={tagStyle(tag.color)}>
              {searchTagId === tag.id ? null : <span className="dot" aria-hidden />}
              {tag.name}
            </button>
          ))}
        </div>
      ) : null}

      {searching ? (
        <section className="mt-5" aria-live="polite">
          {found.bundles.length > 0 ? (
            <div className="mb-5">
              <h2 className="section mb-2.5">{plural(found.bundles.length, "bundle")}</h2>
              {cards(found.bundles)}
            </div>
          ) : null}
          <h2 className="section mb-2.5">{plural(found.notes.length, "nota")}</h2>
          {found.notes.length > 0 ? (
            <div className="card list">
              {found.notes.slice(0, limit).map((note) => {
                const b = bundleName(note.bundleId);
                return (
                  <button key={note.id} type="button" onClick={() => openNote(note)} className="row items-start" style={{ display: "block" }}>
                    <span className="flex items-center gap-2 font-bold">
                      <span className="min-w-0" style={{ overflowWrap: "anywhere" }}>{note.title || "Sin título"}</span>
                      {note.pinned ? <Pin size={14} aria-label="Fijada" style={{ color: "var(--accent-text)" }} /> : null}
                    </span>
                    {note.body ? <span className="small dim block">{excerpt(note.body, 130)}</span> : null}
                    <span className="tiny dim mt-1 flex items-center gap-1.5" style={tagStyle(b?.color ?? "#546e7a")}>
                      <span className="dot" aria-hidden />
                      {b?.name}{note.archived || b?.archived ? " · archivada" : ""}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="empty dim">Ninguna nota coincide. Prueba con menos letras.</p>
          )}
          {found.notes.length > limit ? (
            <button type="button" className="btn mt-3 w-full" onClick={() => setLimit(limit + 60)}>
              Ver más ({found.notes.length - limit})
            </button>
          ) : null}
        </section>
      ) : (
        <>
          {recent.length > 0 ? (
            <section className="mt-6">
              <h2 className="section mb-2.5">Recientes</h2>
              <div className="card list md:grid md:grid-cols-2">
                {recent.map((note) => {
                  const b = bundleName(note.bundleId);
                  return (
                    <button key={note.id} type="button" onClick={() => openNote(note)} className="row" style={tagStyle(b?.color ?? "#546e7a")}>
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg" style={{ background: "var(--t)", color: "var(--t-ink)" }}>
                        <BundleIconView name={b?.icon ?? "Folder"} size={18} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block font-bold leading-snug" style={{ overflowWrap: "anywhere" }}>{note.title || excerpt(note.body, 60) || "Sin título"}</span>
                        <span className="tiny dim block">{b?.name} · {formatDateTime(note.updatedAt)}</span>
                      </span>
                      {isOverdue(note) ? <Bell size={16} aria-label="Aviso vencido" style={{ color: "var(--danger)" }} /> : null}
                    </button>
                  );
                })}
              </div>
            </section>
          ) : null}

          <div className="mt-6 grid grid-cols-2 gap-2.5 sm:flex">
            <button type="button" onClick={() => setCreateOpen(true)} className="btn btn-main"><Plus size={19} aria-hidden /> Bundle nuevo</button>
            <button type="button" onClick={() => setGroupForm(true)} className="btn"><FolderPlus size={19} aria-hidden /> Grupo nuevo</button>
          </div>

          {orderedGroups.map(({ group, depth }) => {
            const inside = active.filter((b) => b.groupId === group.id);
            const nested = orderedGroups.some((g) => g.group.parentId === group.id);
            return (
              <section key={group.id} className={depth ? "mt-4 border-l-2 pl-3" : "mt-7"} style={{ borderColor: "var(--border)" }}>
                <div className="mb-1.5 flex items-center">
                  <h2 className={`section flex-1 ${depth ? "dim" : ""}`} style={{ overflowWrap: "anywhere" }}>{group.name}</h2>
                  <button type="button" aria-label={`Acciones del grupo ${group.name}`} onClick={() => setGroupMenu(group)} className="icon-btn -mr-2">
                    <MoreVertical size={19} aria-hidden />
                  </button>
                </div>
                {inside.length > 0 ? cards(inside) : nested ? null : (
                  <p className="empty small dim">Este grupo no tiene bundles a la vista. Elige «{group.name}» al crear o editar uno.</p>
                )}
              </section>
            );
          })}

          {loose.length > 0 ? (
            <section className="mt-6">
              {state.groups.length > 0 ? <h2 className="section mb-2.5">Sin grupo</h2> : null}
              {cards(loose)}
            </section>
          ) : null}

          {active.length === 0 ? (
            <div className="empty mt-6">
              <p className="section">Todo vive en un bundle.</p>
              <p className="small dim mx-auto mt-2 max-w-md">
                Un bundle es un cuaderno con su icono y su color: recetas, películas por ver, notas de estudio. Crea uno
                con «Bundle nuevo» y guarda dentro tus notas.
              </p>
            </div>
          ) : null}

          {archived.length > 0 ? (
            <section className="mt-7">
              <button type="button" onClick={() => setShowArchived(!showArchived)} aria-expanded={showArchived} className="btn btn-plain -ml-3">
                {showArchived ? <ChevronDown size={18} aria-hidden /> : <ChevronRight size={18} aria-hidden />}
                Archivados ({archived.length})
              </button>
              {showArchived ? <div className="mt-2">{cards(archived)}</div> : null}
            </section>
          ) : null}
        </>
      )}

      {createOpen ? (
        <BundleFormSheet title="Bundle nuevo" state={state} onClose={() => setCreateOpen(false)} onDone={(id) => { setCreateOpen(false); go({ name: "bundle", bundleId: id }); }} />
      ) : null}
      {editBundle ? (
        <BundleFormSheet title={`Editar ${editBundle.name}`} state={state} bundle={editBundle} onClose={() => setEditBundle(null)} onDone={() => { setEditBundle(null); say("Cambios guardados."); }} />
      ) : null}
      {groupForm ? <GroupFormSheet onClose={() => setGroupForm(false)} /> : null}
      {groupMenu ? (
        <GroupMenuSheet state={state} group={groupMenu} canNest={groupMenu.parentId == null} onClose={() => setGroupMenu(null)} onDelete={() => { setConfirmGroup(groupMenu); setGroupMenu(null); }} />
      ) : null}

      {menu ? (
        <Sheet title={menu.name} icon={<BundleIconView name={menu.icon} />} onClose={() => setMenuId(null)}>
          <MenuRow icon={<Pencil size={19} aria-hidden />} label="Editar nombre, icono y color" onClick={() => { setEditBundle(menu); setMenuId(null); }} />
          <MenuRow icon={<ArrowUp size={19} aria-hidden />} label="Subir en el orden" disabled={menuIndex <= 0} onClick={() => move(menu, -1)} />
          <MenuRow icon={<ArrowDown size={19} aria-hidden />} label="Bajar en el orden" disabled={menuIndex >= neighbours(menu).length - 1} onClick={() => move(menu, 1)} />
          <MenuRow
            icon={menu.archived ? <ArchiveRestore size={19} aria-hidden /> : <Archive size={19} aria-hidden />}
            label={menu.archived ? "Desarchivar" : "Archivar"}
            onClick={() => {
              const wasArchived = menu.archived;
              updateBundle.mutate({ id: menu.id, archived: !wasArchived }, { onSuccess: () => say(wasArchived ? `«${menu.name}» vuelve a la portada.` : `«${menu.name}» archivado.`, { undo: true }) });
              setMenuId(null);
            }}
          />
          <MenuRow icon={<Trash2 size={19} aria-hidden />} label="Borrar bundle" danger onClick={() => { setConfirmDelete(menu); setMenuId(null); }} />
        </Sheet>
      ) : null}

      {confirmDelete ? (
        <Confirm
          title={`Borrar «${confirmDelete.name}»`}
          message={deleteMessage(state, confirmDelete)}
          confirmLabel="Borrar bundle"
          onCancel={() => setConfirmDelete(null)}
          onConfirm={() => {
            deleteBundle.mutate({ id: confirmDelete.id }, { onSuccess: () => say(`«${confirmDelete.name}» borrado.`, { undo: true }) });
            setConfirmDelete(null);
          }}
        />
      ) : null}
      {confirmGroup ? (
        <Confirm
          title={`Borrar el grupo «${confirmGroup.name}»`}
          message="Sus bundles quedan sin grupo y sus subgrupos suben un nivel. No se borra ninguna nota."
          confirmLabel="Borrar grupo"
          onCancel={() => setConfirmGroup(null)}
          onConfirm={() => {
            deleteGroup.mutate({ id: confirmGroup.id }, { onSuccess: () => say("Grupo borrado.", { undo: true }) });
            setConfirmGroup(null);
          }}
        />
      ) : null}
    </main>
  );
}

export function deleteMessage(state: State, bundle: Bundle): string {
  const all = state.notes.filter((n) => n.bundleId === bundle.id);
  const trash = all.filter((n) => n.trashed).length;
  const what = all.length === 0 ? "No tiene notas; se borran sus etiquetas." : `Se borran ${plural(all.length, "nota")}${trash ? ` (${trash} en la papelera)` : ""} y sus etiquetas.`;
  return `${what} No pasa por la papelera: solo se deshace en el aviso que sale al borrar.`;
}

function GroupFormSheet({ onClose }: { onClose: () => void }) {
  const createGroup = useMut(api.createGroup);
  const say = useSay();
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  return (
    <Sheet title="Grupo nuevo" icon={<FolderPlus size={21} aria-hidden />} onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return setError("Escribe un nombre para el grupo.");
          createGroup.mutate({ name: name.trim() }, { onSuccess: () => { say(`Grupo «${name.trim()}» creado.`); onClose(); } });
        }}
      >
        <Field label="Nombre del grupo" error={error}>
          {(id) => <input id={id} value={name} onChange={(e) => setName(e.target.value)} placeholder="Por ejemplo, Casa" className="field" />}
        </Field>
        <button type="submit" className="btn btn-main w-full">Crear grupo</button>
      </form>
    </Sheet>
  );
}

function GroupMenuSheet({ state, group, canNest, onClose, onDelete }: {
  state: State; group: Group; canNest: boolean; onClose: () => void; onDelete: () => void;
}) {
  const updateGroup = useMut(api.updateGroup);
  const createGroup = useMut(api.createGroup);
  const archiveGroup = useMut(api.archiveGroup);
  const unarchiveGroup = useMut(api.unarchiveGroup);
  const say = useSay();
  const [name, setName] = useState(group.name);
  const [sub, setSub] = useState("");
  const [error, setError] = useState("");
  const [subError, setSubError] = useState("");
  const ids = new Set([group.id, ...state.groups.filter((g) => g.parentId === group.id).map((g) => g.id)]);
  const inside = state.bundles.filter((b) => b.groupId != null && ids.has(b.groupId));
  const open = inside.filter((b) => !b.archived).length;
  const closed = inside.length - open;
  return (
    <Sheet title={group.name} icon={<Folder size={21} aria-hidden />} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return setError("Escribe un nombre para el grupo.");
          updateGroup.mutate({ id: group.id, name: name.trim() }, { onSuccess: () => { say("Grupo renombrado."); onClose(); } });
        }}
      >
        <Field label="Nombre del grupo" error={error}>
          {(id) => (
            <div className="flex gap-2">
              <input id={id} value={name} onChange={(e) => setName(e.target.value)} className="field min-w-0 flex-1" />
              <button type="submit" className="btn">Renombrar</button>
            </div>
          )}
        </Field>
      </form>
      {canNest ? (
        <form
          className="mt-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!sub.trim()) return setSubError("Escribe un nombre para el subgrupo.");
            createGroup.mutate({ name: sub.trim(), parentId: group.id }, { onSuccess: () => { say(`Subgrupo «${sub.trim()}» creado.`); onClose(); } });
          }}
        >
          <Field label="Subgrupo nuevo" error={subError}>
            {(id) => (
              <div className="flex gap-2">
                <input id={id} value={sub} onChange={(e) => setSub(e.target.value)} placeholder="Nombre del subgrupo" className="field min-w-0 flex-1" />
                <button type="submit" className="btn">Crear</button>
              </div>
            )}
          </Field>
        </form>
      ) : null}
      <div className="mt-4">
        <MenuRow icon={<Archive size={19} aria-hidden />} label={`Archivar todo el grupo (${plural(open, "bundle")})`} disabled={open === 0} onClick={() => { archiveGroup.mutate({ id: group.id }, { onSuccess: () => say(`${plural(open, "bundle archivado", "bundles archivados")}.`, { undo: true }) }); onClose(); }} />
        {closed > 0 ? (
          <MenuRow icon={<ArchiveRestore size={19} aria-hidden />} label={`Desarchivar todo el grupo (${plural(closed, "bundle")})`} onClick={() => { unarchiveGroup.mutate({ id: group.id }, { onSuccess: () => say(`${plural(closed, "bundle")} de vuelta en la portada.`, { undo: true }) }); onClose(); }} />
        ) : null}
        <MenuRow icon={<Trash2 size={19} aria-hidden />} label="Borrar grupo" danger onClick={onDelete} />
      </div>
    </Sheet>
  );
}

function BundleFormSheet({ title, state, bundle, onClose, onDone }: {
  title: string; state: State; bundle?: Bundle; onClose: () => void; onDone: (id: number) => void;
}) {
  const createBundle = useMut(api.createBundle);
  const updateBundle = useMut(api.updateBundle);
  const [name, setName] = useState(bundle?.name ?? "");
  const [icon, setIcon] = useState(bundle?.icon ?? "NotebookPen");
  const [color, setColor] = useState(bundle?.color ?? BUNDLE_COLORS[0]!);
  const [description, setDescription] = useState(bundle?.description ?? "");
  const [groupId, setGroupId] = useState<number | null>(bundle?.groupId ?? null);
  const [error, setError] = useState("");
  return (
    <Sheet title={title} icon={<BundleIconView name={icon} />} onClose={onClose}>
      <form
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return setError("Escribe un nombre para el bundle.");
          const data = { name: name.trim(), icon, color, description: description.trim(), groupId };
          if (bundle) updateBundle.mutate({ id: bundle.id, ...data }, { onSuccess: () => onDone(bundle.id) });
          else createBundle.mutate(data, { onSuccess: (r) => onDone(r.id) });
        }}
      >
        <Field label="Nombre" error={error}>
          {(id) => <input id={id} value={name} onChange={(e) => { setName(e.target.value); setError(""); }} placeholder="Por ejemplo, Recetas" className="field" />}
        </Field>
        <Field label="Descripción (opcional)">
          {(id) => <input id={id} value={description} onChange={(e) => setDescription(e.target.value)} className="field" />}
        </Field>
        <IconGrid value={icon} onChange={setIcon} color={color} />
        <ColorRow label="Color" value={color} onChange={setColor} colors={BUNDLE_COLORS} />
        <GroupSelect state={state} value={groupId} onChange={setGroupId} />
        <button type="submit" className="btn btn-main w-full">{bundle ? "Guardar cambios" : "Crear bundle"}</button>
      </form>
    </Sheet>
  );
}

export function GroupSelect({ state, value, onChange }: { state: State; value: number | null; onChange: (v: number | null) => void }) {
  if (state.groups.length === 0) return null;
  return (
    <Field label="Grupo">
      {(id) => (
        <select id={id} value={value ?? ""} onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))} className="field">
          <option value="">Sin grupo</option>
          {state.groups.map((g) => {
            const parent = state.groups.find((p) => p.id === g.parentId);
            return <option key={g.id} value={g.id}>{parent ? `${parent.name}: ${g.name}` : g.name}</option>;
          })}
        </select>
      )}
    </Field>
  );
}
