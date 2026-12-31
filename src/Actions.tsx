import { useState, type ReactNode } from "react";
import { FolderInput, Tags as TagsIcon } from "lucide-react";
import { api } from "./api";
import { TagPick } from "./Attach";
import { formatDateTime, noteName, plural, tagsFor, type Bundle, type Note, type State, type Tag } from "./lib";
import { Segmented, Sheet, tagStyle, useMut, useSay } from "./ui";

/** Mover o copiar notas a otro bundle, con las etiquetas que tendrán allí. */
export function SendSheet({ state, notes, from, to, onClose, onSent, before }: {
  state: State; notes: Note[]; from: Bundle; to?: number; onClose: () => void; onSent?: () => void; before?: (change: () => void) => void;
}) {
  const send = useMut(api.sendNotes);
  const say = useSay();
  const [copy, setCopy] = useState<"mover" | "copiar">("mover");
  const [target, setTarget] = useState<number | null>(to ?? null);
  const [tagIds, setTagIds] = useState<number[]>([]);
  const options = state.bundles.filter((b) => !b.archived && (b.id !== from.id || copy === "copiar"));
  const picked = options.find((b) => b.id === target);
  const run = () => {
    if (!picked) return;
    const change = () => send.mutate({ ids: notes.map((n) => n.id), bundleId: picked.id, tagIds, copy: copy === "copiar" }, {
      onSuccess: (r) => {
        say(copy === "copiar" ? `${plural(r.sent, "copia guardada", "copias guardadas")} en «${picked.name}».` : `${plural(r.sent, "nota movida", "notas movidas")} a «${picked.name}».`, { undo: true });
        onSent?.();
      },
    });
    onClose();
    if (before && copy === "mover") before(change);
    else change();
  };
  return (
    <Sheet title={notes.length === 1 ? `Mover o copiar «${noteName(notes[0]!)}»` : `Mover o copiar ${notes.length} notas`} icon={<FolderInput size={21} aria-hidden />} onClose={onClose}>
      <div className="space-y-4">
        <Segmented label="Qué hacer" value={copy} onChange={setCopy} options={[{ value: "mover", label: "Mover" }, { value: "copiar", label: "Copiar" }]} />
        {options.length === 0 ? <p className="small dim">No hay otro bundle. Crea uno en la portada.</p> : (
          <div className="card list" role="radiogroup" aria-label="Bundle de destino">
            {options.map((b) => (
              <button key={b.id} type="button" role="radio" aria-checked={target === b.id} onClick={() => { setTarget(b.id); setTagIds([]); }} className="row" style={{ ...tagStyle(b.color), background: target === b.id ? "var(--accent-soft)" : undefined }}>
                <span className="dot" aria-hidden />
                <span className="min-w-0 flex-1 font-bold" style={{ overflowWrap: "anywhere" }}>{b.name}</span>
              </button>
            ))}
          </div>
        )}
        {picked ? (
          <div>
            <TagPick label={`Etiquetas que tendrá${notes.length === 1 ? "" : "n"} allí`} tags={tagsFor(state, picked)} value={tagIds} onChange={setTagIds} />
            <p className="tiny dim mt-2">Las etiquetas globales que ya lleva se conservan.</p>
          </div>
        ) : null}
        <button type="button" disabled={!picked} onClick={run} className="btn btn-main w-full">{picked ? `${copy === "mover" ? "Mover" : "Copiar"} a ${picked.name}` : "Elige un bundle"}</button>
      </div>
    </Sheet>
  );
}

/** Poner y quitar etiquetas a varias notas. */
export function TagSheet({ state, bundle, notes, onClose }: { state: State; bundle: Bundle; notes: Note[]; onClose: () => void }) {
  const tags = tagsFor(state, bundle);
  const updateNotes = useMut(api.updateNotes);
  const say = useSay();
  const was = (id: number) => { const n = notes.filter((x) => x.tagIds.includes(id)).length; return n === 0 ? "no" : n === notes.length ? "si" : "algunas"; };
  const [want, setWant] = useState<Record<number, boolean>>({});
  const save = () => {
    const add = tags.filter((t) => want[t.id] === true && was(t.id) !== "si").map((t) => t.id);
    const remove = tags.filter((t) => want[t.id] === false && was(t.id) !== "no").map((t) => t.id);
    onClose();
    if (add.length + remove.length > 0) updateNotes.mutate({ ids: notes.map((n) => n.id), patch: {}, addTags: add, removeTags: remove }, { onSuccess: () => say(`Etiquetas cambiadas en ${plural(notes.length, "nota")}.`, { undo: true }) });
  };
  return (
    <Sheet title={notes.length === 1 ? `Etiquetas de ${noteName(notes[0]!)}` : `Etiquetas de ${notes.length} notas`} icon={<TagsIcon size={20} aria-hidden />} onClose={onClose}>
      {tags.length === 0 ? <p className="small dim">Este bundle no tiene etiquetas. Créalas en sus ajustes.</p> : (
        <>
          <div className="flex flex-wrap gap-2">
            {tags.map((t) => {
              const now = want[t.id] ?? (was(t.id) === "si");
              const some = want[t.id] == null && was(t.id) === "algunas";
              return <button key={t.id} type="button" aria-pressed={some ? "mixed" : now} onClick={() => setWant({ ...want, [t.id]: !now })} className="chip" style={tagStyle(t.color)}>{now ? null : <span className="dot" aria-hidden />}{t.name}{some ? " (algunas)" : ""}</button>;
            })}
          </div>
          <button type="button" onClick={save} className="btn btn-main mt-5 w-full">Guardar etiquetas</button>
        </>
      )}
    </Sheet>
  );
}

export interface TagButton { key: string; tag: Tag; label: string; run: () => void }

/**
 * Los botones que las etiquetas ponen en sus notas: los mismos en el editor,
 * en la tarjeta y en el tablero. «leave» deja que el editor salga antes.
 */
export function useTagButtons(state: State, bundle: Bundle, leave?: (change: () => void) => void): { of: (n: Note) => TagButton[]; sheet: ReactNode } {
  const updateNote = useMut(api.updateNote);
  const updateNotes = useMut(api.updateNotes);
  const sendNotes = useMut(api.sendNotes);
  const say = useSay();
  const [asking, setAsking] = useState<{ note: Note; to: number } | null>(null);
  const out = leave ?? ((f: () => void) => f());
  const of = (note: Note): TagButton[] =>
    state.tags.filter((t) => note.tagIds.includes(t.id)).flatMap((tag) => tag.actions.flatMap((a, i): TagButton[] => {
      const base = { key: `${tag.id}-${i}`, tag };
      if (a.type === "completar") {
        if (note.completed) return [];
        return [{ ...base, label: "Marcar hecha", run: () => updateNote.mutate({ id: note.id, completed: true }, { onSuccess: (r) => say(r.next ? `Hecha. Vuelve el ${formatDateTime(new Date(r.next).toISOString())}.` : "Nota hecha.", { undo: true }) }) }];
      }
      if (a.type === "archivar") {
        if (note.archived) return [];
        return [{ ...base, label: "Archivar", run: () => out(() => updateNote.mutate({ id: note.id, archived: true }, { onSuccess: () => say("Nota archivada.", { undo: true }) })) }];
      }
      if (a.type === "mover") {
        const target = state.bundles.find((b) => b.id === a.bundleId && b.id !== bundle.id);
        if (!target) return [];
        return [{
          ...base, label: `Mover a ${target.name}`,
          run: () => (a.tags === "elegir" ? setAsking({ note, to: target.id }) : out(() => sendNotes.mutate({ ids: [note.id], bundleId: target.id, tagIds: a.tags === "fijas" ? a.tagIds ?? [] : [], copy: false }, { onSuccess: () => say(`Nota movida a «${target.name}».`, { undo: true }) }))),
        }];
      }
      const other = state.tags.find((t) => t.id === a.tagId);
      if (!other) return [];
      const swap = () => updateNotes.mutate({ ids: [note.id], patch: a.archive ? { archived: true } : {}, removeTags: [tag.id], addTags: [other.id] }, { onSuccess: () => say(a.archive ? `Ahora es «${other.name}» y está archivada.` : `Ahora es «${other.name}».`, { undo: true }) });
      return [{ ...base, label: a.archive ? `Cambiar a ${other.name} y archivar` : `Cambiar a ${other.name}`, run: () => (a.archive ? out(swap) : swap()) }];
    }));
  return { of, sheet: asking ? <SendSheet state={state} notes={[asking.note]} from={bundle} to={asking.to} onClose={() => setAsking(null)} before={leave} /> : null };
}

export function TagButtons({ buttons, small }: { buttons: TagButton[]; small?: boolean }) {
  if (buttons.length === 0) return null;
  return (
    <div className={`flex flex-wrap gap-1.5 ${small ? "" : "mt-4"}`} role="group" aria-label="Acciones de sus etiquetas">
      {buttons.map((b) => <button key={b.key} type="button" onClick={b.run} className="btn btn-sm" style={tagStyle(b.tag.color)}><span className="dot" aria-hidden /> {b.label}</button>)}
    </div>
  );
}
