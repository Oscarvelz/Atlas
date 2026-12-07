import { useMemo, useState } from "react";
import { actionFields } from "./fields";
import type { Actions } from "./api";
import {
Archive, ArrowDown, ArrowUp, Bell, FolderPlus, MoreVertical, Pin, Plus,
Search, Trash2,
} from "lucide-react";
import { api } from "./api";
import {
BUNDLE_COLORS, formatDateTime, isOverdue, stripMarkdown, type Bundle,
type Group, type State,
} from "./lib";
import {
BundleIconView, ColorRow, Confirm, IconGrid, Sheet, ghostBtn, inputStyle,
primaryBtn, useMut,
} from "./ui";

const FIELDS = actionFields<Actions>();

export function Home({
  state,
  onOpenBundle,
  onOpenNote,
}: {
  state: State;
  onOpenBundle: (bundleId: number) => void;
  onOpenNote: (bundleId: number, noteId: number) => void;
}) {
  const [query, setQuery] = useState("");
  const [searchTagId, setSearchTagId] = useState<number | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [groupName, setGroupName] = useState("");
  const [groupError, setGroupError] = useState("");
  const [groupFormOpen, setGroupFormOpen] = useState(false);
  const [menuBundle, setMenuBundle] = useState<Bundle | null>(null);
  const [editBundle, setEditBundle] = useState<Bundle | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Bundle | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [groupMenu, setGroupMenu] = useState<number | null>(null);
  const [renameGroupValue, setRenameGroupValue] = useState("");
  const [renameGroupError, setRenameGroupError] = useState("");
  const [confirmDeleteGroup, setConfirmDeleteGroup] = useState<number | null>(null);
  const [subgroupFor, setSubgroupFor] = useState<number | null>(null);
  const [subgroupName, setSubgroupName] = useState("");

  const createGroup = useMut((args: Parameters<typeof api.createGroup>[0]) => api.createGroup(args));
  const updateGroup = useMut((args: Parameters<typeof api.updateGroup>[0]) => api.updateGroup(args));
  const deleteGroup = useMut((args: { id: number }) => api.deleteGroup(args));
  const archiveGroup = useMut((args: { id: number }) => api.archiveGroup(args));
  const unarchiveGroup = useMut((args: { id: number }) => api.unarchiveGroup(args));
  const updateBundle = useMut((args: Parameters<typeof api.updateBundle>[0]) => api.updateBundle(args));
  const deleteBundle = useMut((args: { id: number }) => api.deleteBundle(args));
  const reorderBundles = useMut((args: { ids: number[] }) => api.reorderBundles(args));

  const searching = query.trim().length > 0 || searchTagId != null;

  const searchResults = useMemo(() => {
    if (!searching) return [];
    const q = query.trim().toLowerCase();
    return state.notes
      .filter((n) => !n.trashed)
      .filter((n) => (searchTagId != null ? n.tagIds.includes(searchTagId) : true))
      .filter((n) => {
        if (!q) return true;
        const tagNames = state.tags
          .filter((t) => n.tagIds.includes(t.id))
          .map((t) => t.name.toLowerCase())
          .join(" ");
        return (
          n.title.toLowerCase().includes(q) ||
          n.body.toLowerCase().includes(q) ||
          tagNames.includes(q)
        );
      })
      .slice()
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, 60);
  }, [searching, query, searchTagId, state.notes, state.tags]);

  const recentNotes = useMemo(
    () =>
      state.notes
        .filter((n) => !n.trashed && !n.archived)
        .slice()
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .slice(0, 6),
    [state.notes],
  );

  const activeBundles = state.bundles.filter((b) => !b.archived);
  const archivedBundles = state.bundles.filter((b) => b.archived);

  // Grupos en orden de portada: cada grupo padre seguido de sus subgrupos.
  const orderedGroups = useMemo(() => {
    const out: { group: Group; depth: number }[] = [];
    const ids = new Set(state.groups.map((g) => g.id));
    const tops = state.groups.filter((g) => g.parentId == null || !ids.has(g.parentId));
    for (const top of tops) {
      out.push({ group: top, depth: 0 });
      for (const child of state.groups.filter((g) => g.parentId === top.id)) {
        out.push({ group: child, depth: 1 });
      }
    }
    return out;
  }, [state.groups]);
  const noteCount = (bundleId: number) =>
    state.notes.filter((n) => n.bundleId === bundleId && !n.trashed).length;

  const swapBundle = (bundle: Bundle, dir: -1 | 1) => {
    const ordered = state.bundles.slice().sort((a, b) => a.position - b.position || a.id - b.id);
    const idx = ordered.findIndex((b) => b.id === bundle.id);
    const other = ordered[idx + dir];
    if (!other) return;
    const ids = ordered.map((b) => b.id);
    ids[idx] = other.id;
    ids[idx + dir] = bundle.id;
    reorderBundles.mutate({ ids });
  };

  const bundleCard = (bundle: Bundle) => (
    <article
      key={bundle.id}
      className="relative rounded-3xl p-4"
      style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
    >
      <button
        type="button"
        onClick={() => onOpenBundle(bundle.id)}
        className="block w-full text-left"
        aria-label={`Abrir bundle ${bundle.name}`}
      >
        <span className="flex h-12 w-12 items-center justify-center rounded-2xl text-white" style={{ background: bundle.color }}>
          <BundleIconView name={bundle.icon} size={24} color="#fff" />
        </span>
        <h3 className="mt-3 pr-6 font-extrabold leading-tight">
          {bundle.name}
          {bundle.isExample ? (
            <span className="ml-2 text-[10px] font-bold" style={{ color: "var(--dim)" }}>
              EJEMPLO
            </span>
          ) : null}
        </h3>
        {bundle.description ? (
          <p className="mt-0.5 block overflow-hidden text-sm" style={{ color: "var(--dim)", maxHeight: "2.7em" }}>
            {bundle.description}
          </p>
        ) : null}
        <p className="mt-2 text-xs font-bold" style={{ color: "var(--dim)" }}>
          {noteCount(bundle.id)} nota{noteCount(bundle.id) === 1 ? "" : "s"}
        </p>
      </button>
      <button
        type="button"
        aria-label={`Acciones del bundle ${bundle.name}`}
        onClick={() => setMenuBundle(bundle)}
        className="absolute right-2 top-2 rounded-full p-2"
        style={{ color: "var(--dim)" }}
      >
        <MoreVertical size={18} aria-hidden />
      </button>
    </article>
  );

  return (
    <div className="mx-auto w-full max-w-5xl px-4 pb-28">
      <div className="pt-4">
        <div className="mb-3 flex items-center gap-2.5 px-1">
          <img src="./icon-192.png" alt="" className="h-10 w-10 rounded-2xl" />
          <span className="text-xl font-extrabold">Atlas</span>
          <span className="text-sm" style={{ color: "var(--dim)" }}>
            tus bundles y notas
          </span>
        </div>
        <div className="flex items-center gap-2 rounded-full px-4 py-1" style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
          <Search size={18} aria-hidden style={{ color: "var(--dim)" }} />
          <label className="sr-only" htmlFor="global-search">Buscar en todos los bundles</label>
          <input
            id="global-search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar en todos los bundles"
            className="w-full bg-transparent py-2 outline-none"
          />
        </div>
        <div className="mt-2 flex gap-1.5 overflow-x-auto pb-1">
          {state.tags.map((tag) => (
            <button
              key={tag.id}
              type="button"
              aria-pressed={searchTagId === tag.id}
              onClick={() => setSearchTagId(searchTagId === tag.id ? null : tag.id)}
              className="shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-bold"
              style={{
                background: searchTagId === tag.id ? tag.color : "var(--surface-alt)",
                color: searchTagId === tag.id ? "#fff" : "var(--text)",
              }}
            >
              {tag.name}
              {tag.bundleId === null ? " · global" : ""}
            </button>
          ))}
        </div>
      </div>

      {searching ? (
        <section className="mt-5">
          <h2 className="text-sm font-extrabold" style={{ color: "var(--dim)" }}>
            {searchResults.length} resultado{searchResults.length === 1 ? "" : "s"}
          </h2>
          <div className="mt-3 space-y-2">
            {searchResults.map((note) => {
              const bundle = state.bundles.find((b) => b.id === note.bundleId);
              return (
                <button
                  key={note.id}
                  type="button"
                  onClick={() => bundle && onOpenNote(bundle.id, note.id)}
                  className="block w-full rounded-2xl p-3 text-left"
                  style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
                >
                  <span className="flex items-center gap-2">
                    {bundle ? <span className="h-2.5 w-2.5 rounded-full" style={{ background: bundle.color }} /> : null}
                    <span className="text-xs font-bold" style={{ color: "var(--dim)" }}>
                      {bundle?.name ?? ""}
                    </span>
                    {note.pinned ? <Pin size={12} aria-hidden style={{ color: "var(--accent)" }} /> : null}
                  </span>
                  <span className="mt-1 block font-bold">{note.title || "Sin título"}</span>
                  <span className="block overflow-hidden text-sm" style={{ color: "var(--dim)", maxHeight: "2.7em" }}>
                    {stripMarkdown(note.body).slice(0, 160)}
                  </span>
                </button>
              );
            })}
            {searchResults.length === 0 ? (
              <p className="py-6 text-center text-sm" style={{ color: "var(--dim)" }}>
                Nada coincide con esa búsqueda.
              </p>
            ) : null}
          </div>
        </section>
      ) : (
        <>
          {recentNotes.length > 0 ? (
            <section className="mt-6">
              <h2 className="text-sm font-extrabold" style={{ color: "var(--dim)" }}>
                RECIENTES
              </h2>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {recentNotes.map((note) => {
                  const bundle = state.bundles.find((b) => b.id === note.bundleId);
                  return (
                    <button
                      key={note.id}
                      type="button"
                      onClick={() => bundle && onOpenNote(bundle.id, note.id)}
                      className="rounded-2xl p-3 text-left"
                      style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
                    >
                      <span className="flex items-center gap-1.5 text-xs font-bold" style={{ color: bundle?.color ?? "var(--dim)" }}>
                        {bundle?.name ?? ""}
                        {isOverdue(note) ? <Bell size={11} aria-hidden style={{ color: "var(--danger)" }} /> : null}
                      </span>
                      <span className="mt-1 block overflow-hidden font-bold leading-snug" style={{ maxHeight: "2.6em" }}>{note.title || "Sin título"}</span>
                      <span className="mt-1 block text-xs" style={{ color: "var(--dim)" }}>
                        {formatDateTime(note.updatedAt)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          ) : null}

          <div className="mt-6 flex flex-wrap gap-2">
            <button type="button" onClick={() => setCreateOpen(true)} className="flex items-center gap-1.5 rounded-full px-4 py-2 font-bold text-white" style={primaryBtn}>
              <Plus size={18} aria-hidden /> Bundle nuevo
            </button>
            <button type="button" onClick={() => setGroupFormOpen(!groupFormOpen)} className="flex items-center gap-1.5 rounded-full px-4 py-2 font-bold" style={ghostBtn}>
              <FolderPlus size={18} aria-hidden /> Grupo nuevo
            </button>
          </div>
          {groupFormOpen ? (
            <form
              className="mt-3 flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (!groupName.trim()) {
                  setGroupError("Escribe un nombre para el grupo.");
                  return;
                }
                setGroupError("");
                createGroup.mutate(
                  { name: groupName.trim() },
                  {
                    onSuccess: () => {
                      setGroupName("");
                      setGroupFormOpen(false);
                    },
                  },
                );
              }}
            >
              <label className="sr-only" htmlFor="new-group">Nombre del grupo</label>
              <input
                id="new-group"
                {...FIELDS.createGroup.name}
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                placeholder="Nombre del grupo"
                className="flex-1 rounded-full px-4 py-2"
                style={inputStyle}
              />
              <button type="submit" className="rounded-full px-4 py-2 font-bold text-white" style={primaryBtn}>
                Crear
              </button>
            </form>
          ) : null}
          {groupFormOpen && groupError ? (
            <p className="mt-2 text-sm font-semibold" style={{ color: "var(--danger)" }}>
              {groupError}
            </p>
          ) : null}

          {orderedGroups.map(({ group, depth }) => {
            const bundles = activeBundles.filter((b) => b.groupId === group.id);
            return (
              <section key={group.id} className={depth ? "mt-5" : "mt-7"} style={depth ? { marginLeft: 20 } : undefined}>
                <div className="flex items-center gap-2">
                  <h2 className={`flex-1 font-extrabold ${depth ? "text-base" : "text-lg"}`}>{group.name}</h2>
                  <button
                    type="button"
                    aria-label={`Acciones del grupo ${group.name}`}
                    onClick={() => {
                      setGroupMenu(groupMenu === group.id ? null : group.id);
                      setRenameGroupValue(group.name);
                    }}
                    className="rounded-full p-2"
                    style={{ color: "var(--dim)" }}
                  >
                    <MoreVertical size={18} aria-hidden />
                  </button>
                </div>
                {groupMenu === group.id ? (
                  <div className="mb-3 rounded-2xl p-3" style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
                    <form
                      className="flex gap-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!renameGroupValue.trim()) {
                          setRenameGroupError("Escribe un nombre para el grupo.");
                          return;
                        }
                        setRenameGroupError("");
                        updateGroup.mutate({ id: group.id, name: renameGroupValue.trim() });
                        setGroupMenu(null);
                      }}
                    >
                      <label className="sr-only" htmlFor={`rename-group-${group.id}`}>Renombrar grupo</label>
                      <input
                        id={`rename-group-${group.id}`}
                        {...FIELDS.updateGroup.name}
                        value={renameGroupValue}
                        onChange={(e) => setRenameGroupValue(e.target.value)}
                        className="flex-1 rounded-full px-3 py-1.5 text-sm"
                        style={inputStyle}
                      />
                      <button type="submit" className="rounded-full px-3 py-1.5 text-sm font-bold" style={ghostBtn}>
                        Renombrar
                      </button>
                    </form>
                    {renameGroupError ? (
                      <p className="mt-2 text-sm font-semibold" style={{ color: "var(--danger)" }}>
                        {renameGroupError}
                      </p>
                    ) : null}
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          archiveGroup.mutate({ id: group.id });
                          setGroupMenu(null);
                        }}
                        className="flex items-center gap-1 rounded-full px-3 py-1.5 text-sm font-bold"
                        style={ghostBtn}
                      >
                        <Archive size={14} aria-hidden /> Archivar todo el grupo
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          unarchiveGroup.mutate({ id: group.id });
                          setGroupMenu(null);
                        }}
                        className="flex items-center gap-1 rounded-full px-3 py-1.5 text-sm font-bold"
                        style={ghostBtn}
                      >
                        Desarchivar todo el grupo
                      </button>
                      {depth === 0 ? (
                        <button
                          type="button"
                          onClick={() => {
                            setSubgroupFor(subgroupFor === group.id ? null : group.id);
                            setSubgroupName("");
                          }}
                          className="flex items-center gap-1 rounded-full px-3 py-1.5 text-sm font-bold"
                          style={ghostBtn}
                        >
                          <FolderPlus size={14} aria-hidden /> Crear subgrupo
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteGroup(group.id)}
                        className="flex items-center gap-1 rounded-full px-3 py-1.5 text-sm font-bold"
                        style={{ color: "var(--danger)" }}
                      >
                        <Trash2 size={14} aria-hidden /> Borrar grupo
                      </button>
                    </div>
                    {subgroupFor === group.id ? (
                      <form
                        className="mt-2 flex gap-2"
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (!subgroupName.trim()) return;
                          createGroup.mutate(
                            { name: subgroupName.trim(), parentId: group.id },
                            {
                              onSuccess: () => {
                                setSubgroupName("");
                                setSubgroupFor(null);
                                setGroupMenu(null);
                              },
                            },
                          );
                        }}
                      >
                        <label className="sr-only" htmlFor={`new-subgroup-${group.id}`}>Nombre del subgrupo</label>
                        <input
                          id={`new-subgroup-${group.id}`}
                          value={subgroupName}
                          onChange={(e) => setSubgroupName(e.target.value)}
                          placeholder="Nombre del subgrupo"
                          className="flex-1 rounded-full px-3 py-1.5 text-sm"
                          style={inputStyle}
                        />
                        <button type="submit" className="rounded-full px-3 py-1.5 text-sm font-bold text-white" style={primaryBtn}>
                          Crear
                        </button>
                      </form>
                    ) : null}
                  </div>
                ) : null}
                {bundles.length > 0 ? (
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">{bundles.map(bundleCard)}</div>
                ) : (
                  <p
                    className="rounded-2xl px-4 py-3 text-sm"
                    style={{ color: "var(--dim)", background: "var(--surface)", border: "1px dashed var(--border)" }}
                  >
                    Sin bundles en este grupo. Mueve uno aquí desde sus ajustes.
                  </p>
                )}
              </section>
            );
          })}

          {activeBundles.some((b) => b.groupId === null) || state.groups.length === 0 ? (
            <section className="mt-7">
              {state.groups.length > 0 ? (
                <h2 className="mb-3 text-lg font-extrabold">Sin grupo</h2>
              ) : null}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {activeBundles.filter((b) => b.groupId === null).map(bundleCard)}
              </div>
            </section>
          ) : null}

          {activeBundles.length === 0 && state.groups.length === 0 ? (
            <div className="mt-10 rounded-3xl p-8 text-center" style={{ background: "var(--surface)", border: "1px dashed var(--border)" }}>
              <p className="font-extrabold">Todo vive en un bundle.</p>
              <p className="mx-auto mt-2 max-w-md text-sm" style={{ color: "var(--dim)" }}>
                Un bundle es un cuaderno con su nombre, su icono y su color: recetas, películas por ver, notas de
                estudio, un diario, listas de libros. Crea el primero y dentro guarda tus notas con etiquetas,
                recordatorios y tableros.
              </p>
              <button type="button" onClick={() => setCreateOpen(true)} className="mt-4 rounded-full px-5 py-2.5 font-bold text-white" style={primaryBtn}>
                Crear mi primer bundle
              </button>
            </div>
          ) : null}

          {archivedBundles.length > 0 ? (
            <section className="mt-8">
              <button type="button" onClick={() => setShowArchived(!showArchived)} aria-expanded={showArchived} className="text-sm font-extrabold" style={{ color: "var(--dim)" }}>
                ARCHIVADOS ({archivedBundles.length}) {showArchived ? "· ocultar" : "· mostrar"}
              </button>
              {showArchived ? (
                <div className="mt-3 grid grid-cols-2 gap-3 opacity-75 sm:grid-cols-3 lg:grid-cols-4">
                  {archivedBundles.map(bundleCard)}
                </div>
              ) : null}
            </section>
          ) : null}
        </>
      )}

      {createOpen ? (
        <BundleFormSheet
          title="Bundle nuevo"
          state={state}
          onClose={() => setCreateOpen(false)}
          onDone={(id) => {
            setCreateOpen(false);
            onOpenBundle(id);
          }}
        />
      ) : null}

      {editBundle ? (
        <BundleFormSheet
          title={`Editar ${editBundle.name}`}
          state={state}
          bundle={editBundle}
          onClose={() => setEditBundle(null)}
          onDone={() => setEditBundle(null)}
        />
      ) : null}

      {menuBundle ? (
        <Sheet
          title={menuBundle.name}
          icon={<BundleIconView name={menuBundle.icon} size={20} color={menuBundle.color} />}
          onClose={() => setMenuBundle(null)}
        >
          <div className="space-y-1">
            <MenuRow label="Editar nombre, icono y color" onClick={() => { setEditBundle(menuBundle); setMenuBundle(null); }} />
            <MenuRow
              label="Subir en el orden"
              icon={<ArrowUp size={17} aria-hidden />}
              onClick={() => { swapBundle(menuBundle, -1); setMenuBundle(null); }}
            />
            <MenuRow
              label="Bajar en el orden"
              icon={<ArrowDown size={17} aria-hidden />}
              onClick={() => { swapBundle(menuBundle, 1); setMenuBundle(null); }}
            />
            <MenuRow
              label={menuBundle.archived ? "Desarchivar" : "Archivar"}
              icon={<Archive size={17} aria-hidden />}
              onClick={() => {
                updateBundle.mutate({ id: menuBundle.id, archived: !menuBundle.archived });
                setMenuBundle(null);
              }}
            />
            <MenuRow
              label="Borrar bundle"
              icon={<Trash2 size={17} aria-hidden />}
              danger
              onClick={() => { setConfirmDelete(menuBundle); setMenuBundle(null); }}
            />
          </div>
        </Sheet>
      ) : null}

      {confirmDelete ? (
        <Confirm
          title={`Borrar «${confirmDelete.name}»`}
          message="Se borrará el bundle con todas sus notas y etiquetas. Esto no se puede deshacer."
          confirmLabel="Borrar bundle"
          icon={<Trash2 size={20} aria-hidden />}
          onCancel={() => setConfirmDelete(null)}
          onConfirm={() => {
            deleteBundle.mutate({ id: confirmDelete.id });
            setConfirmDelete(null);
          }}
        />
      ) : null}

      {confirmDeleteGroup != null ? (
        <Confirm
          title="Borrar el grupo"
          message="El grupo se borra; sus bundles quedan sin grupo y sus subgrupos suben un nivel. Nada más se borra."
          confirmLabel="Borrar grupo"
          icon={<Trash2 size={20} aria-hidden />}
          onCancel={() => setConfirmDeleteGroup(null)}
          onConfirm={() => {
            deleteGroup.mutate({ id: confirmDeleteGroup });
            setConfirmDeleteGroup(null);
          }}
        />
      ) : null}
    </div>
  );
}

function MenuRow({
  label,
  icon,
  onClick,
  danger,
}: {
  label: string;
  icon?: React.ReactNode;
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
      {icon}
      {label}
    </button>
  );
}

export function BundleFormSheet({
  title,
  state,
  bundle,
  onClose,
  onDone,
}: {
  title: string;
  state: State;
  bundle?: Bundle;
  onClose: () => void;
  onDone: (id: number) => void;
}) {
  const createBundle = useMut((args: Parameters<typeof api.createBundle>[0]) => api.createBundle(args));
  const updateBundle = useMut((args: Parameters<typeof api.updateBundle>[0]) => api.updateBundle(args));
  const [name, setName] = useState(bundle?.name ?? "");
  const [icon, setIcon] = useState(bundle?.icon ?? "NotebookPen");
  const [color, setColor] = useState(bundle?.color ?? BUNDLE_COLORS[0] ?? "#b6491f");
  const [description, setDescription] = useState(bundle?.description ?? "");
  const [groupId, setGroupId] = useState<number | "">(bundle?.groupId ?? "");
  const [error, setError] = useState("");

  return (
    <Sheet title={title} icon={<BundleIconView name={icon} size={20} color={color} />} onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) {
            setError("Escribe un nombre para el bundle.");
            return;
          }
          if (bundle) {
            updateBundle.mutate(
              {
                id: bundle.id,
                name: name.trim(),
                icon,
                color,
                description,
                groupId: groupId === "" ? null : Number(groupId),
              },
              { onSuccess: () => onDone(bundle.id) },
            );
          } else {
            createBundle.mutate(
              {
                name: name.trim(),
                icon,
                color,
                description,
                groupId: groupId === "" ? null : Number(groupId),
              },
              { onSuccess: (r) => onDone(r.id) },
            );
          }
        }}
      >
        <div>
          <label className="mb-1 block text-sm font-bold" htmlFor="bf-name">Nombre</label>
          <input id="bf-name" {...(bundle ? FIELDS.updateBundle.name : FIELDS.createBundle.name)} value={name} onChange={(e) => setName(e.target.value)} placeholder="Ej. Recetas" className="w-full rounded-xl px-3 py-2" style={inputStyle} />
          {error ? (
            <p className="mt-1 text-sm font-semibold" style={{ color: "var(--danger)" }}>
              {error}
            </p>
          ) : null}
        </div>
        <div>
          <label className="mb-1 block text-sm font-bold" htmlFor="bf-desc">Descripción (opcional)</label>
          <input id="bf-desc" {...(bundle ? FIELDS.updateBundle.description : FIELDS.createBundle.description)} value={description} onChange={(e) => setDescription(e.target.value)} className="w-full rounded-xl px-3 py-2" style={inputStyle} />
        </div>
        <IconGrid value={icon} onChange={setIcon} color={color} />
        <ColorRow label="Color" value={color} onChange={setColor} colors={BUNDLE_COLORS} />
        <div>
          <label className="mb-1 block text-sm font-bold" htmlFor="bf-group">Grupo</label>
          <select
            id="bf-group"
            value={groupId}
            onChange={(e) => setGroupId(e.target.value === "" ? "" : Number(e.target.value))}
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
          {bundle ? "Guardar cambios" : "Crear bundle"}
        </button>
      </form>
    </Sheet>
  );
}
