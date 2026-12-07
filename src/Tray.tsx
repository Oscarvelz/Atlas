import { useMemo, useState } from "react";
import { ClipboardCopy, Eraser, Replace, Search } from "lucide-react";
import { Confirm, Toggle, ghostBtn, inputStyle, primaryBtn } from "./ui";
import { Wheel } from "./Wheel";
import { NOTE_WHEEL_OPTIONS, downloadSourceAs } from "./convert";

function toTitleCase(text: string): string {
  return text.toLowerCase().replace(/(^|\s|[¿¡"«(])(\p{L})/gu, (_m, pre: string, ch: string) => pre + ch.toUpperCase());
}

function removeAccents(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "");
}

const TRANSFORMS: { key: string; label: string; apply: (t: string) => string }[] = [
  { key: "upper", label: "MAYÚSCULAS", apply: (t) => t.toUpperCase() },
  { key: "lower", label: "minúsculas", apply: (t) => t.toLowerCase() },
  { key: "title", label: "Tipo Título", apply: toTitleCase },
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
  {
    key: "empty",
    label: "Quitar líneas vacías",
    apply: (t) => t.split("\n").filter((l) => l.trim() !== "").join("\n"),
  },
  {
    key: "dupes",
    label: "Quitar líneas repetidas",
    apply: (t) => [...new Set(t.split("\n"))].join("\n"),
  },
  {
    key: "sort",
    label: "Ordenar líneas A–Z",
    apply: (t) => t.split("\n").slice().sort((a, b) => a.localeCompare(b, "es")).join("\n"),
  },
  {
    key: "number",
    label: "Numerar líneas",
    apply: (t) => t.split("\n").map((l, i) => `${i + 1}. ${l}`).join("\n"),
  },
];

const TRAY_KEY = "atlas.tray";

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
  const setText = (v: string) => {
    setTextState(v);
    try {
      sessionStorage.setItem(TRAY_KEY, v);
    } catch {
      // Sin almacenamiento de sesión: la bandeja vive solo en pantalla.
    }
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
        setText("");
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
    setText(parts.join(replace));
    setNotice(`Se reemplazaron ${parts.length - 1} apariciones.`);
  };

  const firstLine = text.split("\n").find((l) => l.trim())?.trim().slice(0, 60) ?? "Texto desechable";

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-28">
      <header className="pt-5">
        <h1 className="flex items-center gap-2 text-2xl font-extrabold">
          <Eraser size={24} aria-hidden style={{ color: "var(--accent)" }} /> Bandeja desechable
        </h1>
        <p className="mt-1 text-sm" style={{ color: "var(--dim)" }}>
          Solo para formato: pega un texto, límpialo con un toque, conviértelo con la rueda y cópialo fuera.
          Nada de aquí entra en tus bundles.
        </p>
      </header>

      <label className="sr-only" htmlFor="tray-text">Texto desechable</label>
      <textarea
        id="tray-text"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Pega o escribe el texto aquí…"
        className="md-body mt-4 min-h-[30vh] w-full rounded-3xl p-4 outline-none"
        style={{ background: "var(--surface)", border: "1px solid var(--border)", color: "var(--text)" }}
      />
      <p className="mt-2 text-right text-xs font-bold" style={{ color: "var(--dim)" }}>
        {counts.chars} caracteres · {counts.words} palabras · {counts.lines} líneas
      </p>

      <section aria-label="Cambios de formato de un toque" className="mt-3">
        <h2 className="text-sm font-extrabold" style={{ color: "var(--dim)" }}>
          CAMBIOS DE UN TOQUE
        </h2>
        <div className="mt-2 flex flex-wrap gap-2">
          {TRANSFORMS.map((t) => (
            <button
              key={t.key}
              type="button"
              disabled={!text}
              onClick={() => setText(t.apply(text))}
              className="rounded-full px-3.5 py-2 text-sm font-bold disabled:opacity-40"
              style={ghostBtn}
            >
              {t.label}
            </button>
          ))}
        </div>
      </section>

      <section className="mt-5 rounded-3xl p-4" style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
        <h2 className="flex items-center gap-2 text-sm font-extrabold">
          <Search size={15} aria-hidden /> Buscar y reemplazar
        </h2>
        <div className="mt-3 flex flex-wrap gap-2">
          <label className="sr-only" htmlFor="tray-find">Buscar</label>
          <input id="tray-find" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Buscar…" className="min-w-32 flex-1 rounded-full px-4 py-2 text-sm" style={inputStyle} />
          <label className="sr-only" htmlFor="tray-replace">Reemplazar por</label>
          <input id="tray-replace" value={replace} onChange={(e) => setReplace(e.target.value)} placeholder="Reemplazar por…" className="min-w-32 flex-1 rounded-full px-4 py-2 text-sm" style={inputStyle} />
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

      <div className="mt-5 flex flex-wrap gap-2">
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
          className="rounded-full px-5 py-2.5 font-bold disabled:opacity-40"
          style={{ color: "var(--danger)" }}
        >
          Borrar todo
        </button>
      </div>
      <Toggle
        label="Borrar sola al copiar el resultado"
        hint="Al copiar, la bandeja se vacía y el texto no queda guardado."
        checked={autoDelete}
        onChange={setAutoDelete}
      />

      {confirmClear ? (
        <Confirm
          title="Borrar todo el texto"
          message="La bandeja se vaciará por completo. Es desechable: no hay papelera para esto."
          confirmLabel="Borrar todo"
          onCancel={() => setConfirmClear(false)}
          onConfirm={() => {
            setText("");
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
