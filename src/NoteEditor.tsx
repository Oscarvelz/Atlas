import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { actionFields } from "./fields";
import type { Actions } from "./api";
import {
ArrowLeft, Bell, Bold, BookOpen, Check, Code, Copy, Heading2, ImagePlus,
Italic, Link2, List, ListChecks, ListOrdered, MoreVertical, Pin, Quote,
Search, Strikethrough, Tag as TagIcon, Trash2, Archive, FolderInput, Undo2, Redo2,
LayoutTemplate, Palette, X, ChevronRight, AlarmClock, FileText,
} from "lucide-react";
import { api } from "./api";
import {
NOTE_COLORS, formatDateTime, isOverdue, reminderLabel, renderMarkdown,
type Bundle, type Note, type State, type Tag,
} from "./lib";
import { Confirm, Sheet, Toggle, ghostBtn, inputStyle, primaryBtn, useMut } from "./ui";
import { Wheel } from "./Wheel";
import { NOTE_WHEEL_OPTIONS, downloadSourceAs, noteSource } from "./convert";

const FIELDS = actionFields<Actions>();

interface ToolbarAction {
  label: string;
  icon: React.ReactNode;
  apply: (text: string, start: number, end: number) => { text: string; selStart: number; selEnd: number };
}

function wrap(before: string, after: string): ToolbarAction["apply"] {
  return (text, start, end) => {
    const selected = text.slice(start, end) || "texto";
    const next = text.slice(0, start) + before + selected + after + text.slice(end);
    return { text: next, selStart: start + before.length, selEnd: start + before.length + selected.length };
  };
}

function prefixLines(prefix: string): ToolbarAction["apply"] {
  return (text, start, end) => {
    const lineStart = text.lastIndexOf("\n", start - 1) + 1;
    const segment = text.slice(lineStart, end);
    const replaced = segment
      .split("\n")
      .map((l) => prefix + l)
      .join("\n");
    const next = text.slice(0, lineStart) + replaced + text.slice(end);
    return { text: next, selStart: lineStart, selEnd: lineStart + replaced.length };
  };
}

const TOOLBAR: ToolbarAction[] = [
  { label: "Negrita", icon: <Bold size={18} aria-hidden />, apply: wrap("**", "**") },
  { label: "Cursiva", icon: <Italic size={18} aria-hidden />, apply: wrap("*", "*") },
  { label: "Tachado", icon: <Strikethrough size={18} aria-hidden />, apply: wrap("~~", "~~") },
  { label: "Encabezado", icon: <Heading2 size={18} aria-hidden />, apply: prefixLines("## ") },
  { label: "Cita", icon: <Quote size={18} aria-hidden />, apply: prefixLines("> ") },
  { label: "Código", icon: <Code size={18} aria-hidden />, apply: wrap("`", "`") },
  {
    label: "Enlace",
    icon: <Link2 size={18} aria-hidden />,
    apply: (text, start, end) => {
      const selected = text.slice(start, end) || "texto del enlace";
      const insert = `[${selected}](https://)`;
      return {
        text: text.slice(0, start) + insert + text.slice(end),
        selStart: start + insert.length - 1,
        selEnd: start + insert.length - 1,
      };
    },
  },
  { label: "Lista con viñetas", icon: <List size={18} aria-hidden />, apply: prefixLines("- ") },
  { label: "Lista numerada", icon: <ListOrdered size={18} aria-hidden />, apply: prefixLines("1. ") },
  { label: "Casillas de tarea", icon: <ListChecks size={18} aria-hidden />, apply: prefixLines("- [ ] ") },
];

export function NoteEditor({
  state,
  note,
  bundle,
  onBack,
}: {
  state: State;
  note: Note;
  bundle: Bundle;
  onBack: () => void;
}) {
  const [title, setTitle] = useState(note.title);
  const [body, setBody] = useState(note.body);
  const [reading, setReading] = useState(bundle.openInReading);
  const [menuOpen, setMenuOpen] = useState(false);
  const [wheelOpen, setWheelOpen] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [templateOpen, setTemplateOpen] = useState(false);
  const [confirmTrash, setConfirmTrash] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [findText, setFindText] = useState("");
  const [findIndex, setFindIndex] = useState(0);
  const [savedFlash, setSavedFlash] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const savedRef = useRef({ title: note.title, body: note.body });
  const latestRef = useRef({ title: note.title, body: note.body });
  latestRef.current = { title, body };
  const queryClient = useQueryClient();

  // Historial de deshacer/rehacer del cuerpo de la nota (los botones de la barra superior y Ctrl+Z / Ctrl+Shift+Z lo usan).
  const historyRef = useRef<{ past: { text: string; sel: number }[]; future: { text: string; sel: number }[] }>({ past: [], future: [] });
  const lastHistPush = useRef(0);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);

  // Flush any unsaved text when leaving the editor, so a fast exit never
  // loses what was typed.
  useEffect(() => {
    return () => {
      const latest = latestRef.current;
      if (latest.title !== savedRef.current.title || latest.body !== savedRef.current.body) {
        savedRef.current = latest;
        void api
          .updateNote({ id: note.id, title: latest.title, body: latest.body })
          .then(() => queryClient.invalidateQueries({ queryKey: ["state"] }))
          .catch(() => undefined);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note.id]);

  const saveSetting = useMut((args: Parameters<typeof api.saveSetting>[0]) => api.saveSetting(args));
  const textSize = Number(state.settings.textSize ?? "16");
  const changeTextSize = (delta: number) => {
    const next = Math.min(70, Math.max(13, textSize + delta));
    if (next !== textSize) saveSetting.mutate({ key: "textSize", value: String(next) });
  };
  const updateNote = useMut((args: Parameters<typeof api.updateNote>[0]) => api.updateNote(args));
  const duplicateNote = useMut((args: Parameters<typeof api.duplicateNote>[0]) => api.duplicateNote(args));
  const setNoteTags = useMut((args: Parameters<typeof api.setNoteTags>[0]) => api.setNoteTags(args));
  const createTag = useMut((args: Parameters<typeof api.createTag>[0]) => api.createTag(args));
  const addAttachment = useMut((args: Parameters<typeof api.addAttachment>[0]) => api.addAttachment(args));
  const deleteAttachment = useMut((args: { id: number }) => api.deleteAttachment(args));
  const createTemplateFromNote = useMut(
    (args: Parameters<typeof api.createTemplateFromNote>[0]) => api.createTemplateFromNote(args),
  );

  // El textarea crece solo con el contenido: escribir nunca queda dentro de una caja con scroll propio.
  useEffect(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.style.height = "auto";
    ta.style.height = ta.scrollHeight + "px";
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note.id, reading]);

  // Autosave with debounce; local state is the in-flight copy.
  useEffect(() => {
    if (title === savedRef.current.title && body === savedRef.current.body) return;
    const t = setTimeout(() => {
      savedRef.current = { title, body };
      updateNote.mutate(
        { id: note.id, title, body },
        {
          onSuccess: () => {
            setSavedFlash(true);
            setTimeout(() => setSavedFlash(false), 1200);
          },
        },
      );
    }, 700);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title, body, note.id]);

  const applicableTags = useMemo(
    () => state.tags.filter((t) => t.bundleId === bundle.id || t.bundleId === null),
    [state.tags, bundle.id],
  );
  const noteTags = applicableTags.filter((t) => note.tagIds.includes(t.id));
  const hasTaskTag = noteTags.some((t) => t.isTask);

  const findMatches = useMemo(() => {
    if (!findText) return 0;
    const hay = body.toLowerCase();
    const needle = findText.toLowerCase();
    let count = 0;
    let idx = hay.indexOf(needle);
    while (idx !== -1) {
      count++;
      idx = hay.indexOf(needle, idx + needle.length);
    }
    return count;
  }, [body, findText]);

  const jumpToMatch = () => {
    const ta = textareaRef.current;
    if (!ta || !findText) return;
    const hay = body.toLowerCase();
    const needle = findText.toLowerCase();
    const positions: number[] = [];
    let idx = hay.indexOf(needle);
    while (idx !== -1) {
      positions.push(idx);
      idx = hay.indexOf(needle, idx + needle.length);
    }
    if (!positions.length) return;
    const pos = positions[findIndex % positions.length] ?? 0;
    setFindIndex((findIndex + 1) % positions.length);
    ta.focus();
    ta.setSelectionRange(pos, pos + needle.length);
  };

  const applyToolbar = (action: ToolbarAction) => {
    const ta = textareaRef.current;
    if (!ta) return;
    pushHistory(body, ta.selectionStart);
    const result = action.apply(body, ta.selectionStart, ta.selectionEnd);
    setBody(result.text);
    requestAnimationFrame(() => {
      ta.focus();
      ta.setSelectionRange(result.selStart, result.selEnd);
      ta.style.height = "auto";
      ta.style.height = ta.scrollHeight + "px";
    });
  };

  const pushHistory = (prevText: string, prevSel: number) => {
    const h = historyRef.current;
    const nowTs = Date.now();
    if (nowTs - lastHistPush.current < 800 && h.past.length > 0) {
      h.past[h.past.length - 1] = { text: prevText, sel: prevSel };
    } else {
      h.past.push({ text: prevText, sel: prevSel });
      if (h.past.length > 200) h.past.shift();
    }
    h.future = [];
    lastHistPush.current = nowTs;
    setCanUndo(h.past.length > 0);
    setCanRedo(false);
  };

  const applyBody = (text: string, sel: number) => {
    setBody(text);
    requestAnimationFrame(() => {
      const ta = textareaRef.current;
      if (!ta) return;
      ta.focus();
      ta.setSelectionRange(sel, sel);
      ta.style.height = "auto";
      ta.style.height = ta.scrollHeight + "px";
    });
  };

  const undo = () => {
    const h = historyRef.current;
    if (!h.past.length) return;
    const cur = { text: body, sel: textareaRef.current?.selectionStart ?? body.length };
    const prev = h.past.pop()!;
    h.future.push(cur);
    lastHistPush.current = Date.now();
    setCanUndo(h.past.length > 0);
    setCanRedo(true);
    applyBody(prev.text, prev.sel);
  };

  const redo = () => {
    const h = historyRef.current;
    if (!h.future.length) return;
    const cur = { text: body, sel: textareaRef.current?.selectionStart ?? body.length };
    const next = h.future.pop()!;
    h.past.push(cur);
    lastHistPush.current = Date.now();
    setCanUndo(true);
    setCanRedo(h.future.length > 0);
    applyBody(next.text, next.sel);
  };

  const toggleTag = (tag: Tag) => {
    const next = note.tagIds.includes(tag.id)
      ? note.tagIds.filter((id) => id !== tag.id)
      : [...note.tagIds, tag.id];
    setNoteTags.mutate({ noteId: note.id, tagIds: next });
  };

  const runTagAction = (tag: Tag, action: Tag["actions"][number]) => {
    if (action.type === "archivar") {
      updateNote.mutate({ id: note.id, archived: true });
      onBack();
    } else if (action.type === "mover" && action.bundleId) {
      updateNote.mutate({ id: note.id, bundleId: action.bundleId });
      onBack();
    } else if (action.type === "intercambiar" && action.tagId) {
      const next = note.tagIds.filter((id) => id !== tag.id);
      if (!next.includes(action.tagId)) next.push(action.tagId);
      setNoteTags.mutate({ noteId: note.id, tagIds: next });
    }
  };

  const reminderDateValue = note.reminderAt
    ? new Date(note.reminderAt - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16)
    : "";

  const quickReminder = (kind: "manana" | "manana-hora" | "semana") => {
    const now = new Date();
    const d = new Date(now);
    if (kind === "manana") {
      d.setDate(d.getDate() + 1);
      d.setHours(9, 0, 0, 0);
    } else if (kind === "manana-hora") {
      d.setDate(d.getDate() + 1);
    } else {
      d.setDate(d.getDate() + 7);
    }
    updateNote.mutate({ id: note.id, reminderAt: d.getTime() });
  };

  const [newTagName, setNewTagName] = useState("");
  const [newTagError, setNewTagError] = useState("");
  const [attachUrl, setAttachUrl] = useState("");
  const [attachError, setAttachError] = useState("");
  const [attachKind, setAttachKind] = useState<"imagen" | "enlace">("imagen");
  const [templateName, setTemplateName] = useState(note.title || "Plantilla");

  // Sube una imagen del dispositivo: se reduce a un máximo de 1280 px y se
  // guarda como datos dentro de la nota (esta edición vive en el dispositivo).
  const attachImageFile = async (file: File) => {
    setAttachError("");
    try {
      const bitmap = await createImageBitmap(file);
      const scale = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height));
      const w = Math.max(1, Math.round(bitmap.width * scale));
      const h = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("no-canvas");
      ctx.drawImage(bitmap, 0, 0, w, h);
      let dataUrl = "";
      for (const q of [0.82, 0.68, 0.52]) {
        dataUrl = canvas.toDataURL("image/jpeg", q);
        if (dataUrl.length <= 1_100_000) break;
      }
      if (dataUrl.length > 1_100_000) {
        setAttachError("Esa imagen es demasiado grande incluso reducida. Prueba con una captura o una foto más ligera.");
        return;
      }
      addAttachment.mutate({ noteId: note.id, url: dataUrl, kind: "imagen" });
    } catch {
      setAttachError("No se pudo leer esa imagen del dispositivo.");
    }
  };

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-24">
      <div className="sticky top-0 z-20 -mx-4 px-4 pt-2 pb-1.5" style={{ background: "var(--bg)" }}>
        <div className="flex items-center gap-1">
          <button type="button" onClick={onBack} aria-label="Volver al bundle" className="flex items-center gap-1 rounded-full px-2 py-1 font-bold" style={{ color: "var(--accent)" }}>
            <ArrowLeft size={20} aria-hidden /> {bundle.name}
          </button>
          <span className="flex-1" />
          {savedFlash ? (
            <span className="flex items-center gap-1 text-xs font-bold" style={{ color: "var(--sage)" }}>
              <Check size={14} aria-hidden /> Guardado
            </span>
          ) : null}
          <button
            type="button"
            aria-label={note.pinned ? "Desfijar nota" : "Fijar nota arriba"}
            aria-pressed={note.pinned}
            onClick={() => updateNote.mutate({ id: note.id, pinned: !note.pinned })}
            className="rounded-full p-2"
            style={{ background: note.pinned ? "var(--accent-soft)" : "transparent", color: note.pinned ? "var(--accent)" : "var(--dim)" }}
          >
            <Pin size={20} aria-hidden />
          </button>
          <button
            type="button"
            aria-label={reading ? "Pasar a editar" : "Modo lectura"}
            aria-pressed={reading}
            onClick={() => setReading(!reading)}
            className="rounded-full p-2"
            style={{ background: reading ? "var(--accent-soft)" : "transparent", color: reading ? "var(--accent)" : "var(--dim)" }}
          >
            <BookOpen size={20} aria-hidden />
          </button>
          <button
            type="button"
            aria-label="Buscar en el texto"
            onClick={() => setFindOpen(!findOpen)}
            className="rounded-full p-2"
            style={{ color: "var(--dim)" }}
          >
            <Search size={20} aria-hidden />
          </button>
          <button
            type="button"
            aria-label="Abrir la rueda de formatos"
            onClick={() => setWheelOpen(true)}
            className="rounded-full px-3 py-2 text-sm font-extrabold text-white"
            style={{ background: "var(--accent)" }}
          >
            Rueda
          </button>
          <button
            type="button"
            aria-label="Más acciones de la nota"
            onClick={() => setMenuOpen(true)}
            className="rounded-full p-2"
            style={{ color: "var(--dim)" }}
          >
            <MoreVertical size={20} aria-hidden />
          </button>
        </div>
        <div className="mt-1 flex items-center gap-1">
          <button
            type="button"
            aria-label="Deshacer"
            title="Deshacer (Ctrl+Z)"
            disabled={!canUndo}
            onClick={undo}
            className="rounded-full p-1.5 disabled:opacity-35"
            style={{ color: "var(--dim)" }}
          >
            <Undo2 size={18} aria-hidden />
          </button>
          <button
            type="button"
            aria-label="Rehacer"
            title="Rehacer (Ctrl+Shift+Z)"
            disabled={!canRedo}
            onClick={redo}
            className="rounded-full p-1.5 disabled:opacity-35"
            style={{ color: "var(--dim)" }}
          >
            <Redo2 size={18} aria-hidden />
          </button>
          <span className="mx-0.5 h-4 w-px" style={{ background: "var(--border)" }} aria-hidden />
          <button
            type="button"
            aria-label={"Reducir tamaño del texto (ahora " + textSize + "px)"}
            title="Texto más pequeño"
            onClick={() => changeTextSize(-1)}
            className="rounded-full px-2 py-1 text-xs font-extrabold"
            style={{ color: "var(--dim)" }}
          >
            A−
          </button>
          <button
            type="button"
            aria-label={"Ampliar tamaño del texto (ahora " + textSize + "px)"}
            title="Texto más grande"
            onClick={() => changeTextSize(1)}
            className="rounded-full px-2 py-1 text-sm font-extrabold"
            style={{ color: "var(--dim)" }}
          >
            A+
          </button>
          <span className="ml-1 text-[11px] font-bold" style={{ color: "var(--dim)" }}>
            {textSize}px
          </span>
        </div>
        {findOpen ? (
          <div className="mt-2 flex items-center gap-2">
            <input
              aria-label="Texto a buscar en la nota"
              value={findText}
              onChange={(e) => {
                setFindText(e.target.value);
                setFindIndex(0);
              }}
              placeholder="Buscar en el texto"
              className="flex-1 rounded-full px-4 py-2 text-sm"
              style={inputStyle}
            />
            <span className="text-xs font-bold" style={{ color: "var(--dim)" }}>
              {findText ? `${findMatches} resultado${findMatches === 1 ? "" : "s"}` : ""}
            </span>
            <button type="button" onClick={jumpToMatch} className="rounded-full px-3 py-2 text-sm font-bold" style={ghostBtn}>
              Ir
            </button>
          </div>
        ) : null}
      </div>

      {reading ? (
        <article className="rounded-2xl p-4" style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
          <h1 className="text-2xl font-extrabold">{title || "Sin título"}</h1>
          <div
            className="md-body mt-3"
            dangerouslySetInnerHTML={{ __html: renderMarkdown(body) }}
          />
        </article>
      ) : (
        <div
          className="rounded-2xl px-1 py-2"
          style={note.color && bundle.coloredNotes ? { background: note.color } : undefined}
        >
          <label className="sr-only" htmlFor="note-title">Título de la nota</label>
          <input
            id="note-title"
            {...FIELDS.updateNote.title}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Título"
            className="w-full bg-transparent text-2xl font-extrabold outline-none"
          />
          <div className="mt-3 flex gap-1 overflow-x-auto pb-1" role="toolbar" aria-label="Barra de formato">
            {TOOLBAR.map((action) => (
              <button
                key={action.label}
                type="button"
                aria-label={action.label}
                title={action.label}
                onClick={() => applyToolbar(action)}
                className="flex shrink-0 items-center justify-center rounded-lg p-2"
                style={{ background: "var(--surface-alt)", color: "var(--text)" }}
              >
                {action.icon}
              </button>
            ))}
          </div>
          <label className="sr-only" htmlFor="note-body">Cuerpo de la nota</label>
          <textarea
            id="note-body"
            ref={textareaRef}
            value={body}
            onChange={(e) => {
              const ta = e.target;
              pushHistory(body, ta.selectionStart);
              setBody(ta.value);
              ta.style.height = "auto";
              ta.style.height = ta.scrollHeight + "px";
            }}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && !e.altKey) {
                const k = e.key.toLowerCase();
                if (k === "z" && !e.shiftKey) {
                  e.preventDefault();
                  undo();
                } else if (k === "y" || (k === "z" && e.shiftKey)) {
                  e.preventDefault();
                  redo();
                }
              }
            }}
            placeholder="Escribe aquí. Puedes usar negritas con **así**, listas y casillas."
            className="md-body mt-2 min-h-[30vh] w-full resize-none bg-transparent outline-none"
            style={{ fontSize: "var(--note-size, 16px)" }}
          />
        </div>
      )}

      {/* Tag action buttons */}
      {noteTags.some((t) => t.actions.length > 0) ? (
        <div className="mt-4 space-y-2">
          {noteTags
            .filter((t) => t.actions.length > 0)
            .map((tag) => (
              <div key={tag.id} className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-extrabold" style={{ color: tag.color }}>
                  {tag.name}:
                </span>
                {tag.actions.map((action, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => runTagAction(tag, action)}
                    className="rounded-full px-3 py-1.5 text-xs font-bold"
                    style={{ background: tag.color, color: "#fff" }}
                  >
                    {action.type === "archivar"
                      ? "Archivar"
                      : action.type === "mover"
                        ? `Mover a ${state.bundles.find((b) => b.id === action.bundleId)?.name ?? "otro bundle"}`
                        : `Cambiar a ${applicableTags.find((t) => t.id === action.tagId)?.name ?? "otra etiqueta"}`}
                  </button>
                ))}
              </div>
            ))}
        </div>
      ) : null}

      {/* Tags */}
      <section className="mt-3 rounded-2xl p-3" style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
        <h2 className="flex items-center gap-2 text-sm font-extrabold">
          <TagIcon size={16} aria-hidden /> Etiquetas
        </h2>
        <div className="mt-3 flex flex-wrap gap-2">
          {applicableTags.map((tag) => {
            const active = note.tagIds.includes(tag.id);
            return (
              <button
                key={tag.id}
                type="button"
                aria-pressed={active}
                onClick={() => toggleTag(tag)}
                className="rounded-full px-3 py-1.5 text-sm font-bold"
                style={{
                  background: active ? tag.color : "var(--surface-alt)",
                  color: active ? "#fff" : "var(--text)",
                  border: "1px solid var(--border)",
                }}
              >
                {tag.name}
                {tag.isTask ? " ✓" : ""}
                {tag.bundleId === null ? " · global" : ""}
              </button>
            );
          })}
          {applicableTags.length === 0 ? (
            <p className="text-sm" style={{ color: "var(--dim)" }}>
              Este bundle aún no tiene etiquetas. Crea la primera aquí o desde los ajustes del bundle.
            </p>
          ) : null}
        </div>
        <form
          className="mt-3 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!newTagName.trim()) {
              setNewTagError("Escribe un nombre para la etiqueta.");
              return;
            }
            setNewTagError("");
            createTag.mutate(
              { bundleId: bundle.id, name: newTagName.trim(), color: "#5f7a5a", isTask: false },
              { onSuccess: () => setNewTagName("") },
            );
          }}
        >
          <label className="sr-only" htmlFor="new-tag">Nombre de la etiqueta nueva</label>
          <input
            id="new-tag"
            {...FIELDS.createTag.name}
            value={newTagName}
            onChange={(e) => setNewTagName(e.target.value)}
            placeholder="Etiqueta nueva"
            className="flex-1 rounded-full px-4 py-2 text-sm"
            style={inputStyle}
          />
          <button type="submit" className="rounded-full px-4 py-2 text-sm font-bold" style={ghostBtn}>
            Crear
          </button>
        </form>
        {newTagError ? (
          <p className="mt-2 text-sm font-semibold" style={{ color: "var(--danger)" }}>
            {newTagError}
          </p>
        ) : null}
        {(hasTaskTag || note.completed) ? (
          <label className="mt-3 flex items-center gap-2 text-sm font-semibold">
            <input
              type="checkbox"
              checked={note.completed}
              onChange={(e) => updateNote.mutate({ id: note.id, completed: e.target.checked })}
              className="h-5 w-5 accent-[#5f7a5a]"
            />
            Marcar como completa
          </label>
        ) : null}
      </section>

      {/* Reminder */}
      <section className="mt-3 rounded-2xl p-3" style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
        <h2 className="flex items-center gap-2 text-sm font-extrabold">
          <Bell size={16} aria-hidden /> Recordatorio
        </h2>
        {note.reminderAt ? (
          <p className="mt-2 flex items-center gap-2 text-sm font-bold" style={{ color: isOverdue(note) ? "var(--danger)" : "var(--text)" }}>
            <AlarmClock size={16} aria-hidden />
            {reminderLabel(note)}
            {isOverdue(note) ? " · vencido" : ""}
            {note.reminderPersistent ? " · permanente" : ""}
          </p>
        ) : (
          <p className="mt-2 text-sm" style={{ color: "var(--dim)" }}>
            Sin recordatorio. Los avisos se ven dentro de la app, en la pestaña Avisos.
          </p>
        )}
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button type="button" onClick={() => quickReminder("manana")} className="flex min-h-[2.5rem] items-center justify-center whitespace-nowrap rounded-2xl px-2 text-[13px] font-bold" style={ghostBtn}>
            Mañana
          </button>
          <button type="button" onClick={() => quickReminder("manana-hora")} className="flex min-h-[2.5rem] items-center justify-center whitespace-nowrap rounded-2xl px-2 text-[13px] font-bold" style={ghostBtn}>
            Mañana a esta hora
          </button>
          <button type="button" onClick={() => quickReminder("semana")} className="col-span-2 flex min-h-[2.5rem] items-center justify-center whitespace-nowrap rounded-2xl px-2 text-[13px] font-bold" style={ghostBtn}>
            La semana que viene
          </button>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-3">
          <span className="flex items-center gap-2">
            <label className="text-sm font-semibold" htmlFor="reminder-at">Fecha y hora</label>
            <input
              id="reminder-at"
              type="datetime-local"
              value={reminderDateValue}
              onChange={(e) => {
                const v = e.target.value;
                updateNote.mutate({ id: note.id, reminderAt: v ? new Date(v).getTime() : null });
              }}
              className="rounded-lg px-2 py-1.5 text-sm"
              style={inputStyle}
            />
          </span>
          <span className="flex items-center gap-2">
            <label className="text-sm font-semibold" htmlFor="reminder-repeat">Repetir</label>
            <select
              id="reminder-repeat"
              value={note.reminderRepeat}
              onChange={(e) => updateNote.mutate({ id: note.id, reminderRepeat: e.target.value })}
              className="rounded-lg px-2 py-1.5 text-sm"
              style={inputStyle}
            >
              <option value="ninguna">Ninguna</option>
              <option value="diaria">Diaria</option>
              <option value="semanal">Semanal</option>
              <option value="mensual">Mensual</option>
              <option value="anual">Anual</option>
            </select>
          </span>
        </div>
        <Toggle
          label="Recordatorio permanente"
          hint="Se queda destacado en Avisos hasta que completes la nota."
          checked={note.reminderPersistent}
          onChange={(v) => updateNote.mutate({ id: note.id, reminderPersistent: v })}
        />
        {note.reminderAt ? (
          <button
            type="button"
            onClick={() => updateNote.mutate({ id: note.id, reminderAt: null })}
            className="mt-3 rounded-full px-4 py-2 text-sm font-bold"
            style={{ background: "color-mix(in srgb, var(--danger) 14%, transparent)", color: "var(--danger)" }}
          >
            Quitar recordatorio
          </button>
        ) : null}
      </section>

      {/* Attachments */}
      <section className="mt-3 rounded-2xl p-3" style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
        <h2 className="flex items-center gap-2 text-sm font-extrabold">
          <ImagePlus size={16} aria-hidden /> Adjuntos
        </h2>
        <div className="mt-3">
          <label
            htmlFor="attach-file"
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full px-4 py-2 text-sm font-bold"
            style={ghostBtn}
          >
            <ImagePlus size={15} aria-hidden /> Subir una imagen del dispositivo
          </label>
          <input
            id="attach-file"
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void attachImageFile(file);
            }}
          />
          <p className="mt-1.5 text-xs" style={{ color: "var(--dim)" }}>
            La imagen se reduce y se guarda dentro de la nota, en este dispositivo.
          </p>
        </div>
        <div className="mt-3 space-y-3">
          {note.attachments.map((att) =>
            att.kind === "imagen" ? (
              <figure key={att.id} className="overflow-hidden rounded-2xl" style={{ border: "1px solid var(--border)" }}>
                <img src={att.url} alt={`Adjunto de la nota ${title || ""}`} className="w-full" loading="lazy" />
                <figcaption className="flex items-center justify-between gap-2 px-3 py-2 text-xs" style={{ color: "var(--dim)" }}>
                  <span className="break-all">{att.url.startsWith("data:") ? "Imagen guardada en la nota" : att.url}</span>
                  <button type="button" aria-label="Quitar adjunto" onClick={() => deleteAttachment.mutate({ id: att.id })} className="font-bold" style={{ color: "var(--danger)" }}>
                    Quitar
                  </button>
                </figcaption>
              </figure>
            ) : (
              <div key={att.id} className="flex items-center gap-2 rounded-2xl px-3 py-2" style={{ border: "1px solid var(--border)" }}>
                <Link2 size={16} aria-hidden style={{ color: "var(--accent)" }} />
                <a href={att.url} target="_blank" rel="noreferrer" className="flex-1 break-all text-sm font-semibold" style={{ color: "var(--accent)" }}>
                  {att.url}
                </a>
                <button type="button" aria-label="Quitar adjunto" onClick={() => deleteAttachment.mutate({ id: att.id })} className="text-xs font-bold" style={{ color: "var(--danger)" }}>
                  Quitar
                </button>
              </div>
            ),
          )}
        </div>
        <form
          className="mt-3 flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!attachUrl.trim()) {
              setAttachError("Pega primero la dirección (URL) del adjunto.");
              return;
            }
            setAttachError("");
            addAttachment.mutate(
              { noteId: note.id, url: attachUrl.trim(), kind: attachKind },
              { onSuccess: () => setAttachUrl("") },
            );
          }}
        >
          <label className="sr-only" htmlFor="attach-url">Dirección del adjunto</label>
          <input
            id="attach-url"
            {...FIELDS.addAttachment.url}
            value={attachUrl}
            onChange={(e) => setAttachUrl(e.target.value)}
            placeholder="https://"
            className="min-w-40 flex-1 rounded-full px-4 py-2 text-sm"
            style={inputStyle}
          />
          <label className="sr-only" htmlFor="attach-kind">Tipo de adjunto</label>
          <select
            id="attach-kind"
            value={attachKind}
            onChange={(e) => setAttachKind(e.target.value as "imagen" | "enlace")}
            className="rounded-full px-3 py-2 text-sm"
            style={inputStyle}
          >
            <option value="imagen">Imagen</option>
            <option value="enlace">Enlace</option>
          </select>
          <button type="submit" className="rounded-full px-4 py-2 text-sm font-bold text-white" style={primaryBtn}>
            Añadir
          </button>
        </form>
        {attachError ? (
          <p className="mt-2 text-sm font-semibold" style={{ color: "var(--danger)" }}>
            {attachError}
          </p>
        ) : null}
        <p
          className="mt-4 pt-3 text-center text-xs"
          style={{ color: "var(--dim)", borderTop: "1px solid var(--border)" }}
        >
          Creada el {formatDateTime(note.createdAt)} · Editada el {formatDateTime(note.updatedAt)}
        </p>
      </section>

      {menuOpen ? (
        <Sheet title="Acciones de la nota" icon={<FileText size={20} aria-hidden />} onClose={() => setMenuOpen(false)}>
          <div className="space-y-1">
            <MenuRow icon={<Copy size={18} aria-hidden />} label="Duplicar nota" onClick={() => { duplicateNote.mutate({ id: note.id, targetBundleId: null }); setMenuOpen(false); }} />
            <MenuRow icon={<FolderInput size={18} aria-hidden />} label="Mover o copiar a otro bundle" onClick={() => { setMenuOpen(false); setMoveOpen(true); }} />
            <MenuRow icon={<LayoutTemplate size={18} aria-hidden />} label="Guardar como plantilla" onClick={() => { setMenuOpen(false); setTemplateOpen(true); }} />
            <MenuRow icon={<Archive size={18} aria-hidden />} label={note.archived ? "Desarchivar" : "Archivar"} onClick={() => { updateNote.mutate({ id: note.id, archived: !note.archived }); setMenuOpen(false); onBack(); }} />
            {bundle.coloredNotes ? (
              <div className="px-2 py-2">
                <span className="flex items-center gap-2 text-sm font-semibold"><Palette size={18} aria-hidden /> Color de la nota</span>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button type="button" aria-label="Sin color" onClick={() => updateNote.mutate({ id: note.id, color: null })} className="h-9 w-9 rounded-full" style={{ background: "var(--surface)", border: "2px solid var(--border)" }}>
                    <X size={16} className="mx-auto" aria-hidden />
                  </button>
                  {NOTE_COLORS.map((c) => (
                    <button key={c} type="button" aria-label={`Color ${c}`} onClick={() => updateNote.mutate({ id: note.id, color: c })} className="h-9 w-9 rounded-full" style={{ background: c, border: "1px solid var(--border)" }} />
                  ))}
                </div>
              </div>
            ) : null}
            <MenuRow icon={<Trash2 size={18} aria-hidden />} label="Mover a la papelera" danger onClick={() => { setMenuOpen(false); setConfirmTrash(true); }} />
          </div>
        </Sheet>
      ) : null}

      {moveOpen ? (
        <Sheet title="Mover o copiar" icon={<FolderInput size={20} aria-hidden />} onClose={() => setMoveOpen(false)}>
          <p className="mb-3 text-sm" style={{ color: "var(--dim)" }}>
            Elige el bundle de destino.
          </p>
          <div className="space-y-2">
            {state.bundles
              .filter((b) => !b.archived)
              .map((b) => (
                <div key={b.id} className="flex items-center gap-2 rounded-2xl px-3 py-2" style={{ border: "1px solid var(--border)" }}>
                  <span className="h-3 w-3 rounded-full" style={{ background: b.color }} />
                  <span className="flex-1 font-bold">{b.name}</span>
                  <button
                    type="button"
                    disabled={b.id === bundle.id}
                    onClick={() => { updateNote.mutate({ id: note.id, bundleId: b.id }); setMoveOpen(false); onBack(); }}
                    className="rounded-full px-3 py-1.5 text-xs font-bold disabled:opacity-40"
                    style={ghostBtn}
                  >
                    Mover
                  </button>
                  <button
                    type="button"
                    onClick={() => { duplicateNote.mutate({ id: note.id, targetBundleId: b.id }); setMoveOpen(false); }}
                    className="rounded-full px-3 py-1.5 text-xs font-bold"
                    style={ghostBtn}
                  >
                    Copiar
                  </button>
                </div>
              ))}
          </div>
        </Sheet>
      ) : null}

      {templateOpen ? (
        <Sheet title="Guardar como plantilla" icon={<LayoutTemplate size={20} aria-hidden />} onClose={() => setTemplateOpen(false)}>
          <p className="text-sm" style={{ color: "var(--dim)" }}>
            Se guardará una plantilla de bundle con esta nota, para crear bundles nuevos a partir de ella.
          </p>
          <label className="mt-4 block text-sm font-bold" htmlFor="tpl-name">Nombre de la plantilla</label>
          <input
            id="tpl-name"
            {...FIELDS.createTemplateFromNote.name}
            value={templateName}
            onChange={(e) => setTemplateName(e.target.value)}
            className="mt-1 w-full rounded-xl px-3 py-2"
            style={inputStyle}
          />
          <button
            type="button"
            disabled={!templateName.trim()}
            onClick={() => {
              createTemplateFromNote.mutate(
                { noteId: note.id, name: templateName.trim() },
                { onSuccess: () => setTemplateOpen(false) },
              );
            }}
            className="mt-4 w-full rounded-full px-4 py-2.5 font-bold text-white disabled:opacity-40"
            style={primaryBtn}
          >
            Guardar plantilla
          </button>
        </Sheet>
      ) : null}

      {confirmTrash ? (
        <Confirm
          title="Mover a la papelera"
          message="La nota irá a la papelera. Podrás restaurarla o borrarla para siempre desde Ajustes, Papelera."
          confirmLabel="A la papelera"
          icon={<Trash2 size={20} aria-hidden />}
          onCancel={() => setConfirmTrash(false)}
          onConfirm={() => {
            updateNote.mutate({ id: note.id, trashed: true });
            setConfirmTrash(false);
            onBack();
          }}
        />
      ) : null}

      {wheelOpen ? (
        <Wheel
          title={title || "Sin título"}
          subtitle={bundle.name}
          options={NOTE_WHEEL_OPTIONS}
          onClose={() => setWheelOpen(false)}
          onSelect={(key) => {
            void downloadSourceAs(noteSource({ ...note, title, body }), key);
            setWheelOpen(false);
          }}
        />
      ) : null}
    </div>
  );
}

function MenuRow({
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
      {icon}
      <span className="flex-1">{label}</span>
      <ChevronRight size={16} aria-hidden style={{ color: "var(--dim)" }} />
    </button>
  );
}
