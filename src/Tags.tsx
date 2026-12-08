import { useState } from "react";
import { ArrowDown, ArrowUp, Trash2 } from "lucide-react";
import { actionFields } from "./fields";
import type { Actions } from "./api";
import { api } from "./api";
import { BUNDLE_COLORS, type State, type Tag, type TagAction } from "./lib";
import { ColorRow, Toggle, ghostBtn, inputStyle, primaryBtn, useMut } from "./ui";

const FIELDS = actionFields<Actions>();

export function TagManager({
  state,
  bundleId,
  heading,
}: {
  state: State;
  bundleId: number | null;
  heading?: string;
}) {
  const createTag = useMut((args: Parameters<typeof api.createTag>[0]) => api.createTag(args));
  const updateTag = useMut((args: Parameters<typeof api.updateTag>[0]) => api.updateTag(args));
  const deleteTag = useMut((args: { id: number }) => api.deleteTag(args));
  const [name, setName] = useState("");
  const [nameError, setNameError] = useState("");
  const [color, setColor] = useState(BUNDLE_COLORS[2] ?? "#5f7a5a");
  const [isTask, setIsTask] = useState(false);

  const tags = state.tags
    .filter((t) => t.bundleId === bundleId)
    .slice()
    .sort((a, b) => a.position - b.position || a.id - b.id);

  const swap = (tag: Tag, dir: -1 | 1) => {
    const idx = tags.findIndex((t) => t.id === tag.id);
    const other = tags[idx + dir];
    if (!other) return;
    updateTag.mutate({ id: tag.id, position: other.position });
    updateTag.mutate({ id: other.id, position: tag.position });
  };

  return (
    <section>
      {heading ? <h3 className="text-sm font-extrabold">{heading}</h3> : null}
      <div className="mt-3 space-y-3">
        {tags.map((tag) => (
          <TagRow
            key={tag.id}
            state={state}
            tag={tag}
            onSave={(patch) => updateTag.mutate({ id: tag.id, ...patch })}
            onDelete={() => deleteTag.mutate({ id: tag.id })}
            onMove={(dir) => swap(tag, dir)}
            isFirst={tags[0]?.id === tag.id}
            isLast={tags[tags.length - 1]?.id === tag.id}
          />
        ))}
        {tags.length === 0 ? (
          <p className="text-sm" style={{ color: "var(--dim)" }}>
            Todavía no hay etiquetas aquí.
          </p>
        ) : null}
      </div>
      <form
        className="mt-4 space-y-3 rounded-2xl p-3"
        style={{ border: "1px dashed var(--border)" }}
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) {
            setNameError("Escribe un nombre para la etiqueta.");
            return;
          }
          setNameError("");
          createTag.mutate(
            { bundleId, name: name.trim(), color, isTask },
            {
              onSuccess: () => {
                setName("");
                setIsTask(false);
              },
            },
          );
        }}
      >
        <label className="block text-sm font-bold" htmlFor={`tag-name-${bundleId ?? "global"}`}>
          Nombre de la etiqueta nueva
        </label>
        <input
          id={`tag-name-${bundleId ?? "global"}`}
          {...FIELDS.createTag.name}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Ej. Pendiente"
          className="w-full rounded-xl px-3 py-2"
          style={inputStyle}
        />
        {nameError ? (
          <p className="text-sm font-semibold" style={{ color: "var(--danger)" }}>
            {nameError}
          </p>
        ) : null}
        <ColorRow label="Color" value={color} onChange={setColor} colors={BUNDLE_COLORS} />
        <Toggle
          label="Etiqueta de tarea"
          hint="Las notas con esta etiqueta se pueden marcar completas."
          checked={isTask}
          onChange={setIsTask}
        />
        <button type="submit" className="w-full rounded-full px-4 py-2 font-bold text-white" style={primaryBtn}>
          Crear etiqueta
        </button>
      </form>
    </section>
  );
}

function TagRow({
  state,
  tag,
  onSave,
  onDelete,
  onMove,
  isFirst,
  isLast,
}: {
  state: State;
  tag: Tag;
  onSave: (patch: {
    name?: string;
    color?: string;
    isTask?: boolean;
    actions?: TagAction[];
  }) => void;
  onDelete: () => void;
  onMove: (dir: -1 | 1) => void;
  isFirst: boolean;
  isLast: boolean;
}) {
  const [name, setName] = useState(tag.name);
  const [color, setColor] = useState(tag.color);
  const [open, setOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const archiveAction = tag.actions.find((a) => a.type === "archivar");
  const moveAction = tag.actions.find((a) => a.type === "mover");
  const swapAction = tag.actions.find((a) => a.type === "intercambiar");
  const [wantsArchive, setWantsArchive] = useState(Boolean(archiveAction));
  const [moveTo, setMoveTo] = useState<number | "">(moveAction?.bundleId ?? "");
  const [swapTo, setSwapTo] = useState<number | "">(swapAction?.tagId ?? "");

  const swapCandidates = state.tags.filter(
    (t) => t.id !== tag.id && (t.bundleId === tag.bundleId || t.bundleId === null),
  );

  const saveActions = (archive: boolean, move: number | "", swap: number | "") => {
    const actions: TagAction[] = [];
    if (archive) actions.push({ type: "archivar" });
    if (move !== "") actions.push({ type: "mover", bundleId: Number(move) });
    if (swap !== "") actions.push({ type: "intercambiar", tagId: Number(swap) });
    onSave({ actions });
  };

  return (
    <div className="rounded-2xl p-3" style={{ border: "1px solid var(--border)" }}>
      <div className="flex items-center gap-2">
        <span className="h-4 w-4 shrink-0 rounded-full" style={{ background: tag.color }} aria-hidden />
        <span className="flex-1 font-bold">
          {tag.name}
          {tag.isTask ? <span className="ml-1 text-xs" style={{ color: "var(--sage)" }}>· tarea</span> : null}
          {tag.actions.length > 0 ? (
            <span className="ml-1 text-xs" style={{ color: "var(--dim)" }}>
              · {tag.actions.length} botón{tag.actions.length === 1 ? "" : "es"}
            </span>
          ) : null}
        </span>
        <button type="button" aria-label={`Subir prioridad de ${tag.name}`} disabled={isFirst} onClick={() => onMove(-1)} className="rounded-full p-1.5 disabled:opacity-30" style={ghostBtn}>
          <ArrowUp size={16} aria-hidden />
        </button>
        <button type="button" aria-label={`Bajar prioridad de ${tag.name}`} disabled={isLast} onClick={() => onMove(1)} className="rounded-full p-1.5 disabled:opacity-30" style={ghostBtn}>
          <ArrowDown size={16} aria-hidden />
        </button>
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="rounded-full px-3 py-1.5 text-xs font-bold" style={ghostBtn}>
          {open ? "Cerrar" : "Editar"}
        </button>
        {confirmDelete ? (
          <span className="flex items-center gap-1">
            <span className="text-xs font-bold" style={{ color: "var(--danger)" }}>
              ¿Borrarla de todas sus notas?
            </span>
            <button type="button" onClick={onDelete} className="rounded-full px-2.5 py-1 text-xs font-bold text-white" style={{ background: "var(--danger)" }}>
              Sí
            </button>
            <button type="button" onClick={() => setConfirmDelete(false)} className="rounded-full px-2.5 py-1 text-xs font-bold" style={ghostBtn}>
              No
            </button>
          </span>
        ) : (
          <button type="button" aria-label={`Borrar etiqueta ${tag.name}`} onClick={() => setConfirmDelete(true)} className="rounded-full p-1.5" style={{ color: "var(--danger)" }}>
            <Trash2 size={16} aria-hidden />
          </button>
        )}
      </div>
      {open ? (
        <div className="mt-3 space-y-3">
          <div>
            <label className="mb-1 block text-sm font-bold" htmlFor={`edit-tag-${tag.id}`}>Nombre</label>
            <input
              id={`edit-tag-${tag.id}`}
              {...FIELDS.updateTag.name}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-xl px-3 py-2"
              style={inputStyle}
            />
          </div>
          <ColorRow label="Color" value={color} onChange={setColor} colors={BUNDLE_COLORS} />
          <Toggle label="Etiqueta de tarea" checked={tag.isTask} onChange={(v) => onSave({ isTask: v })} />
          <div className="rounded-2xl p-3" style={{ background: "var(--surface-alt)" }}>
            <p className="text-sm font-extrabold">Botones de acción en sus notas</p>
            <Toggle
              label="Botón «Archivar»"
              checked={wantsArchive}
              onChange={(v) => {
                setWantsArchive(v);
                saveActions(v, moveTo, swapTo);
              }}
            />
            <label className="mt-2 block text-sm font-semibold" htmlFor={`move-${tag.id}`}>
              Botón «Mover a…»
            </label>
            <select
              id={`move-${tag.id}`}
              value={moveTo}
              onChange={(e) => {
                const v = e.target.value === "" ? "" : Number(e.target.value);
                setMoveTo(v);
                saveActions(wantsArchive, v, swapTo);
              }}
              className="mt-1 w-full rounded-xl px-3 py-2"
              style={inputStyle}
            >
              <option value="">Sin botón de mover</option>
              {state.bundles
                .filter((b) => !b.archived)
                .map((b) => (
                  <option key={b.id} value={b.id}>
                    Mover a {b.name}
                  </option>
                ))}
            </select>
            <label className="mt-2 block text-sm font-semibold" htmlFor={`swap-${tag.id}`}>
              Botón «Cambiar etiqueta por…»
            </label>
            <select
              id={`swap-${tag.id}`}
              value={swapTo}
              onChange={(e) => {
                const v = e.target.value === "" ? "" : Number(e.target.value);
                setSwapTo(v);
                saveActions(wantsArchive, moveTo, v);
              }}
              className="mt-1 w-full rounded-xl px-3 py-2"
              style={inputStyle}
            >
              <option value="">Sin botón de cambio</option>
              {swapCandidates.map((t) => (
                <option key={t.id} value={t.id}>
                  Cambiar por {t.name}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            onClick={() => onSave({ name: name.trim() || tag.name, color })}
            className="w-full rounded-full px-4 py-2 font-bold text-white"
            style={primaryBtn}
          >
            Guardar nombre y color
          </button>
        </div>
      ) : null}
    </div>
  );
}
