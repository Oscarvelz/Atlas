import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  AlarmClock, Archive, ArchiveRestore, Bell, Bold, BookOpen, Check, ChevronDown, ChevronUp, Code, Copy, Disc3, FolderInput, Heading2,
  ImagePlus, Italic, LayoutTemplate, Link2, List, ListChecks, ListOrdered, MoreVertical, Paperclip, Pencil, Pin, Quote, Redo2,
  Search, Strikethrough, Tag as TagIcon, Trash2, TriangleAlert, Undo2, X,
} from "lucide-react";
import { api, storage } from "./api";
import { noteSource } from "./convert";
import { renderMarkdown } from "./docs";
import { NOTE_COLORS, fold, formatDateTime, isOverdue, plural, reminderLabel, type Bundle, type Note, type State, type Tag } from "./lib";
import { go } from "./nav";
import { BackButton, Field, MenuRow, Sheet, Toggle, tagStyle, useMut, useSay } from "./ui";
import { Wheel } from "./Wheel";

interface Edit { text: string; start: number; end: number }
interface Tool { label: string; icon: ReactNode; apply: (e: Edit) => Edit }

/** Pone la marca alrededor; si ya estaba puesta, la quita. */
function wrap(mark: string, sample: string): Tool["apply"] {
  return ({ text, start, end }) => {
    const n = mark.length;
    const picked = text.slice(start, end);
    const outside = text.slice(start - n, start) === mark && text.slice(end, end + n) === mark;
    // «*» suelto y «**» de negrita no son la misma marca.
    const longer = mark === "*" && (text[start - 2] === "*" || text[end + 1] === "*");
    if (outside && !longer) {
      return { text: text.slice(0, start - n) + picked + text.slice(end + n), start: start - n, end: end - n };
    }
    if (picked.length > 2 * n && picked.startsWith(mark) && picked.endsWith(mark) && !(mark === "*" && picked.startsWith("**"))) {
      const inner = picked.slice(n, -n);
      return { text: text.slice(0, start) + inner + text.slice(end), start, end: start + inner.length };
    }
    const body = picked || sample;
    return { text: text.slice(0, start) + mark + body + mark + text.slice(end), start: start + n, end: start + n + body.length };
  };
}

const ANY_PREFIX = /^(\s*)(?:#{1,6} |> |[-*] \[[ xX]\] |[-*] |\d+[.)] )/;
function prefix(make: (i: number) => string, has: RegExp): Tool["apply"] {
  return ({ text, start, end }) => {
    const from = text.lastIndexOf("\n", start - 1) + 1;
    const stop = text.indexOf("\n", end);
    const to = stop < 0 ? text.length : stop;
    const rows = text.slice(from, to).split("\n");
    const full = rows.filter((r) => r.trim());
    const off = full.length > 0 && full.every((r) => has.test(r));
    let i = 0;
    const next = rows
      .map((r) => {
        if (!r.trim() && rows.length > 1) return r;
        const bare = r.replace(ANY_PREFIX, "$1");
        return off ? bare : bare.replace(/^(\s*)/, `$1${make(++i)}`);
      })
      .join("\n");
    const out = text.slice(0, from) + next + text.slice(to);
    return start === end ? { text: out, start: from + next.length, end: from + next.length } : { text: out, start: from, end: from + next.length };
  };
}

const TOOLS: Tool[] = [
  { label: "Negrita", icon: <Bold size={19} aria-hidden />, apply: wrap("**", "negrita") },
  { label: "Cursiva", icon: <Italic size={19} aria-hidden />, apply: wrap("*", "cursiva") },
  { label: "Tachado", icon: <Strikethrough size={19} aria-hidden />, apply: wrap("~~", "tachado") },
  { label: "Encabezado", icon: <Heading2 size={19} aria-hidden />, apply: prefix(() => "## ", /^\s*#{1,6} /) },
  { label: "Lista con viñetas", icon: <List size={19} aria-hidden />, apply: prefix(() => "- ", /^\s*[-*] (?!\[[ xX]\] )/) },
  { label: "Lista numerada", icon: <ListOrdered size={19} aria-hidden />, apply: prefix((i) => `${i}. `, /^\s*\d+[.)] /) },
  { label: "Casillas de tarea", icon: <ListChecks size={19} aria-hidden />, apply: prefix(() => "- [ ] ", /^\s*[-*] \[[ xX]\] /) },
  { label: "Cita", icon: <Quote size={19} aria-hidden />, apply: prefix(() => "> ", /^\s*> /) },
  { label: "Código", icon: <Code size={19} aria-hidden />, apply: wrap("`", "código") },
  {
    label: "Enlace",
    icon: <Link2 size={19} aria-hidden />,
    apply: ({ text, start, end }) => {
      const picked = text.slice(start, end);
      const isUrl = /^https?:\/\/\S+$/.test(picked);
      const name = isUrl || !picked ? "texto del enlace" : picked;
      const url = isUrl ? picked : "https://";
      const out = `${text.slice(0, start)}[${name}](${url})${text.slice(end)}`;
      const at = isUrl ? start + 1 : start + name.length + 3 + url.length;
      return { text: out, start: at, end: isUrl ? at + name.length : at };
    },
  },
];

/** Altura, dentro del área de escritura, a la que cae una letra. */
function caretTop(ta: HTMLTextAreaElement, pos: number): number {
  const cs = getComputedStyle(ta);
  const div = document.createElement("div");
  for (const k of ["fontFamily", "fontSize", "fontWeight", "lineHeight", "letterSpacing", "paddingLeft", "paddingRight", "paddingTop"] as const) div.style[k] = cs[k];
  Object.assign(div.style, { position: "absolute", visibility: "hidden", whiteSpace: "pre-wrap", overflowWrap: "anywhere", width: `${ta.clientWidth}px`, top: "0", left: "0" });
  div.textContent = ta.value.slice(0, pos);
  const mark = document.createElement("span");
  mark.textContent = "|";
  div.appendChild(mark);
  document.body.appendChild(div);
  const top = mark.offsetTop;
  div.remove();
  return top;
}

export function NoteEditor({ state, note, bundle, onBack }: { state: State; note: Note; bundle: Bundle; onBack: () => void }) {
  const [title, setTitle] = useState(note.title);
  const [body, setBody] = useState(note.body);
  const [reading, setReading] = useState(bundle.openInReading && note.body !== "");
  const [menuOpen, setMenuOpen] = useState(false);
  const [wheelOpen, setWheelOpen] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [templateOpen, setTemplateOpen] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [findText, setFindText] = useState("");
  const [findIndex, setFindIndex] = useState(-1);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const readRef = useRef<HTMLDivElement>(null);
  const saved = useRef({ title: note.title, body: note.body });
  const latest = useRef({ title, body });
  latest.current = { title, body };
  const dirtySince = useRef(0);
  const bornEmpty = useRef(!note.title && !note.body);
  const queryClient = useQueryClient();
  const status = useSyncExternalStore(storage.subscribe, storage.get);
  const say = useSay();

  const saveSetting = useMut(api.saveSetting);
  const updateNote = useMut(api.updateNote);
  const duplicateNote = useMut(api.duplicateNote);
  const setNoteTags = useMut(api.setNoteTags);
  const createTemplateFromNote = useMut(api.createTemplateFromNote);

  // ---------- Guardar ----------
  const flush = () => {
    const now = latest.current;
    if (now.title === saved.current.title && now.body === saved.current.body) return;
    saved.current = now;
    dirtySince.current = 0;
    void api.updateNote({ id: note.id, title: now.title, body: now.body }).then(() => queryClient.invalidateQueries({ queryKey: ["state"] }));
  };
  const flushRef = useRef(flush);
  flushRef.current = flush;
  const dirty = title !== saved.current.title || body !== saved.current.body;

  // Se guarda al hacer una pausa, y como mucho cada 2 segundos si no la hay.
  useEffect(() => {
    if (!dirty) return;
    if (!dirtySince.current) dirtySince.current = Date.now();
    const t = setTimeout(() => flushRef.current(), Math.min(600, Math.max(0, 2000 - (Date.now() - dirtySince.current))));
    return () => clearTimeout(t);
  }, [title, body, dirty]);

  // Al salir de la nota, cambiar de app o cerrarla, nada queda pendiente.
  useEffect(() => {
    const now = () => flushRef.current();
    const hidden = () => {
      if (document.visibilityState === "hidden") now();
    };
    window.addEventListener("pagehide", now);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("pagehide", now);
      document.removeEventListener("visibilitychange", hidden);
      now();
      if (bornEmpty.current && !latest.current.title.trim() && !latest.current.body.trim()) {
        void api.discardEmptyNote({ id: note.id }).then(({ removed }) => {
          if (!removed) return;
          void queryClient.invalidateQueries({ queryKey: ["state"] });
          say("La nota estaba vacía y no se guardó.");
        });
      }
    };
  }, []);

  /** Sale de la nota con todo guardado y después hace el cambio. */
  const leaveThen = (change: () => void) => {
    flush();
    bornEmpty.current = false;
    onBack();
    change();
  };

  // ---------- Deshacer y rehacer ----------
  const history = useRef<{ past: Edit[]; future: Edit[]; at: number }>({ past: [], future: [], at: 0 });
  const [depth, setDepth] = useState({ past: 0, future: 0 });
  const count = () => setDepth({ past: history.current.past.length, future: history.current.future.length });
  /** Lo escrito de corrido es un solo paso: se conserva el texto de su inicio. */
  const remember = (joined: boolean) => {
    const h = history.current;
    const ta = taRef.current;
    const now = Date.now();
    if (!(joined && now - h.at < 800 && h.past.length > 0)) {
      h.past.push({ text: body, start: ta?.selectionStart ?? body.length, end: ta?.selectionEnd ?? body.length });
      if (h.past.length > 200) h.past.shift();
    }
    h.future = [];
    h.at = joined ? now : 0;
    count();
  };
  const show = (e: Edit) => {
    setBody(e.text);
    requestAnimationFrame(() => {
      taRef.current?.focus({ preventScroll: true });
      taRef.current?.setSelectionRange(e.start, e.end);
    });
  };
  const travel = (from: "past" | "future", to: "past" | "future") => {
    const h = history.current;
    const next = h[from].pop();
    if (!next) return;
    const ta = taRef.current;
    h[to].push({ text: body, start: ta?.selectionStart ?? body.length, end: ta?.selectionEnd ?? body.length });
    h.at = 0;
    count();
    show(next);
  };

  // ---------- Área de escritura ----------
  const textSize = Number(state.settings.textSize ?? "16");
  const changeSize = (delta: number) => saveSetting.mutate({ key: "textSize", value: String(Math.min(70, Math.max(13, textSize + delta))) });
  useEffect(() => {
    const ta = taRef.current;
    if (!ta) return;
    const fit = () => {
      const y = window.scrollY;
      ta.style.height = "auto";
      ta.style.height = `${ta.scrollHeight}px`;
      if (window.scrollY !== y) window.scrollTo(0, y);
    };
    fit();
    void document.fonts?.ready.then(fit);
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [body, reading, textSize, state.settings.lineHeight, state.settings.font]);

  const applyTool = (tool: Tool) => {
    const ta = taRef.current;
    if (!ta) return;
    remember(false);
    show(tool.apply({ text: body, start: ta.selectionStart, end: ta.selectionEnd }));
  };

  // ---------- Buscar ----------
  const needle = fold(findText);
  const matches = useMemo(() => {
    if (!needle || reading) return [];
    const hay = fold(body);
    const out: number[] = [];
    for (let i = hay.indexOf(needle); i !== -1; i = hay.indexOf(needle, i + needle.length)) out.push(i);
    return out;
  }, [body, needle, reading]);
  const [readMatches, setReadMatches] = useState(0);
  const total = reading ? readMatches : matches.length;

  const html = useMemo(() => (reading ? renderMarkdown(body, true) : ""), [reading, body]);
  useEffect(() => {
    const el = readRef.current;
    if (!el) return;
    el.innerHTML = html;
    if (!needle || !findOpen) return setReadMatches(0);
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const texts: Text[] = [];
    while (walker.nextNode()) texts.push(walker.currentNode as Text);
    let n = 0;
    for (const start of texts) {
      let node = start;
      for (let i = fold(node.data).indexOf(needle); i !== -1; i = fold(node.data).indexOf(needle)) {
        const hit = node.splitText(i);
        node = hit.splitText(needle.length);
        const mark = document.createElement("mark");
        hit.replaceWith(mark);
        mark.appendChild(hit);
        n++;
      }
    }
    setReadMatches(n);
  }, [html, needle, findOpen]);

  const jump = (dir: 1 | -1) => {
    if (total === 0) return;
    const i = findIndex < 0 ? (dir === 1 ? 0 : total - 1) : (findIndex + dir + total) % total;
    setFindIndex(i);
    if (reading) {
      const marks = readRef.current?.querySelectorAll<HTMLElement>("mark") ?? [];
      marks.forEach((m, k) => (k === i ? m.setAttribute("data-now", "") : m.removeAttribute("data-now")));
      marks[i]?.scrollIntoView({ block: "center" });
      return;
    }
    const ta = taRef.current;
    const pos = matches[i];
    if (!ta || pos == null) return;
    ta.focus({ preventScroll: true });
    ta.setSelectionRange(pos, pos + needle.length);
    window.scrollTo({ top: ta.getBoundingClientRect().top + window.scrollY + caretTop(ta, pos) - window.innerHeight / 3 });
  };

  const tickBox = (line: number, done: boolean) => {
    const rows = body.split("\n");
    rows[line] = (rows[line] ?? "").replace(/^(\s*[-*]\s+\[)[ xX](\])/, `$1${done ? "x" : " "}$2`);
    remember(false);
    setBody(rows.join("\n"));
  };
  const tickRef = useRef(tickBox);
  tickRef.current = tickBox;
  // El texto leído no lo pinta React, así que su cambio se oye directo.
  useEffect(() => {
    const el = readRef.current;
    if (!el) return;
    const onChange = (e: Event) => {
      const box = e.target as HTMLInputElement;
      if (box.dataset.line != null) tickRef.current(Number(box.dataset.line), box.checked);
    };
    el.addEventListener("change", onChange);
    return () => el.removeEventListener("change", onChange);
  }, [reading]);

  // ---------- Etiquetas y acciones ----------
  const tags = useMemo(() => state.tags.filter((t) => t.bundleId === bundle.id || t.bundleId === null), [state.tags, bundle.id]);
  const noteTags = tags.filter((t) => note.tagIds.includes(t.id));
  const setCompleted = (completed: boolean) =>
    updateNote.mutate({ id: note.id, completed }, { onSuccess: (r) => { if (r.next) say(`Hecha. Vuelve el ${formatDateTime(new Date(r.next).toISOString())}.`); } });

  const actionButtons = noteTags.flatMap((tag) =>
    tag.actions.flatMap((a) => {
      if (a.type === "archivar") {
        if (note.archived) return [];
        return [{ tag, label: "Archivar", run: () => leaveThen(() => updateNote.mutate({ id: note.id, archived: true }, { onSuccess: () => say("Nota archivada.", { undo: true }) })) }];
      }
      if (a.type === "mover") {
        const target = state.bundles.find((b) => b.id === a.bundleId && b.id !== bundle.id);
        if (!target) return [];
        return [{ tag, label: `Mover a ${target.name}`, run: () => leaveThen(() => updateNote.mutate({ id: note.id, bundleId: target.id }, { onSuccess: () => say(`Nota movida a «${target.name}».`, { undo: true }) })) }];
      }
      const other = tags.find((t) => t.id === a.tagId);
      if (!other) return [];
      return [{ tag, label: `Cambiar a ${other.name}`, run: () => setNoteTags.mutate({ noteId: note.id, tagIds: [...note.tagIds.filter((id) => id !== tag.id), other.id] }, { onSuccess: () => say(`Ahora es «${other.name}».`, { undo: true }) }) }];
    }),
  );
  const tint = bundle.coloredNotes && note.color ? ({ "--tint": note.color } as CSSProperties) : undefined;

  return (
    <main className="min-h-11 page">
      <div className="min-h-11 sticky top-0 z-20 -mx-4 px-4 pb-1 pt-1.5" style={{ background: "var(--bg)" }}>
        <div className="min-h-11 flex items-center">
          <BackButton label="Volver al bundle" onClick={onBack} />
          <span className="min-h-11 tiny flex min-w-0 flex-1 items-center gap-1 font-bold" aria-live="polite" style={{ color: status.saved ? "var(--sage)" : "var(--danger)" }}>
            {!status.saved ? <><TriangleAlert size={15} aria-hidden /> Sin guardar</> : dirty ? <span className="min-h-11 dim">Escribiendo</span> : <><Check size={15} aria-hidden /> Guardada</>}
          </span>
          <button type="button" aria-label={note.pinned ? "Desfijar nota" : "Fijar nota arriba"} aria-pressed={note.pinned} title={note.pinned ? "Desfijar" : "Fijar arriba"} onClick={() => updateNote.mutate({ id: note.id, pinned: !note.pinned })} className="min-h-11 icon-btn"><Pin size={20} aria-hidden /></button>
          <button type="button" aria-label="Buscar en el texto" aria-pressed={findOpen} title="Buscar en el texto" onClick={() => { setFindOpen(!findOpen); setFindIndex(-1); }} className="min-h-11 icon-btn"><Search size={20} aria-hidden /></button>
          <button type="button" aria-label="Abrir la rueda de formatos" title="Convertir a otro formato" onClick={() => setWheelOpen(true)} className="min-h-11 icon-btn"><Disc3 size={20} aria-hidden /></button>
          <button type="button" aria-label="Más acciones de la nota" title="Más acciones" onClick={() => setMenuOpen(true)} className="min-h-11 icon-btn -mr-2.5"><MoreVertical size={20} aria-hidden /></button>
        </div>
        <div className="min-h-11 flex items-center gap-0.5">
          {reading ? null : (
            <>
              <button type="button" aria-label="Deshacer" title="Deshacer (Ctrl+Z)" disabled={depth.past === 0} onClick={() => travel("past", "future")} className="min-h-11 icon-btn -ml-2.5"><Undo2 size={19} aria-hidden /></button>
              <button type="button" aria-label="Rehacer" title="Rehacer (Ctrl+Mayús+Z)" disabled={depth.future === 0} onClick={() => travel("future", "past")} className="min-h-11 icon-btn"><Redo2 size={19} aria-hidden /></button>
            </>
          )}
          <button type="button" aria-label={`Reducir el texto, ahora ${textSize} píxeles`} disabled={textSize <= 13} onClick={() => changeSize(-1)} className={`icon-btn text-sm font-extrabold ${reading ? "-ml-2.5" : ""}`}>A−</button>
          <span className="min-h-11 tiny dim w-6 text-center font-bold tabular-nums" aria-hidden>{textSize}</span>
          <button type="button" aria-label={`Ampliar el texto, ahora ${textSize} píxeles`} disabled={textSize >= 70} onClick={() => changeSize(1)} className="min-h-11 icon-btn text-lg font-extrabold">A+</button>
          <span className="min-h-11 flex-1" />
          <button type="button" aria-label={reading ? "Pasar a editar" : "Modo lectura"} onClick={() => { if (!reading) flush(); setReading(!reading); setFindIndex(-1); }} className="min-h-11 btn btn-sm">
            {reading ? <Pencil size={16} aria-hidden /> : <BookOpen size={16} aria-hidden />} {reading ? "Editar" : "Leer"}
          </button>
        </div>
        {findOpen ? (
          <form className="min-h-11 flex items-center gap-1 pb-1 pt-1" onSubmit={(e) => { e.preventDefault(); jump(1); }}>
            <input autoFocus aria-label="Texto a buscar en la nota" type="search" enterKeyHint="search" value={findText} onChange={(e) => { setFindText(e.target.value); setFindIndex(-1); }} placeholder="Buscar en esta nota" className="min-h-11 field min-w-0 flex-1" />
            <span className="min-h-11 tiny dim min-w-14 px-1 text-center font-bold" aria-live="polite">{needle ? (total ? `${findIndex < 0 ? "" : `${findIndex + 1} de `}${total}` : "Nada") : ""}</span>
            <button type="button" aria-label="Resultado anterior" disabled={total === 0} onClick={() => jump(-1)} className="min-h-11 icon-btn"><ChevronUp size={20} aria-hidden /></button>
            <button type="submit" aria-label="Resultado siguiente" disabled={total === 0} className="min-h-11 icon-btn"><ChevronDown size={20} aria-hidden /></button>
          </form>
        ) : null}
      </div>

      <p className="min-h-11 tiny mt-1.5 flex items-center gap-1.5 font-bold" style={tagStyle(bundle.color)}>
        <span className="min-h-11 dot" aria-hidden /> <span style={{ color: "var(--t-soft)", overflowWrap: "anywhere" }}>{bundle.name}</span>
      </p>
      {reading ? (
        <article className={`card mt-2 p-4 ${tint ? "tinted" : ""}`} style={tint}>
          <h1 className="min-h-11 title">{title || "Sin título"}</h1>
<div ref={readRef} className="min-h-11 md-body mt-3" />
          {body.trim() ? null : <p className="min-h-11 dim">Esta nota no tiene texto.</p>}
        </article>
      ) : (
        <div className={tint ? "tinted mt-2 rounded-2xl px-3 py-2.5" : "mt-2"} style={tint}>
          <label className="min-h-11 sr-only" htmlFor="note-title">Título de la nota</label>
          <input
            id="note-title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                taRef.current?.focus();
              }
            }}
            enterKeyHint="next"
            placeholder="Título"
            autoFocus={bornEmpty.current && !note.title}
            className="min-h-11 bare title"
          />
          <div className="min-h-11 scroll-x -mx-4 mt-1.5 flex gap-1 px-4" role="toolbar" aria-label="Barra de formato">
            {TOOLS.map((t) => (
              // Sin quitarle el foco al texto: el teclado del teléfono no se cierra.
              <button key={t.label} type="button" aria-label={t.label} title={t.label} onPointerDown={(e) => e.preventDefault()} onClick={() => applyTool(t)} className="min-h-11 icon-btn" style={{ background: tint ? "transparent" : "var(--surface-alt)", color: "var(--text)" }}>{t.icon}</button>
            ))}
          </div>
          <label className="min-h-11 sr-only" htmlFor="note-body">Cuerpo de la nota</label>
          <textarea
            id="note-body"
            ref={taRef}
            value={body}
            onChange={(e) => {
              remember(true);
              setBody(e.target.value);
            }}
            onKeyDown={(e) => {
              if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
              const k = e.key.toLowerCase();
              if (k === "z" || k === "y") {
                e.preventDefault();
                if (k === "y" || e.shiftKey) travel("future", "past");
                else travel("past", "future");
              }
            }}
            placeholder="Escribe aquí"
            className="min-h-11 bare md-body mt-2.5 block min-h-[34vh] resize-none overflow-hidden"
          />
        </div>
      )}

      {actionButtons.length > 0 ? (
        <div className="min-h-11 mt-4 flex flex-wrap gap-2" role="group" aria-label="Acciones de sus etiquetas">
          {actionButtons.map((b) => (
            <button key={`${b.tag.id}-${b.label}`} type="button" onClick={b.run} className="min-h-11 btn btn-sm" style={tagStyle(b.tag.color)}><span className="dot" aria-hidden /> {b.label}</button>
          ))}
        </div>
      ) : null}

      <TagSection bundle={bundle} tags={tags} note={note} onCompleted={setCompleted} task={noteTags.some((t) => t.isTask) || note.completed} />
      <ReminderSection note={note} />
      <AttachmentSection note={note} />
      <p className="min-h-11 tiny dim mt-4 text-center">Creada el {formatDateTime(note.createdAt)} · Editada el {formatDateTime(note.updatedAt)}</p>

      {menuOpen ? (
        <Sheet title={title || "Sin título"} onClose={() => setMenuOpen(false)}>
          <MenuRow icon={<Copy size={19} aria-hidden />} label="Duplicar nota" onClick={() => { flush(); duplicateNote.mutate({ id: note.id }, { onSuccess: (r) => say("Nota duplicada.", { action: { label: "Ver copia", run: () => go({ name: "note", bundleId: bundle.id, noteId: r.id }) } }) }); setMenuOpen(false); }} />
          <MenuRow icon={<FolderInput size={19} aria-hidden />} label="Mover o copiar a otro bundle" onClick={() => { setMenuOpen(false); setMoveOpen(true); }} />
          <MenuRow icon={<LayoutTemplate size={19} aria-hidden />} label="Guardar como plantilla" onClick={() => { setMenuOpen(false); setTemplateOpen(true); }} />
          <MenuRow icon={note.archived ? <ArchiveRestore size={19} aria-hidden /> : <Archive size={19} aria-hidden />} label={note.archived ? "Desarchivar" : "Archivar"} onClick={() => { const was = note.archived; leaveThen(() => updateNote.mutate({ id: note.id, archived: !was }, { onSuccess: () => say(was ? "Nota de vuelta en el bundle." : "Nota archivada.", { undo: true }) })); }} />
          <MenuRow icon={<Trash2 size={19} aria-hidden />} label="A la papelera" danger onClick={() => leaveThen(() => updateNote.mutate({ id: note.id, trashed: true }, { onSuccess: () => say("Nota en la papelera.", { undo: true }) }))} />
          {bundle.coloredNotes ? (
            <div className="min-h-11 mt-3">
              <span className="min-h-11 label">Color de la nota</span>
              <div className="min-h-11 grid grid-cols-8 gap-1" role="radiogroup" aria-label="Color de la nota">
                <button type="button" role="radio" aria-checked={!note.color} aria-label="Sin color" onClick={() => updateNote.mutate({ id: note.id, color: null })} className="min-h-11 flex h-10 items-center justify-center rounded-xl border" style={{ borderColor: note.color ? "var(--border)" : "var(--text)" }}><X size={17} aria-hidden /></button>
                {NOTE_COLORS.map((c, i) => (
                  <button key={c} type="button" role="radio" aria-checked={note.color === c} aria-label={`Color ${["miel", "durazno", "pasto", "menta", "cielo", "lila", "rosa"][i] ?? c}`} onClick={() => updateNote.mutate({ id: note.id, color: c })} className="min-h-11 h-10 rounded-xl border-2" style={{ background: c, borderColor: note.color === c ? "var(--text)" : "transparent" }} />
                ))}
              </div>
            </div>
          ) : null}
        </Sheet>
      ) : null}

      {moveOpen ? (
        <Sheet title="Mover o copiar a otro bundle" icon={<FolderInput size={21} aria-hidden />} onClose={() => setMoveOpen(false)}>
          <p className="min-h-11 small dim mb-3">Al cambiar de bundle solo viajan las etiquetas globales.</p>
          <div className="min-h-11 card list">
            {state.bundles.filter((b) => !b.archived && b.id !== bundle.id).map((b) => (
              <div key={b.id} className="min-h-11 flex items-center gap-2 py-1.5 pl-3 pr-1.5" style={tagStyle(b.color)}>
                <span className="min-h-11 dot" aria-hidden />
                <span className="min-h-11 min-w-0 flex-1 font-bold" style={{ overflowWrap: "anywhere" }}>{b.name}</span>
                <button type="button" aria-label={`Mover a ${b.name}`} onClick={() => leaveThen(() => updateNote.mutate({ id: note.id, bundleId: b.id }, { onSuccess: () => say(`Nota movida a «${b.name}».`, { undo: true }) }))} className="min-h-11 btn btn-sm">Mover</button>
                <button type="button" aria-label={`Copiar a ${b.name}`} onClick={() => { flush(); duplicateNote.mutate({ id: note.id, targetBundleId: b.id }, { onSuccess: () => say(`Copia guardada en «${b.name}».`, { undo: true }) }); setMoveOpen(false); }} className="min-h-11 btn btn-sm">Copiar</button>
              </div>
            ))}
            {state.bundles.filter((b) => !b.archived && b.id !== bundle.id).length === 0 ? <p className="min-h-11 small dim p-3.5">No hay otro bundle. Crea uno en la portada.</p> : null}
          </div>
        </Sheet>
      ) : null}

      {templateOpen ? (
        <TemplateSheet
          initial={title || "Plantilla"}
          onClose={() => setTemplateOpen(false)}
          onSave={(name) => {
            flush();
            createTemplateFromNote.mutate({ noteId: note.id, name }, { onSuccess: () => { setTemplateOpen(false); say("Plantilla guardada. Está en Ajustes."); } });
          }}
        />
      ) : null}
      {wheelOpen ? <Wheel title={title || "Sin título"} source={() => noteSource({ ...note, title, body })} onClose={() => setWheelOpen(false)} /> : null}
    </main>
  );
}

function TemplateSheet({ initial, onClose, onSave }: { initial: string; onClose: () => void; onSave: (name: string) => void }) {
  const [name, setName] = useState(initial);
  return (
    <Sheet title="Guardar como plantilla" icon={<LayoutTemplate size={21} aria-hidden />} onClose={onClose}>
      <p className="min-h-11 small dim mb-4">Con ella creas, desde Ajustes, un bundle nuevo que ya trae esta nota.</p>
      <Field label="Nombre de la plantilla">{(id) => <input id={id} value={name} onChange={(e) => setName(e.target.value)} className="min-h-11 field" />}</Field>
      <button type="button" disabled={!name.trim()} onClick={() => onSave(name.trim())} className="min-h-11 btn btn-main mt-4 w-full">Guardar plantilla</button>
    </Sheet>
  );
}

function TagSection({ bundle, tags, note, task, onCompleted }: { bundle: Bundle; tags: Tag[]; note: Note; task: boolean; onCompleted: (v: boolean) => void }) {
  const setNoteTags = useMut(api.setNoteTags);
  const createTag = useMut(api.createTag);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  return (
    <section className="min-h-11 card mt-4 p-3.5">
      <h2 className="min-h-11 section flex items-center gap-2"><TagIcon size={18} aria-hidden className="dim" /> Etiquetas</h2>
      {tags.length > 0 ? (
        <div className="min-h-11 mt-2.5 flex flex-wrap gap-2">
          {tags.map((t) => {
            const on = note.tagIds.includes(t.id);
            return (
              <button key={t.id} type="button" aria-pressed={on} onClick={() => setNoteTags.mutate({ noteId: note.id, tagIds: on ? note.tagIds.filter((id) => id !== t.id) : [...note.tagIds, t.id] })} className="min-h-11 chip" style={tagStyle(t.color)}>
                {on ? <Check size={15} aria-hidden /> : <span className="min-h-11 dot" aria-hidden />}{t.name}
              </button>
            );
          })}
        </div>
      ) : null}
      {task ? <Toggle label="Nota completa" checked={note.completed} onChange={onCompleted} /> : null}
      <form
        className="min-h-11 mt-2.5 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const n = name.trim();
          if (!n) return setError("Escribe un nombre para la etiqueta.");
          const same = tags.find((t) => t.name.toLowerCase() === n.toLowerCase());
          const put = (id: number) => { setName(""); setNoteTags.mutate({ noteId: note.id, tagIds: [...note.tagIds, id] }); };
          setError("");
          if (same) put(same.id);
          else createTag.mutate({ bundleId: bundle.id, name: n, color: "#5f7a5a", isTask: false }, { onSuccess: (r) => put(r.id) });
        }}
      >
        <input aria-label="Nombre de la etiqueta nueva" value={name} onChange={(e) => { setName(e.target.value); setError(""); }} placeholder="Etiqueta nueva" className="min-h-11 field min-w-0 flex-1" />
        <button type="submit" className="min-h-11 btn">Poner</button>
      </form>
      {error ? <p className="min-h-11 error" role="alert">{error}</p> : null}
    </section>
  );
}

function ReminderSection({ note }: { note: Note }) {
  const updateNote = useMut(api.updateNote);
  const set = (reminderAt: number | null) => updateNote.mutate({ id: note.id, reminderAt });
  const at = (days: number, hour?: number) => {
    const d = new Date();
    d.setDate(d.getDate() + days);
    if (hour != null) d.setHours(hour, 0, 0, 0);
    else d.setSeconds(0, 0);
    set(d.getTime());
  };
  const local = note.reminderAt ? new Date(note.reminderAt - new Date(note.reminderAt).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "";
  const late = isOverdue(note);
  return (
    <section className="min-h-11 card mt-3 p-3.5">
      <h2 className="min-h-11 section flex items-center gap-2"><Bell size={18} aria-hidden className="dim" /> Recordatorio</h2>
      {note.reminderAt != null ? (
        <p className="min-h-11 mt-2 flex items-center gap-2 font-bold" style={{ color: late ? "var(--danger)" : undefined }}>
          <AlarmClock size={18} aria-hidden /> {reminderLabel(note)}{late ? " · vencido" : note.completed ? " · hecho" : ""}
        </p>
      ) : null}
      <div className="min-h-11 mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-3">
        <button type="button" onClick={() => at(1, 9)} className="min-h-11 btn btn-sm">Mañana, 9:00</button>
        <button type="button" onClick={() => at(1)} className="min-h-11 btn btn-sm">Mañana a esta hora</button>
        <button type="button" onClick={() => at(7)} className="min-h-11 btn btn-sm col-span-2 sm:col-span-1">En una semana</button>
      </div>
      <div className="min-h-11 mt-3 grid gap-3 sm:grid-cols-2">
        <Field label="Fecha y hora">
          {(id) => <input id={id} type="datetime-local" value={local} onChange={(e) => set(e.target.value ? new Date(e.target.value).getTime() : null)} className="min-h-11 field" />}
        </Field>
        <Field label="Repetir">
          {(id) => (
            <select id={id} value={note.reminderRepeat} disabled={note.reminderAt == null} onChange={(e) => updateNote.mutate({ id: note.id, reminderRepeat: e.target.value })} className="min-h-11 field">
              <option value="ninguna">No se repite</option>
              <option value="diaria">Cada día</option>
              <option value="semanal">Cada semana</option>
              <option value="mensual">Cada mes</option>
              <option value="anual">Cada año</option>
            </select>
          )}
        </Field>
      </div>
      <div className="min-h-11 mt-1.5">
        <Toggle label="Permanente" hint="Se queda arriba en Avisos, con fecha o sin ella, hasta que la marques hecha." checked={note.reminderPersistent} onChange={(v) => updateNote.mutate({ id: note.id, reminderPersistent: v, ...(v ? { completed: false } : {}) })} />
      </div>
      {note.reminderAt != null ? <button type="button" onClick={() => updateNote.mutate({ id: note.id, reminderAt: null, reminderRepeat: "ninguna" })} className="min-h-11 btn btn-sm btn-danger mt-1">Quitar recordatorio</button> : null}
    </section>
  );
}

function AttachmentSection({ note }: { note: Note }) {
  const addAttachment = useMut(api.addAttachment);
  const deleteAttachment = useMut(api.deleteAttachment);
  const say = useSay();
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const [broken, setBroken] = useState<number[]>([]);

  // Sube una imagen del dispositivo: se reduce a un máximo de 1280 px y se
  // guarda como datos dentro de la nota (esta edición vive en el dispositivo).
  const attach = async (file: File) => {
    setError("");
    try {
      const bitmap = await createImageBitmap(file);
      const scale = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("no-canvas");
      // El JPEG no guarda transparencia: sin este fondo, un logo sale en negro.
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      let data = "";
      for (const q of [0.8, 0.66, 0.5, 0.36]) {
        data = canvas.toDataURL("image/jpeg", q);
        if (data.length <= 700_000) break;
      }
      const { used, limit } = storage.usage();
      if (used + data.length > limit) {
        return setError(`No cabe: la imagen ocupa ${Math.ceil(data.length / 10_000) / 100} MB y quedan ${Math.max(0, Math.floor((limit - used) / 10_000) / 100)} MB en Atlas.`);
      }
      addAttachment.mutate({ noteId: note.id, url: data, kind: "imagen" }, { onSuccess: () => say("Imagen guardada en la nota.") });
    } catch {
      setError("No se pudo leer esa imagen.");
    }
  };
  const remove = (id: number) => deleteAttachment.mutate({ id }, { onSuccess: () => say("Adjunto quitado.", { undo: true }) });

  return (
    <section className="min-h-11 card mt-3 p-3.5">
      <h2 className="min-h-11 section flex items-center gap-2"><Paperclip size={18} aria-hidden className="dim" /> Adjuntos{note.attachments.length > 0 ? <span className="tiny dim font-bold">{plural(note.attachments.length, "archivo")}</span> : null}</h2>
      {note.attachments.length > 0 ? (
        <div className="min-h-11 mt-2.5 space-y-2.5">
          {note.attachments.map((a) => {
            const web = /^https?:\/\//i.test(a.url);
            const image = a.kind === "imagen" && !broken.includes(a.id) && (web || /^data:image\//.test(a.url));
            return (
              <div key={a.id} className="min-h-11 overflow-hidden rounded-xl border" style={{ borderColor: "var(--border)" }}>
                {image ? <img src={a.url} alt="Imagen adjunta" className="min-h-11 max-h-96 w-full object-contain" loading="lazy" onError={() => setBroken((b) => [...b, a.id])} style={{ background: "var(--surface-alt)" }} /> : null}
                <div className="min-h-11 flex items-center gap-2 pl-3 pr-0.5">
                  {web ? (
                    <a href={a.url} target="_blank" rel="noreferrer" className="min-h-11 small min-w-0 flex-1 break-all py-2.5 font-semibold underline" style={{ color: "var(--accent-text)" }}>{a.url}</a>
                  ) : (
                    <span className="min-h-11 small dim flex-1 py-2.5">{image ? "Guardada en la nota" : "Este adjunto no se puede abrir"}</span>
                  )}
                  <button type="button" aria-label="Quitar adjunto" onClick={() => remove(a.id)} className="min-h-11 icon-btn"><Trash2 size={18} aria-hidden /></button>
                </div>
              </div>
            );
          })}
        </div>
      ) : null}
      <label htmlFor="attach-file" className="min-h-11 btn mt-2.5 w-full"><ImagePlus size={18} aria-hidden /> Añadir una imagen</label>
      <input id="attach-file" type="file" accept="image/*" className="min-h-11 hidden" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void attach(file); }} />
      <form
        className="min-h-11 mt-2 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const raw = url.trim();
          if (!raw) return setError("Pega primero la dirección.");
          const full = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`;
          let ok = false;
          try {
            ok = /^https?:$/.test(new URL(full).protocol) && /\./.test(new URL(full).hostname);
          } catch {
            ok = false;
          }
          if (!ok) return setError("Eso no es una dirección web. Debe parecerse a https://sitio.com");
          setError("");
          const kind = /\.(png|jpe?g|gif|webp|avif|svg)(\?|#|$)/i.test(full) ? "imagen" : "enlace";
          addAttachment.mutate({ noteId: note.id, url: full, kind }, { onSuccess: () => setUrl("") });
        }}
      >
        <input aria-label="Dirección de un enlace o imagen" inputMode="url" value={url} onChange={(e) => { setUrl(e.target.value); setError(""); }} placeholder="O pega un enlace" className="min-h-11 field min-w-0 flex-1" />
        <button type="submit" className="min-h-11 btn">Añadir</button>
      </form>
      {error ? <p className="min-h-11 error" role="alert">{error}</p> : null}
    </section>
  );
}
