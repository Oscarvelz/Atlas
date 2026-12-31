import { useState } from "react";
import { ArrowDown, ArrowUp, ChevronDown, ChevronUp, Trash2 } from "lucide-react";
import { api } from "./api";
import { BUNDLE_COLORS, plural, type State, type Tag, type TagAction } from "./lib";
import { ColorRow, Confirm, Field, Toggle, tagStyle, useMut, useSay } from "./ui";

export function TagManager({ state, bundleId }: { state: State; bundleId: number | null }) {
  const createTag = useMut(api.createTag);
  const reorderTags = useMut(api.reorderTags);
  const say = useSay();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [color, setColor] = useState("#5f7a5a");
  const [isTask, setIsTask] = useState(false);
  const tags = state.tags.filter((t) => t.bundleId === bundleId);

  const move = (tag: Tag, dir: -1 | 1) => {
    const ids = tags.map((t) => t.id);
    const i = ids.indexOf(tag.id);
    [ids[i], ids[i + dir]] = [ids[i + dir]!, ids[i]!];
    reorderTags.mutate({ ids });
  };

  return (
    <div className="space-y-3">
      {tags.length > 0 ? (
        <div className="card list">
          {tags.map((tag, i) => (
            <TagRow key={tag.id} state={state} tag={tag} onMove={(dir) => move(tag, dir)} isFirst={i === 0} isLast={i === tags.length - 1} />
          ))}
        </div>
      ) : (
        <p className="small dim">Todavía no hay etiquetas aquí.</p>
      )}
      {adding ? (
        <form
          className="card space-y-4 p-3.5"
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim()) return setError("Escribe un nombre para la etiqueta.");
            if (tags.some((t) => t.name.toLowerCase() === name.trim().toLowerCase())) return setError("Ya hay una etiqueta con ese nombre aquí.");
            createTag.mutate({ bundleId, name: name.trim(), color, isTask }, {
              onSuccess: () => {
                say(`Etiqueta «${name.trim()}» creada.`);
                setName("");
                setIsTask(false);
                setAdding(false);
              },
            });
          }}
        >
          <Field label="Nombre de la etiqueta nueva" error={error}>
            {(id) => <input id={id} value={name} onChange={(e) => { setName(e.target.value); setError(""); }} placeholder="Por ejemplo, Pendiente" className="field" />}
          </Field>
          <ColorRow label="Color" value={color} onChange={setColor} colors={BUNDLE_COLORS} />
          <Toggle label="Etiqueta de tarea" hint="Las notas con esta etiqueta se pueden marcar completas." checked={isTask} onChange={setIsTask} />
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="btn" onClick={() => setAdding(false)}>Cancelar</button>
            <button type="submit" className="btn btn-main">Crear etiqueta</button>
          </div>
        </form>
      ) : (
        <button type="button" className="btn w-full" onClick={() => setAdding(true)}>Etiqueta nueva</button>
      )}
    </div>
  );
}

function TagRow({ state, tag, onMove, isFirst, isLast }: {
  state: State; tag: Tag; onMove: (dir: -1 | 1) => void; isFirst: boolean; isLast: boolean;
}) {
  const updateTag = useMut(api.updateTag);
  const deleteTag = useMut(api.deleteTag);
  const say = useSay();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(tag.name);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const save = (patch: Partial<Pick<Tag, "name" | "color" | "isTask" | "actions">>) => updateTag.mutate({ id: tag.id, ...patch });
  const uses = state.notes.filter((n) => n.tagIds.includes(tag.id)).length;

  const archive = tag.actions.some((a) => a.type === "archivar");
  const moveTo = tag.actions.find((a) => a.type === "mover")?.bundleId ?? null;
  const swapTo = tag.actions.find((a) => a.type === "intercambiar")?.tagId ?? null;
  const setActions = (a: boolean, m: number | null, s: number | null) => {
    const actions: TagAction[] = [];
    if (a) actions.push({ type: "archivar" });
    if (m != null) actions.push({ type: "mover", bundleId: m });
    if (s != null) actions.push({ type: "intercambiar", tagId: s });
    save({ actions });
  };
  const swaps = state.tags.filter((t) => t.id !== tag.id && (t.bundleId === tag.bundleId || t.bundleId === null));
  const targets = state.bundles.filter((b) => !b.archived && b.id !== tag.bundleId);

  return (
    <div style={tagStyle(tag.color)}>
      <div className="flex items-center gap-0.5 py-1 pl-3.5 pr-1">
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={`Editar etiqueta ${tag.name}`} className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5 text-left">
          <span className="dot" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block font-bold leading-snug" style={{ overflowWrap: "anywhere" }}>{tag.name}</span>
            <span className="tiny dim block">
              {plural(uses, "nota")}{tag.isTask ? " · de tarea" : ""}{tag.actions.length > 0 ? ` · ${plural(tag.actions.length, "botón", "botones")}` : ""}
            </span>
          </span>
          {open ? <ChevronUp size={18} className="dim" aria-hidden /> : <ChevronDown size={18} className="dim" aria-hidden />}
        </button>
        <button type="button" aria-label={`Subir etiqueta ${tag.name}`} disabled={isFirst} onClick={() => onMove(-1)} className="icon-btn"><ArrowUp size={18} aria-hidden /></button>
        <button type="button" aria-label={`Bajar etiqueta ${tag.name}`} disabled={isLast} onClick={() => onMove(1)} className="icon-btn"><ArrowDown size={18} aria-hidden /></button>
      </div>
      {open ? (
        <div className="space-y-4 px-3.5 pb-4 pt-1">
          <Field label="Nombre" error={name.trim() ? "" : "El nombre no puede quedar vacío; se conserva el anterior."}>
            {(id) => <input id={id} value={name} onChange={(e) => { setName(e.target.value); if (e.target.value.trim()) save({ name: e.target.value.trim() }); }} className="field" />}
          </Field>
          <ColorRow label="Color" value={tag.color} onChange={(color) => save({ color })} colors={BUNDLE_COLORS} />
          <Toggle label="Etiqueta de tarea" hint="Las notas con esta etiqueta se pueden marcar completas." checked={tag.isTask} onChange={(isTask) => save({ isTask })} />
          <div className="border-t pt-3" style={{ borderColor: "var(--border)" }}>
            <h4 className="font-bold">Botones que pone en sus notas</h4>
            <Toggle label="Archivar la nota" checked={archive} onChange={(v) => setActions(v, moveTo, swapTo)} />
            {targets.length > 0 ? (
              <div className="mt-2">
                <Field label="Mover la nota a otro bundle">
                  {(id) => (
                    <select id={id} value={moveTo ?? ""} onChange={(e) => setActions(archive, e.target.value === "" ? null : Number(e.target.value), swapTo)} className="field">
                      <option value="">Sin este botón</option>
                      {targets.map((b) => <option key={b.id} value={b.id}>Mover a {b.name}</option>)}
                    </select>
                  )}
                </Field>
              </div>
            ) : null}
            {swaps.length > 0 ? (
              <div className="mt-3">
                <Field label="Cambiar esta etiqueta por otra">
                  {(id) => (
                    <select id={id} value={swapTo ?? ""} onChange={(e) => setActions(archive, moveTo, e.target.value === "" ? null : Number(e.target.value))} className="field">
                      <option value="">Sin este botón</option>
                      {swaps.map((t) => <option key={t.id} value={t.id}>Cambiar por {t.name}</option>)}
                    </select>
                  )}
                </Field>
              </div>
            ) : null}
          </div>
          <button type="button" onClick={() => setConfirmDelete(true)} className="btn btn-danger w-full"><Trash2 size={17} aria-hidden /> Borrar etiqueta</button>
        </div>
      ) : null}
      {confirmDelete ? (
        <Confirm
          title={`Borrar «${tag.name}»`}
          message={uses > 0 ? `Se quita de ${plural(uses, "nota")}. Las notas se quedan.` : "Ninguna nota la lleva."}
          confirmLabel="Borrar etiqueta"
          onCancel={() => setConfirmDelete(false)}
          onConfirm={() => {
            setConfirmDelete(false);
            deleteTag.mutate({ id: tag.id }, { onSuccess: () => say(`Etiqueta «${tag.name}» borrada.`, { undo: true }) });
          }}
        />
      ) : null}
    </div>
  );
}
