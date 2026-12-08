import { useMemo, useState } from "react";
import { ClipboardCopy, Eraser, Replace, RotateCcw, Search, Trash2, Undo2 } from "lucide-react";
import { Confirm, Toggle, ghostBtn, inputStyle, primaryBtn } from "./ui";
import { Wheel } from "./Wheel";
import { NOTE_WHEEL_OPTIONS, downloadSourceAs } from "./convert";

function toTitleCase(text: string): string {
  return text.toLowerCase().replace(/(^|\s|[¿¡"«(])(\p{L})/gu, (_m, pre: string, ch: string) => pre + ch.toUpperCase());
}

function toSentenceCase(text: string): string {
  return text
    .toLowerCase()
    .replace(/(^|[.!?…]\s+)(\p{L})/gu, (_m, pre: string, ch: string) => pre + ch.toUpperCase());
}

function removeAccents(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "");
}

type Transform = { key: string; label: string; apply: (t: string) => string };

const TEXT_TRANSFORMS: Transform[] = [
  { key: "upper", label: "MAYÚSCULAS", apply: (t) => t.toUpperCase() },
  { key: "lower", label: "minúsculas", apply: (t) => t.toLowerCase() },
  { key: "title", label: "Tipo Título", apply: toTitleCase },
  { key: "sentence", label: "Tipo frase", apply: toSentenceCase },
  { key: "accents", label: "Quitar acentos", apply: removeAccents },
  {
    key: "spaces",
    label: "Limpiar espacios",
    apply: (t) =>
      t
        .split("\n")
        .map((l) => l.replace(/[ \t]+/g, " ").trim())
        .join("\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim(),
  },
];

const LINE_TRANSFORMS: Transform[] = [
  {
    key: "empty",
    label: "Quitar vacías",
    apply: (t) => t.split("\n").filter((l) => l.trim() !== "").join("\n"),
  },
  {
    key: "dupes",
    label: "Quitar repetidas",
    apply: (t) => [...new Set(t.split("\n"))].join("\n"),
  },
  {
    key: "sort",
    label: "Ordenar A–Z",
    apply: (t) => t.split("\n").slice().sort((a, b) => a.localeCompare(b, "es")).join("\n"),
  },
  {
    key: "number",
    label: "Numerar",
    apply: (t) => t.split("\n").map((l, i) => `${i + 1}. ${l}`).join("\n"),
  },
];

const TRAY_KEY = "atlas.tray";
const TRAY_PAST_KEY = "atlas.tray.past";

function readPast(): string[] {
  try {
    const raw = sessionStorage.getItem(TRAY_PAST_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function Tray() {
  // La bandeja es desechable, pero no tanto como para perder el texto al
  // cambiar de pestaña: vive en la sesión (sessionStorage) y muere con ella.
  const [text, setTextState] = useState(() => {
    try {
      return sessionStorage.getItem(TRAY_KEY) ?? "";
    } catch {
      return "";
    }
  });
  const [past, setPastState] = useState<string[]>(readPast);
  const setText = (v: string) => {
    setTextState(v);
    try {
      sessionStorage.setItem(TRAY_KEY, v);
    } catch {
      // Sin almacenamiento de sesión: la bandeja vive solo en pantalla.
    }
  };
  const setPast = (v: string[]) => {
    setPastState(v);
    try {
      sessionStorage.setItem(TRAY_PAST_KEY, JSON.stringify(v));
    } catch {
      // Igual que arriba: el historial vive solo en pantalla.
    }
  };
  // Cada cambio de un toque o reemplazo guarda el texto anterior: así el
  // botón Restaurar puede volver al texto tal como llegó a la bandeja.
  const applyChange = (next: string) => {
    if (next === text) return;
    setPast([...past, text].slice(-50));
    setText(next);
  };
  const restoreOriginal = () => {
    if (past.length === 0) return;
    setText(past[0]);
    setPast([]);
    setNotice("Texto restaurado a como estaba antes de los cambios.");
  };
  const undoLast = () => {
    if (past.length === 0) return;
    setText(past[past.length - 1]);
    setPast(past.slice(0, -1));
  };
  const clearAll = () => {
    setText("");
    setPast([]);
  };
  const [find, setFind] = useState("");
  const [replace, setReplace] = useState("");
  const [autoDelete, setAutoDelete] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [wheelOpen, setWheelOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState("");

  const counts = useMemo(() => {
    const chars = text.length;
    const words = text.trim() ? text.trim().split(/\s+/).length : 0;
    const lines = text === "" ? 0 : text.split("\n").length;
    return { chars, words, lines };
  }, [text]);

  const copyResult = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
      if (autoDelete) {
        clearAll();
        setNotice("Texto copiado y bandeja vaciada.");
      }
    } catch {
      setNotice("No se pudo copiar automáticamente. Selecciona el texto y cópialo a mano.");
    }
  };

  const doReplace = () => {
    if (!find) {
      setNotice("Escribe primero el texto a buscar.");
      return;
    }
    const parts = text.split(find);
    applyChange(parts.join(replace));
    setNotice(`Se reemplazaron ${parts.length - 1} apariciones.`);
  };

  const firstLine = text.split("\n").find((l) => l.trim())?.trim().slice(0, 60) ?? "Texto desechable";

  const chipCell =
    "flex min-h-[2.75rem] items-center justify-center whitespace-nowrap rounded-2xl px-2 text-[13px] font-bold disabled:opacity-40";

  const transformGroup = (title: string, items: Transform[]) => (
    <div key={title}>
      <h3 className="text-xs font-extrabold tracking-wide" style={{ color: "var(--dim)" }}>
        {title.toUpperCase()}
      </h3>
      <div className="mt-2 grid grid-cols-2 gap-2">
        {items.map((t) => (
          <button
            key={t.key}
            type="button"
            disabled={!text}
            onClick={() => applyChange(t.apply(text))}
            className={chipCell}
            style={ghostBtn}
          >
            {t.label}
          </button>
        ))}
      </div>
    </div>
  );

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-24">
      <header
        className="mt-3 rounded-3xl p-3"
        style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
      >
        <h1 className="flex items-center gap-2 text-[22px] font-extrabold">
          <Eraser size={22} aria-hidden style={{ color: "var(--accent)" }} /> Bandeja desechable
        </h1>
        <p className="mt-1 text-sm" style={{ color: "var(--dim)" }}>
          Solo para formato: pega un texto, límpialo con un toque, conviértelo con la rueda y cópialo fuera.
          Nada de aquí entra en tus bundles.
        </p>
      </header>

      <div
        className="mt-3 overflow-hidden rounded-3xl"
        style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
      >
        <label className="sr-only" htmlFor="tray-text">Texto desechable</label>
        <textarea
          id="tray-text"
          value={text}
          onChange={(e) => {
            // Escribir o pegar a mano define un texto nuevo: el historial de
            // cambios anteriores ya no describe a este texto.
            setPast([]);
            setText(e.target.value);
          }}
          placeholder="Pega o escribe el texto aquí"
          className="md-body min-h-[22vh] w-full p-3 outline-none"
          style={{ background: "transparent", color: "var(--text)" }}
        />
        <p
          className="px-3 py-1.5 text-right text-xs font-bold"
          style={{ color: "var(--dim)", borderTop: "1px solid var(--border)" }}
        >
          {counts.chars} caracteres · {counts.words} palabras · {counts.lines} líneas
        </p>
      </div>

      <section
        aria-label="Cambios de formato de un toque"
        className="mt-3 rounded-3xl p-3"
        style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
      >
        <h2 className="text-sm font-extrabold" style={{ color: "var(--dim)" }}>
          CAMBIOS DE UN TOQUE
        </h2>
        <div className="mt-2.5 flex flex-col gap-3">
          {transformGroup("Texto", TEXT_TRANSFORMS)}
          {transformGroup("Líneas", LINE_TRANSFORMS)}
        </div>
        <div className="mt-3 flex gap-2" style={{ borderTop: "1px solid var(--border)", paddingTop: "0.75rem" }}>
          <button
            type="button"
            onClick={restoreOriginal}
            disabled={past.length === 0}
            className="flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3 py-2 text-[13px] font-bold disabled:opacity-40"
            style={{ background: "color-mix(in srgb, var(--accent) 16%, transparent)", color: "var(--accent)" }}
          >
            <RotateCcw size={15} aria-hidden /> Restaurar original
          </button>
          <button
            type="button"
            onClick={undoLast}
            disabled={past.length === 0}
            className="flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3 py-2 text-[13px] font-bold disabled:opacity-40"
            style={ghostBtn}
          >
            <Undo2 size={15} aria-hidden /> Deshacer
          </button>
        </div>
      </section>

      <section className="mt-3 rounded-3xl p-3" style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
        <h2 className="flex items-center gap-2 text-sm font-extrabold">
          <Search size={15} aria-hidden /> Buscar y reemplazar
        </h2>
        <div className="mt-3 flex flex-wrap gap-2">
          <label className="sr-only" htmlFor="tray-find">Buscar</label>
          <input id="tray-find" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Buscar" className="min-w-32 flex-1 rounded-full px-4 py-2 text-sm" style={inputStyle} />
          <label className="sr-only" htmlFor="tray-replace">Reemplazar por</label>
          <input id="tray-replace" value={replace} onChange={(e) => setReplace(e.target.value)} placeholder="Reemplazar por" className="min-w-32 flex-1 rounded-full px-4 py-2 text-sm" style={inputStyle} />
          <button type="button" onClick={doReplace} className="flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-bold" style={ghostBtn}>
            <Replace size={15} aria-hidden /> Reemplazar todo
          </button>
        </div>
        {notice ? (
          <p className="mt-2 text-sm font-semibold" style={{ color: "var(--sage)" }}>
            {notice}
          </p>
        ) : null}
      </section>

      <section
        aria-label="Acciones de la bandeja"
        className="mt-3 rounded-3xl p-3"
        style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
      >
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => void copyResult()} disabled={!text} className="flex items-center gap-1.5 rounded-full px-5 py-2.5 font-bold text-white disabled:opacity-40" style={primaryBtn}>
            <ClipboardCopy size={17} aria-hidden /> {copied ? "Copiado" : "Copiar resultado"}
          </button>
          <button type="button" onClick={() => setWheelOpen(true)} disabled={!text} className="rounded-full px-5 py-2.5 font-bold disabled:opacity-40" style={ghostBtn}>
            Abrir la rueda
          </button>
          <button
            type="button"
            onClick={() => setConfirmClear(true)}
            disabled={!text}
            className="flex items-center gap-1.5 rounded-full px-5 py-2.5 font-bold disabled:opacity-40"
            style={{ background: "color-mix(in srgb, var(--danger) 14%, transparent)", color: "var(--danger)" }}
          >
            <Trash2 size={16} aria-hidden /> Borrar todo
          </button>
        </div>
        <div style={{ borderTop: "1px solid var(--border)", marginTop: "0.75rem" }}>
          <Toggle
            label="Borrar sola al copiar el resultado"
            hint="Al copiar, la bandeja se vacía y el texto no queda guardado."
            checked={autoDelete}
            onChange={setAutoDelete}
          />
        </div>
      </section>

      {confirmClear ? (
        <Confirm
          title="Borrar todo el texto"
          message="La bandeja se vaciará por completo. Es desechable: no hay papelera para esto."
          confirmLabel="Borrar todo"
          icon={<Trash2 size={20} aria-hidden />}
          onCancel={() => setConfirmClear(false)}
          onConfirm={() => {
            clearAll();
            setConfirmClear(false);
          }}
        />
      ) : null}

      {wheelOpen ? (
        <Wheel
          title={firstLine}
          subtitle="Bandeja desechable"
          options={NOTE_WHEEL_OPTIONS}
          onClose={() => setWheelOpen(false)}
          onSelect={(key) => {
            void downloadSourceAs({ title: firstLine, body: text }, key);
            setWheelOpen(false);
          }}
        />
      ) : null}
    </div>
  );
}
