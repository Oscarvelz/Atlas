import { useState } from "react";
import { ArrowDown, ArrowUp, ChevronDown, ChevronUp, Plus, Trash2, X } from "lucide-react";
import { api } from "./api";
import { BUNDLE_COLORS, plural, tagsFor, type State, type Tag, type TagAction } from "./lib";
import { TagPick } from "./Attach";
import { ColorRow, Confirm, Field, Segmented, Sheet, Toggle, tagStyle, useMut, useSay } from "./ui";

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

  const [adding, setAdding] = useState(false);
  const label = (a: TagAction): string => {
    if (a.type === "archivar") return "Archivar la nota";
    if (a.type === "completar") return "Marcarla hecha";
    if (a.type === "mover") {
      const b = state.bundles.find((x) => x.id === a.bundleId)?.name ?? "un bundle borrado";
      const names = (a.tagIds ?? []).map((id) => state.tags.find((t) => t.id === id)?.name).filter(Boolean);
      return a.tags === "elegir" ? `Mover a ${b}, eligiendo etiquetas` : a.tags === "fijas" && names.length > 0 ? `Mover a ${b} con ${names.join(", ")}` : `Mover a ${b}`;
    }
    return `Cambiar por ${state.tags.find((t) => t.id === a.tagId)?.name ?? "otra"}${a.archive ? " y archivar" : ""}`;
  };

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
            <p className="tiny dim mt-0.5">Salen en la nota, en su tarjeta y en el tablero.</p>
            {tag.actions.map((a, i) => (
              <div key={i} className="mt-1.5 flex items-center rounded-xl pl-3" style={{ background: "var(--surface-alt)" }}>
                <span className="small min-w-0 flex-1 py-2 font-semibold" style={{ overflowWrap: "anywhere" }}>{label(a)}</span>
                <button type="button" aria-label={`Quitar el botón ${label(a)}`} onClick={() => save({ actions: tag.actions.filter((_, k) => k !== i) })} className="icon-btn"><X size={18} aria-hidden /></button>
              </div>
            ))}
            <button type="button" onClick={() => setAdding(true)} className="btn btn-sm mt-2"><Plus size={16} aria-hidden /> Añadir un botón</button>
          </div>
          <button type="button" onClick={() => setConfirmDelete(true)} className="btn btn-danger w-full"><Trash2 size={17} aria-hidden /> Borrar etiqueta</button>
        </div>
      ) : null}
      {adding ? <ActionSheet state={state} tag={tag} onClose={() => setAdding(false)} onAdd={(a) => { setAdding(false); save({ actions: [...tag.actions, a] }); }} /> : null}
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

/** Un botón nuevo para las notas que lleven la etiqueta. */
function ActionSheet({ state, tag, onClose, onAdd }: { state: State; tag: Tag; onClose: () => void; onAdd: (a: TagAction) => void }) {
  const targets = state.bundles.filter((b) => !b.archived && b.id !== tag.bundleId);
  const swaps = state.tags.filter((t) => t.id !== tag.id && (t.bundleId === tag.bundleId || t.bundleId === null));
  const has = (type: TagAction["type"]) => tag.actions.some((a) => a.type === type);
  const kinds = [
    ...(targets.length > 0 ? [{ value: "mover", label: "Mover la nota a otro bundle" }] : []),
    ...(swaps.length > 0 ? [{ value: "intercambiar", label: "Cambiar esta etiqueta por otra" }] : []),
    ...(has("completar") ? [] : [{ value: "completar", label: "Marcar la nota hecha" }]),
    ...(has("archivar") ? [] : [{ value: "archivar", label: "Archivar la nota" }]),
  ] as { value: TagAction["type"]; label: string }[];
  const [type, setType] = useState<TagAction["type"] | "">(kinds[0]?.value ?? "");
  const [bundleId, setBundleId] = useState(targets[0]?.id ?? 0);
  const [how, setHow] = useState<"nada" | "fijas" | "elegir">("nada");
  const [tagIds, setTagIds] = useState<number[]>([]);
  const [tagId, setTagId] = useState(swaps[0]?.id ?? 0);
  const [archive, setArchive] = useState(false);
  const target = state.bundles.find((b) => b.id === bundleId);
  const add = () => {
    if (type === "mover") onAdd({ type, bundleId, ...(how === "nada" ? {} : { tags: how, tagIds: how === "fijas" ? tagIds : [] }) });
    else if (type === "intercambiar") onAdd({ type, tagId, ...(archive ? { archive } : {}) });
    else if (type) onAdd({ type });
  };
  return (
    <Sheet title={`Botón para «${tag.name}»`} onClose={onClose}>
      {kinds.length === 0 ? <p className="small dim">Ya tiene todos los botones que puede llevar.</p> : (
        <div className="space-y-4">
          <Field label="Al tocarlo">{(id) => <select id={id} value={type} onChange={(e) => setType(e.target.value as TagAction["type"])} className="field">{kinds.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}</select>}</Field>
          {type === "mover" ? (
            <>
              <Field label="A qué bundle">{(id) => <select id={id} value={bundleId} onChange={(e) => { setBundleId(Number(e.target.value)); setTagIds([]); }} className="field">{targets.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>}</Field>
              <div>
                <span className="label">Etiquetas que tendrá allí</span>
                <Segmented label="Etiquetas que tendrá allí" value={how} onChange={setHow} options={[{ value: "nada", label: "Ninguna" }, { value: "fijas", label: "Siempre estas" }, { value: "elegir", label: "Preguntar" }]} />
              </div>
              {how === "fijas" && target ? (tagsFor(state, target).length > 0 ? <TagPick label={`Etiquetas de ${target.name}`} tags={tagsFor(state, target)} value={tagIds} onChange={setTagIds} /> : <p className="small dim">«{target.name}» todavía no tiene etiquetas.</p>) : null}
            </>
          ) : null}
          {type === "intercambiar" ? (
            <>
              <Field label="Por cuál">{(id) => <select id={id} value={tagId} onChange={(e) => setTagId(Number(e.target.value))} className="field">{swaps.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>}</Field>
              <Toggle label="Y archivar la nota" checked={archive} onChange={setArchive} />
            </>
          ) : null}
          <button type="button" onClick={add} className="btn btn-main w-full">Añadir botón</button>
        </div>
      )}
    </Sheet>
  );
}
