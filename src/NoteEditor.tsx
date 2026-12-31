import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Archive, ArchiveRestore, Bold, BookOpen, Check, ChevronDown, ChevronUp, Code, Copy, Disc3, FolderInput, Heading2,
  Italic, LayoutTemplate, Link2, List, ListChecks, ListOrdered, Maximize2, Minimize2, MoreVertical, Pencil, Pin, Quote, Redo2,
  Search, Share2, Strikethrough, Tag as TagIcon, Trash2, TriangleAlert, Undo2, X,
} from "lucide-react";
import { api, storage } from "./api";
import { noteSource } from "./convert";
import { SendSheet, TagButtons, useTagButtons } from "./Actions";
import { AttachmentSection, type AttachmentDrop } from "./Attach";
import { scrollerOf, useFileDrop } from "./Panes";
import { renderMarkdown, stripMarkdown } from "./docs";
import { NOTE_COLORS, fold, formatDateTime, plural, tagsFor, type Bundle, type Note, type State, type Tag } from "./lib";
import { go } from "./nav";
import { ReminderSection } from "./Reminders";
import { canShare, shareOut } from "./shell";
import { getFile, isRef, refKey } from "./files";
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

export function NoteEditor({ state, note, bundle, onBack, alone = null, onAlone }: { state: State; note: Note; bundle: Bundle; onBack: () => void; alone?: boolean | null; onAlone?: () => void }) {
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
  const bornTags = useRef(note.tagIds);
  // Lo guardado aquí hace un momento no es un cambio de otra ventana.
  const mine = useRef<{ key: string; at: number }[]>([]);
  const [conflict, setConflict] = useState(false);
  const conflictRef = useRef(false);
  conflictRef.current = conflict;
  const queryClient = useQueryClient();
  const status = useSyncExternalStore(storage.subscribe, storage.get);
  const say = useSay();

  const saveSetting = useMut(api.saveSetting);
  const updateNote = useMut(api.updateNote);
  const duplicateNote = useMut(api.duplicateNote);
  const createTemplateFromNote = useMut(api.createTemplateFromNote);

  // ---------- Guardar ----------
  const flush = () => {
    const now = latest.current;
    if (conflictRef.current || (now.title === saved.current.title && now.body === saved.current.body)) return;
    saved.current = now;
    mine.current = [...mine.current.filter((m) => Date.now() - m.at < 5000), { key: `${now.title}\u0000${now.body}`, at: Date.now() }];
    dirtySince.current = 0;
    void api.updateNote({ id: note.id, title: now.title, body: now.body }).then(() => queryClient.invalidateQueries({ queryKey: ["state"] }));
  };
  const flushRef = useRef(flush);
  flushRef.current = flush;
  const dirty = title !== saved.current.title || body !== saved.current.body;

  // El texto cambió fuera de aquí: otra ventana de Atlas o un «Deshacer».
  useEffect(() => {
    const now = latest.current, was = saved.current;
    if (note.title === was.title && note.body === was.body) return;
    if (mine.current.some((m) => m.key === `${note.title}\u0000${note.body}`)) return;
    const pending = now.title !== was.title || now.body !== was.body;
    if (pending && (now.title !== note.title || now.body !== note.body)) return setConflict(true);
    saved.current = { title: note.title, body: note.body };
    setTitle(note.title);
    setBody(note.body);
  }, [note.title, note.body]);
  const settle = (how: "aqui" | "otro" | "ambas") => {
    const here = latest.current;
    saved.current = { title: note.title, body: note.body };
    conflictRef.current = false;
    setConflict(false);
    if (how === "aqui") return void flush();
    if (how === "ambas") void api.createNote({ bundleId: bundle.id, title: `${here.title || "Sin título"} (otra versión)`, body: here.body, tagIds: note.tagIds }).then(() => { void queryClient.invalidateQueries({ queryKey: ["state"] }); say("Tu versión quedó en una nota aparte, al final del bundle."); });
    remember(false);
    setTitle(note.title);
    setBody(note.body);
  };

  // Se guarda al hacer una pausa, y como mucho cada 2 segundos si no la hay.
  useEffect(() => {
    if (!dirty || conflict) return;
    if (!dirtySince.current) dirtySince.current = Date.now();
    const t = setTimeout(() => flushRef.current(), Math.min(600, Math.max(0, 2000 - (Date.now() - dirtySince.current))));
    return () => clearTimeout(t);
  }, [title, body, dirty, conflict]);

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
      // Al salir sin haber elegido, ninguna de las dos versiones se pierde.
      if (conflictRef.current) void api.createNote({ bundleId: bundle.id, title: `${latest.current.title || "Sin título"} (otra versión)`, body: latest.current.body, tagIds: [] }).then(() => queryClient.invalidateQueries({ queryKey: ["state"] }));
      now();
      if (bornEmpty.current && !latest.current.title.trim() && !latest.current.body.trim()) {
        void api.discardEmptyNote({ id: note.id, bornTags: bornTags.current }).then(({ removed }) => {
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
      const box = scrollerOf(ta);
      const y = box.scrollTop;
      ta.style.height = "auto";
      ta.style.height = `${ta.scrollHeight}px`;
      if (box.scrollTop !== y) box.scrollTop = y;
    };
    fit();
    void document.fonts?.ready.then(fit);
    // Cambia de ancho al girar, al partir la pantalla y al mover el separador.
    let width = ta.clientWidth;
    const watch = new ResizeObserver(() => { if (ta.clientWidth !== width) { width = ta.clientWidth; fit(); } });
    watch.observe(ta);
    return () => watch.disconnect();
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
    const box = scrollerOf(ta);
    const top = box === document.scrollingElement ? 0 : box.getBoundingClientRect().top;
    box.scrollTo({ top: ta.getBoundingClientRect().top - top + box.scrollTop + caretTop(ta, pos) - box.clientHeight / 3 });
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
  const tags = useMemo(() => tagsFor(state, bundle), [state, bundle]);
  const noteTags = tags.filter((t) => note.tagIds.includes(t.id));
  const setCompleted = (completed: boolean) =>
    updateNote.mutate({ id: note.id, completed }, { onSuccess: (r) => { if (r.next) say(`Hecha. Vuelve el ${formatDateTime(new Date(r.next).toISOString())}.`); } });

  const { of: tagButtons, sheet: tagSheet } = useTagButtons(state, bundle, leaveThen);
  const words = useMemo(() => (body.trim() ? body.trim().split(/\s+/).length : 0), [body]);
  const drop = useRef<AttachmentDrop>(null);
  const files = useFileDrop((f) => drop.current?.add(f));
  const openFind = useRef(() => {});
  openFind.current = () => { setFindOpen(true); setFindIndex(-1); requestAnimationFrame(() => findRef.current?.select()); };
  const findRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== "f" || document.querySelector('[aria-modal="true"]')) return;
      e.preventDefault();
      openFind.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const share = async () => {
    setMenuOpen(false);
    flush();
    try {
      const files: File[] = [];
      for (const a of note.attachments) {
        const f = isRef(a.url) ? await getFile(refKey(a.url)) : undefined;
        if (f) files.push(new File([f.blob], a.name || f.name, { type: f.blob.type }));
      }
      const links = note.attachments.filter((a) => /^https?:/.test(a.url)).map((a) => a.url);
      await shareOut(title, [title, stripMarkdown(body), ...links].filter(Boolean).join("\n\n"), files);
    } catch (e) {
      say(e instanceof Error ? e.message : "No se pudo compartir.");
    }
  };
  const tint = bundle.coloredNotes && note.color ? ({ "--tint": note.color } as CSSProperties) : undefined;

  return (
    <main className={`page page-note ${files.over ? "drop-here" : ""}`} {...files.handlers}>
      <div className="sticky top-0 z-20 -mx-4 px-4 pb-1 pt-1.5" style={{ background: "var(--bg)" }}>
        <div className="flex items-center">
          <BackButton label="Volver al bundle" onClick={onBack} />
          <span className="tiny flex min-w-0 flex-1 items-center gap-1 font-bold" aria-live="polite" style={{ color: status.saved ? "var(--sage)" : "var(--danger)" }}>
            {conflict ? <span style={{ color: "var(--danger)" }}>Guardado en pausa</span> : !status.saved ? <><TriangleAlert size={15} aria-hidden /> Sin guardar</> : dirty ? <span className="dim">Escribiendo</span> : <><Check size={15} aria-hidden /> Guardada</>}
          </span>
          {alone != null ? <button type="button" aria-label={alone ? "Ver también la lista de notas" : "Ver solo esta nota"} title={alone ? "Ver también la lista" : "Ver solo esta nota"} aria-pressed={alone} onClick={onAlone} className="icon-btn">{alone ? <Minimize2 size={19} aria-hidden /> : <Maximize2 size={19} aria-hidden />}</button> : null}
          <button type="button" aria-label={note.pinned ? "Desfijar nota" : "Fijar nota arriba"} aria-pressed={note.pinned} title={note.pinned ? "Desfijar" : "Fijar arriba"} onClick={() => updateNote.mutate({ id: note.id, pinned: !note.pinned })} className="icon-btn"><Pin size={20} aria-hidden /></button>
          <button type="button" aria-label="Buscar en el texto" aria-pressed={findOpen} title="Buscar en el texto (Ctrl+F)" onClick={() => { setFindOpen(!findOpen); setFindIndex(-1); }} className="icon-btn"><Search size={20} aria-hidden /></button>
          <button type="button" aria-label="Abrir la rueda de formatos" title="Convertir a otro formato" onClick={() => setWheelOpen(true)} className="icon-btn"><Disc3 size={20} aria-hidden /></button>
          <button type="button" aria-label="Más acciones de la nota" title="Más acciones" onClick={() => setMenuOpen(true)} className="icon-btn -mr-2.5"><MoreVertical size={20} aria-hidden /></button>
        </div>
        <div className="flex items-center gap-0.5">
          {reading ? null : (
            <>
              <button type="button" aria-label="Deshacer" title="Deshacer (Ctrl+Z)" disabled={depth.past === 0} onClick={() => travel("past", "future")} className="icon-btn -ml-2.5"><Undo2 size={19} aria-hidden /></button>
              <button type="button" aria-label="Rehacer" title="Rehacer (Ctrl+Mayús+Z)" disabled={depth.future === 0} onClick={() => travel("future", "past")} className="icon-btn"><Redo2 size={19} aria-hidden /></button>
            </>
          )}
          <button type="button" aria-label={`Reducir el texto, ahora ${textSize} píxeles`} disabled={textSize <= 13} onClick={() => changeSize(-1)} className={`icon-btn text-sm font-extrabold ${reading ? "-ml-2.5" : ""}`}>A−</button>
          <span className="tiny dim w-6 text-center font-bold tabular-nums" aria-hidden>{textSize}</span>
          <button type="button" aria-label={`Ampliar el texto, ahora ${textSize} píxeles`} disabled={textSize >= 70} onClick={() => changeSize(1)} className="icon-btn text-lg font-extrabold">A+</button>
          <span className="flex-1" />
          <button type="button" aria-label={reading ? "Pasar a editar" : "Modo lectura"} onClick={() => { if (!reading) flush(); setReading(!reading); setFindIndex(-1); }} className="btn btn-sm">
            {reading ? <Pencil size={16} aria-hidden /> : <BookOpen size={16} aria-hidden />} {reading ? "Editar" : "Leer"}
          </button>
        </div>
        {findOpen ? (
          <form className="flex items-center gap-1 pb-1 pt-1" onSubmit={(e) => { e.preventDefault(); jump(1); }}>
            <input ref={findRef} autoFocus aria-label="Texto a buscar en la nota" type="search" enterKeyHint="search" value={findText} onChange={(e) => { setFindText(e.target.value); setFindIndex(-1); }} placeholder="Buscar en esta nota" className="field min-w-0 flex-1" />
            <span className="tiny dim min-w-14 px-1 text-center font-bold" aria-live="polite">{needle ? (total ? `${findIndex < 0 ? "" : `${findIndex + 1} de `}${total}` : "Nada") : ""}</span>
            <button type="button" aria-label="Resultado anterior" disabled={total === 0} onClick={() => jump(-1)} className="icon-btn"><ChevronUp size={20} aria-hidden /></button>
            <button type="submit" aria-label="Resultado siguiente" disabled={total === 0} className="icon-btn"><ChevronDown size={20} aria-hidden /></button>
          </form>
        ) : null}
      </div>

      {conflict ? (
        <div className="card mt-2 p-3.5" role="alert" style={{ background: "var(--danger-soft)", color: "var(--danger)", borderColor: "transparent" }}>
          <p className="small font-bold">Esta nota cambió en otra ventana mientras escribías aquí. ¿Con cuál te quedas?</p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            <button type="button" onClick={() => settle("ambas")} className="btn btn-sm btn-danger-full">Guardar las dos</button>
            <button type="button" onClick={() => settle("aqui")} className="btn btn-sm">La de aquí</button>
            <button type="button" onClick={() => settle("otro")} className="btn btn-sm">La otra</button>
          </div>
        </div>
      ) : null}
      <div className="note-cols"><div className="min-w-0">
      <p className="tiny mt-1.5 flex items-center gap-1.5 font-bold" style={tagStyle(bundle.color)}>
        <span className="dot" aria-hidden /> <span style={{ color: "var(--t-soft)", overflowWrap: "anywhere" }}>{bundle.name}</span>
      </p>
      {reading ? (
        <article className={`card mt-2 p-4 ${tint ? "tinted" : ""}`} style={tint}>
          <h1 className="title">{title || "Sin título"}</h1>
<div ref={readRef} className="md-body mt-3" />
          {body.trim() ? null : <p className="dim">Esta nota no tiene texto.</p>}
        </article>
      ) : (
        <div className={tint ? "tinted mt-2 rounded-2xl px-3 py-2.5" : "mt-2"} style={tint}>
          <label className="sr-only" htmlFor="note-title">Título de la nota</label>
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
            className="bare title min-h-11"
          />
          <div className="scroll-x -mx-4 mt-1.5 flex gap-1 px-4" role="toolbar" aria-label="Barra de formato">
            {TOOLS.map((t) => (
              // Sin quitarle el foco al texto: el teclado del teléfono no se cierra.
              <button key={t.label} type="button" aria-label={t.label} title={t.label} onPointerDown={(e) => e.preventDefault()} onClick={() => applyTool(t)} className="icon-btn" style={{ background: tint ? "transparent" : "var(--surface-alt)", color: "var(--text)" }}>{t.icon}</button>
            ))}
          </div>
          <label className="sr-only" htmlFor="note-body">Cuerpo de la nota</label>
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
              const tool = k === "b" ? TOOLS[0] : k === "i" ? TOOLS[1] : undefined;
              if (tool && !e.shiftKey) {
                e.preventDefault();
                return applyTool(tool);
              }
              if (k === "z" || k === "y") {
                e.preventDefault();
                if (k === "y" || e.shiftKey) travel("future", "past");
                else travel("past", "future");
              }
            }}
            placeholder="Escribe aquí"
            className="bare md-body mt-2.5 note-text block min-h-[34vh] resize-none overflow-hidden"
          />
        </div>
      )}

      <p className="tiny dim mt-1.5 text-right font-semibold tabular-nums">{plural(words, "palabra")} · {plural([...body].length, "letra")}</p>
      <TagButtons buttons={tagButtons(note)} />

      </div><div className="min-w-0">
      <TagSection bundle={bundle} tags={tags} note={note} onCompleted={setCompleted} task={noteTags.some((t) => t.isTask) || note.completed} />
      <ReminderSection note={note} />
      <AttachmentSection state={state} note={note} drop={drop} />
      <p className="tiny dim mt-4 text-center">Creada el {formatDateTime(note.createdAt)} · Editada el {formatDateTime(note.updatedAt)}</p>
      </div></div>

      {menuOpen ? (
        <Sheet title={title || "Sin título"} onClose={() => setMenuOpen(false)}>
          <MenuRow icon={<Copy size={19} aria-hidden />} label="Duplicar nota" onClick={() => { flush(); duplicateNote.mutate({ id: note.id }, { onSuccess: (r) => say("Nota duplicada.", { action: { label: "Ver copia", run: () => go({ name: "note", bundleId: bundle.id, noteId: r.id }) } }) }); setMenuOpen(false); }} />
          <MenuRow icon={<FolderInput size={19} aria-hidden />} label="Mover o copiar a otro bundle" onClick={() => { setMenuOpen(false); setMoveOpen(true); }} />
          {canShare() ? <MenuRow icon={<Share2 size={19} aria-hidden />} label="Compartir" onClick={() => void share()} /> : null}
          <MenuRow icon={<LayoutTemplate size={19} aria-hidden />} label="Guardar como plantilla" onClick={() => { setMenuOpen(false); setTemplateOpen(true); }} />
          <MenuRow icon={note.archived ? <ArchiveRestore size={19} aria-hidden /> : <Archive size={19} aria-hidden />} label={note.archived ? "Desarchivar" : "Archivar"} onClick={() => { const was = note.archived; leaveThen(() => updateNote.mutate({ id: note.id, archived: !was }, { onSuccess: () => say(was ? "Nota de vuelta en el bundle." : "Nota archivada.", { undo: true }) })); }} />
          <MenuRow icon={<Trash2 size={19} aria-hidden />} label="A la papelera" danger onClick={() => leaveThen(() => updateNote.mutate({ id: note.id, trashed: true }, { onSuccess: () => say("Nota en la papelera.", { undo: true }) }))} />
          {bundle.coloredNotes ? (
            <div className="mt-3">
              <span className="label">Color de la nota</span>
              <div className="grid grid-cols-8 gap-1" role="radiogroup" aria-label="Color de la nota">
                <button type="button" role="radio" aria-checked={!note.color} aria-label="Sin color" onClick={() => updateNote.mutate({ id: note.id, color: null })} className="flex h-10 items-center justify-center rounded-xl border" style={{ borderColor: note.color ? "var(--border)" : "var(--text)" }}><X size={17} aria-hidden /></button>
                {NOTE_COLORS.map((c, i) => (
                  <button key={c} type="button" role="radio" aria-checked={note.color === c} aria-label={`Color ${["miel", "durazno", "pasto", "menta", "cielo", "lila", "rosa"][i] ?? c}`} onClick={() => updateNote.mutate({ id: note.id, color: c })} className="h-10 rounded-xl border-2" style={{ background: c, borderColor: note.color === c ? "var(--text)" : "transparent" }} />
                ))}
              </div>
            </div>
          ) : null}
        </Sheet>
      ) : null}

      {moveOpen ? <SendSheet state={state} notes={[note]} from={bundle} onClose={() => setMoveOpen(false)} before={leaveThen} /> : null}
      {tagSheet}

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
      <p className="small dim mb-4">Con ella creas, desde Ajustes, un bundle nuevo que ya trae esta nota.</p>
      <Field label="Nombre de la plantilla">{(id) => <input id={id} value={name} onChange={(e) => setName(e.target.value)} className="field" />}</Field>
      <button type="button" disabled={!name.trim()} onClick={() => onSave(name.trim())} className="btn btn-main mt-4 w-full">Guardar plantilla</button>
    </Sheet>
  );
}

function TagSection({ bundle, tags, note, task, onCompleted }: { bundle: Bundle; tags: Tag[]; note: Note; task: boolean; onCompleted: (v: boolean) => void }) {
  const setNoteTags = useMut(api.setNoteTags);
  const createTag = useMut(api.createTag);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  return (
    <section className="card mt-4 p-3.5">
      <h2 className="section flex items-center gap-2"><TagIcon size={18} aria-hidden className="dim" /> Etiquetas</h2>
      {tags.length > 0 ? (
        <div className="mt-2.5 flex flex-wrap gap-2">
          {tags.map((t) => {
            const on = note.tagIds.includes(t.id);
            return (
              <button key={t.id} type="button" aria-pressed={on} onClick={() => setNoteTags.mutate({ noteId: note.id, tagIds: on ? note.tagIds.filter((id) => id !== t.id) : [...note.tagIds, t.id] })} className="chip" style={tagStyle(t.color)}>
                {on ? <Check size={15} aria-hidden /> : <span className="dot" aria-hidden />}{t.name}
              </button>
            );
          })}
        </div>
      ) : null}
      {task ? <Toggle label="Nota completa" checked={note.completed} onChange={onCompleted} /> : null}
      <form
        className="mt-2.5 flex gap-2"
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
        <input aria-label="Nombre de la etiqueta nueva" value={name} onChange={(e) => { setName(e.target.value); setError(""); }} placeholder="Etiqueta nueva" className="field min-w-0 flex-1" />
        <button type="submit" className="btn">Poner</button>
      </form>
      {error ? <p className="error" role="alert">{error}</p> : null}
    </section>
  );
}
