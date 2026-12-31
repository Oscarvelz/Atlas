import { useMemo, useState } from "react";
import { ClipboardCopy, Disc3, Replace, RotateCcw, Trash2, Undo2 } from "lucide-react";
import { traySource } from "./convert";
import { plural } from "./lib";
import { Confirm, Toggle, useSay } from "./ui";
import { Wheel } from "./Wheel";

const lines = (f: (l: string[]) => string[]) => (t: string) => f(t.split("\n")).join("\n");

/** Quita tildes y diéresis; la ñ es otra letra y se queda. */
function removeAccents(text: string): string {
  return text
    .normalize("NFC")
    .replace(/[ñÑ]/g, (c) => (c === "ñ" ? "\u0001" : "\u0002"))
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\u0001/g, "ñ")
    .replace(/\u0002/g, "Ñ");
}

type Transform = { label: string; apply: (t: string) => string };
const TEXT: Transform[] = [
  { label: "MAYÚSCULAS", apply: (t) => t.toUpperCase() },
  { label: "minúsculas", apply: (t) => t.toLowerCase() },
  { label: "Tipo Título", apply: (t) => t.toLowerCase().replace(/(^|\s|[¿¡"«(])(\p{L})/gu, (_m, p: string, c: string) => p + c.toUpperCase()) },
  { label: "Tipo frase", apply: (t) => t.toLowerCase().replace(/(^|[.!?…]\s+)([¿¡"«(\s]*)(\p{L})/gmu, (_m, p: string, q: string, c: string) => p + q + c.toUpperCase()) },
  { label: "Quitar acentos", apply: removeAccents },
  { label: "Limpiar espacios", apply: (t) => lines((l) => l.map((x) => x.replace(/[ \t\u00a0]+/g, " ").trim()))(t).replace(/\n{3,}/g, "\n\n").trim() },
];
const LINES: Transform[] = [
  { label: "Quitar vacías", apply: lines((l) => l.filter((x) => x.trim() !== "")) },
  { label: "Quitar repetidas", apply: lines((l) => [...new Set(l)]) },
  { label: "Ordenar A–Z", apply: lines((l) => l.slice().sort((a, b) => a.localeCompare(b, "es"))) },
  { label: "Numerar", apply: lines((l) => { let n = 0; return l.map((x) => (x.trim() ? `${++n}. ${x}` : x)); }) },
];

// La bandeja es desechable, pero no tanto como para perder el texto al cambiar
// de pestaña: vive en la sesión (sessionStorage) y muere con ella.
function useSession<T>(key: string, initial: T): [T, (v: T) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = sessionStorage.getItem(key);
      if (raw == null) return initial;
      return typeof initial === "string" ? (raw as T) : (JSON.parse(raw) as T);
    } catch {
      return initial;
    }
  });
  return [
    value,
    (v: T) => {
      setValue(v);
      try {
        sessionStorage.setItem(key, typeof v === "string" ? v : JSON.stringify(v));
      } catch {
        // Sin almacenamiento de sesión: vive solo en pantalla.
      }
    },
  ];
}

export function Tray() {
  const [text, setText] = useSession("atlas.tray", "");
  const [past, setPast] = useSession<string[]>("atlas.tray.past", []);
  const [autoDelete, setAutoDelete] = useSession("atlas.tray.auto", false);
  const [find, setFind] = useState("");
  const [replace, setReplace] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);
  const [wheelOpen, setWheelOpen] = useState(false);
  const say = useSay();

  // Cada cambio de un toque o reemplazo guarda el texto anterior: así
  // «Volver al original» regresa al texto tal como llegó a la bandeja.
  const change = (next: string, done: string) => {
    if (next === text) return say("El texto ya estaba así.");
    setPast([...past, text].slice(-50));
    setText(next);
    if (done) say(done);
  };
  const clear = () => {
    setText("");
    setPast([]);
  };
  const counts = useMemo(() => {
    const words = text.trim() ? text.trim().split(/\s+/).length : 0;
    return `${plural([...text].length, "letra")} · ${plural(words, "palabra")} · ${plural(text ? text.split("\n").length : 0, "renglón", "renglones")}`;
  }, [text]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      if (autoDelete) clear();
      say(autoDelete ? "Copiado, y la bandeja quedó vacía." : "Copiado.");
    } catch {
      say("No se pudo copiar solo. Selecciona el texto y cópialo a mano.");
    }
  };
  const doReplace = () => {
    if (!find) return say("Escribe primero qué texto buscar.");
    const n = text.split(find).length - 1;
    if (n === 0) return say(`«${find}» no está en el texto.`);
    change(text.split(find).join(replace), `${plural(n, "cambio")} de «${find}».`);
  };

  const group = (title: string, items: Transform[]) => (
    <div>
      <h3 className="label dim">{title}</h3>
      <div className="grid grid-cols-2 gap-2 @[40rem]:grid-cols-3">
        {items.map((t) => (
          <button key={t.label} type="button" disabled={!text} onClick={() => change(t.apply(text), "")} className="btn btn-sm">{t.label}</button>
        ))}
      </div>
    </div>
  );

  return (
    <main className="page page-wide">
      <h1 className="title pt-4">Bandeja desechable</h1>
      <p className="small dim mt-1">Pega un texto, arréglalo y llévatelo. Nada de aquí entra en tus bundles.</p>

      <div className="tray-cols"><div className="tray-text">
      <div className="card mt-3.5 overflow-hidden">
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
          className="tray-area bare md-body block resize-y p-3.5"
        />
        <div className="flex items-center gap-1 border-t py-1 pl-3.5 pr-1" style={{ borderColor: "var(--border)" }}>
          <span className="tiny dim flex-1 font-semibold">{counts}</span>
          <button type="button" aria-label="Deshacer el último cambio" title="Deshacer el último cambio" onClick={() => { setText(past[past.length - 1]!); setPast(past.slice(0, -1)); }} disabled={past.length === 0} className="icon-btn"><Undo2 size={19} aria-hidden /></button>
          <button type="button" aria-label="Volver al original" title="Volver al original" onClick={() => { setText(past[0]!); setPast([]); say("El texto volvió a como llegó."); }} disabled={past.length === 0} className="icon-btn"><RotateCcw size={18} aria-hidden /></button>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2">
        <button type="button" onClick={() => void copy()} disabled={!text} className="btn btn-main"><ClipboardCopy size={18} aria-hidden /> Copiar</button>
        <button type="button" onClick={() => setWheelOpen(true)} disabled={!text} className="btn"><Disc3 size={18} aria-hidden /> Abrir la rueda</button>
      </div>

      </div><div>
      <section className="card mt-4 space-y-4 p-3.5" aria-label="Cambios de un toque">
        {group("Texto", TEXT)}
        {group("Renglones", LINES)}
      </section>

      <section className="card mt-3 p-3.5">
        <h2 className="section mb-2.5">Buscar y reemplazar</h2>
        <div className="grid grid-cols-2 gap-2">
          <input aria-label="Buscar" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Buscar" className="field" />
          <input aria-label="Reemplazar por" value={replace} onChange={(e) => setReplace(e.target.value)} placeholder="Poner en su lugar" className="field" />
          <button type="button" onClick={doReplace} disabled={!text} className="btn col-span-2"><Replace size={18} aria-hidden /> Reemplazar todo</button>
        </div>
      </section>

      <section className="card mt-3 px-3.5 pb-3.5 pt-1.5">
        <Toggle label="Borrar sola al copiar" hint="Al copiar, la bandeja se vacía." checked={autoDelete} onChange={setAutoDelete} />
        <button type="button" onClick={() => setConfirmClear(true)} disabled={!text} className="btn btn-danger mt-2 w-full"><Trash2 size={18} aria-hidden /> Borrar todo</button>
      </section>
      </div></div>

      {confirmClear ? (
        <Confirm title="Borrar todo el texto" message="La bandeja queda vacía. Aquí no hay papelera." confirmLabel="Borrar todo" onCancel={() => setConfirmClear(false)} onConfirm={() => { clear(); setConfirmClear(false); }} />
      ) : null}
      {wheelOpen ? <Wheel title="Texto de la bandeja" source={() => traySource(text)} onClose={() => setWheelOpen(false)} /> : null}
    </main>
  );
}
