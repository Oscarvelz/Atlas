import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { FolderInput, LayoutGrid, Search } from "lucide-react";
import { api } from "./api";
import { noteName, plural, type Bundle, type Group, type Note, type State } from "./lib";
import { go, useScreen, type Screen } from "./nav";
import { Over } from "./Over";
import { BundleIconView, tagStyle, useMut, useSay } from "./ui";

// Pantallas grandes: la lista de bundles, las notas y la nota abierta se ven a
// la vez. Cuántos paneles caben depende del ancho de la ventana, no del aparato:
// una ventana estrecha de la tableta se comporta como un teléfono.

/** 0, una sola columna; 1, notas y nota; 2, también los bundles; 3, además con el tablero. */
export type Panes = 0 | 1 | 2 | 3;
const measure = (): Panes => {
  const w = window.innerWidth;
  // Un teléfono acostado es ancho pero muy bajo: sigue siendo un teléfono.
  if (w < 840 || Math.min(window.screen.width, window.screen.height) < 600) return 0;
  return w >= 1700 ? 3 : w >= 1400 ? 2 : 1;
};
let now = measure();
export const panes = () => now;
const onResize = (l: () => void) => {
  const f = () => { now = measure(); l(); };
  window.addEventListener("resize", f);
  return () => window.removeEventListener("resize", f);
};
export const usePanes = (): Panes => useSyncExternalStore(onResize, () => now);
const railNow = () => now > 0 || window.innerWidth >= 960;
export const useRail = (): boolean => useSyncExternalStore(onResize, railNow);

/** Lo que se desplaza con un elemento: su panel, o la página entera. */
export function scrollerOf(el: Element): Element {
  const p = el.closest(".sheet-body, .pane");
  return p && getComputedStyle(p).overflowY === "auto" ? p : (document.scrollingElement ?? document.documentElement);
}

// ---------- Llevar notas a otro bundle arrastrando ----------

interface Carry { notes: Note[]; x: number; y: number; over: number | null }
let carry: Carry | null = null;
const carriers = new Set<() => void>();
const setCarry = (c: Carry | null) => { carry = c; carriers.forEach((l) => l()); };
const useCarry = () => useSyncExternalStore((l) => { carriers.add(l); return () => carriers.delete(l); }, () => carry);
const bundleAt = (x: number, y: number) => {
  const id = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-bundle]")?.dataset.bundle;
  return id ? Number(id) : null;
};
let drop: (notes: Note[], bundleId: number) => void = () => {};

/** Sigue al puntero hasta que suelta. Vale para ratón, dedo y lápiz. */
export function startCarry(notes: Note[], x: number, y: number): void {
  if (carry || now === 0) return;
  setCarry({ notes, x, y, over: null });
  const move = (e: PointerEvent) => setCarry({ notes, x: e.clientX, y: e.clientY, over: bundleAt(e.clientX, e.clientY) });
  const end = (e: PointerEvent) => {
    const to = e.type === "pointerup" ? bundleAt(e.clientX, e.clientY) : null;
    stop();
    if (to != null) drop(notes, to);
  };
  const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); stop(); } };
  const stop = () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", end);
    window.removeEventListener("pointercancel", end);
    window.removeEventListener("keydown", key, true);
    setCarry(null);
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", end);
  window.addEventListener("pointercancel", end);
  window.addEventListener("keydown", key, true);
}
export const carrying = () => carry != null;

/** Lo que se ve al arrastrar, y el sitio donde soltar si los bundles no están a la vista. */
export function CarryLayer({ state, side }: { state: State; side: boolean }) {
  const c = useCarry();
  const send = useMut(api.sendNotes);
  const say = useSay();
  const screen = useRef<Screen>({ name: "home" });
  screen.current = useScreen();
  drop = (notes, bundleId) => {
    const moved = notes.filter((n) => n.bundleId !== bundleId);
    const to = state.bundles.find((b) => b.id === bundleId);
    if (!to) return;
    if (moved.length === 0) return say(`Ya está en «${to.name}».`);
    const s = screen.current;
    // Si la nota abierta es la que se muda, sigue abierta en su casa nueva.
    const follow = s.name === "note" && moved.some((n) => n.id === s.noteId) ? s.noteId : null;
    send.mutate({ ids: moved.map((n) => n.id), bundleId, tagIds: to.defaultTagIds, copy: false }, {
      onSuccess: () => {
        say(`${plural(moved.length, "nota")} en «${to.name}».`, { undo: true });
        if (follow != null) go({ name: "note", bundleId, noteId: follow });
      },
    });
  };
  if (!c) return null;
  return (
    <Over>
      {side ? null : <div className="side side-float"><SideList state={state} openId={null} over={c.over} /></div>}
      <div className="carry" style={{ left: c.x, top: c.y }} aria-hidden>
        <FolderInput size={17} /> <span>{c.notes.length === 1 ? noteName(c.notes[0]!) : plural(c.notes.length, "nota")}</span>
      </div>
    </Over>
  );
}

// ---------- Panel de bundles ----------

function SideList({ state, openId, over }: { state: State; openId: number | null; over: number | null }) {
  const count = (id: number) => state.notes.filter((n) => n.bundleId === id && !n.trashed && !n.archived).length;
  const open = state.bundles.filter((b) => !b.archived);
  const known = new Set(state.groups.map((g) => g.id));
  const row = (b: Bundle) => (
    <button key={b.id} type="button" data-bundle={b.id} aria-current={openId === b.id ? "true" : undefined} aria-label={`Ir al bundle ${b.name}`} onClick={() => go({ name: "bundle", bundleId: b.id })} className={`side-row ${over === b.id ? "side-over" : ""}`} style={tagStyle(b.color)}>
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg" style={{ background: "var(--t)", color: "var(--t-ink)" }}><BundleIconView name={b.icon} size={17} /></span>
      <span className="min-w-0 flex-1 truncate" title={b.name}>{b.name}</span>
      <span className="tiny dim tabular-nums">{count(b.id)}</span>
    </button>
  );
  const group = (g: Group, depth: number): ReactNode => {
    const kids = state.groups.filter((x) => x.parentId === g.id);
    const mine = open.filter((b) => b.groupId === g.id);
    if (mine.length === 0 && kids.length === 0) return null;
    return (
      <div key={g.id} className={depth ? "ml-3" : "mt-3"}>
        <p className="tiny dim truncate px-2 py-1 font-extrabold">{g.name}</p>
        {mine.map(row)}
        {depth === 0 ? kids.map((k) => group(k, 1)) : null}
      </div>
    );
  };
  return (
    <>
      {state.groups.filter((g) => g.parentId == null || !known.has(g.parentId)).map((g) => group(g, 0))}
      <div className="mt-3">{open.filter((b) => b.groupId == null || !known.has(b.groupId)).map(row)}</div>
    </>
  );
}

export function Side({ state, openId }: { state: State; openId: number }) {
  const c = useCarry();
  return (
    <>
      <div className="flex items-center gap-1 pb-1 pl-2 pt-3">
        <button type="button" onClick={() => go({ name: "home" })} className="section flex min-h-11 flex-1 items-center gap-2 text-left"><LayoutGrid size={18} aria-hidden className="dim" /> Bundles</button>
        <button type="button" aria-label="Buscar en todo Atlas" title="Buscar en todo (Ctrl+K)" onClick={searchAll} className="icon-btn"><Search size={19} aria-hidden /></button>
      </div>
      <SideList state={state} openId={openId} over={c?.over ?? null} />
    </>
  );
}

export function searchAll(): void {
  go({ name: "home" });
  setTimeout(() => document.querySelector<HTMLInputElement>("#global-search")?.focus(), 80);
}

// ---------- Separador ----------

export const LIST_MIN = 300, LIST_MAX = 620;
/** Reparte el ancho entre las notas y la nota abierta: arrastrando o con las flechas. */
export function Divider({ width, onChange, onDone }: { width: number; onChange: (w: number) => void; onDone: (w: number) => void }) {
  const from = useRef<{ x: number; w: number } | null>(null);
  const last = useRef(width);
  last.current = width;
  const fit = (w: number) => Math.round(Math.min(LIST_MAX, Math.max(LIST_MIN, w)));
  return (
    <div
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label="Ancho de la lista de notas"
      aria-valuemin={LIST_MIN}
      aria-valuemax={LIST_MAX}
      aria-valuenow={width}
      title="Arrastra para repartir el espacio"
      className="divider"
      onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); from.current = { x: e.clientX, w: width }; }}
      onPointerMove={(e) => { if (from.current) onChange(fit(from.current.w + e.clientX - from.current.x)); }}
      onPointerUp={() => { if (from.current) onDone(last.current); from.current = null; }}
      onPointerCancel={() => { from.current = null; }}
      onKeyDown={(e) => {
        const d = e.key === "ArrowLeft" ? -24 : e.key === "ArrowRight" ? 24 : 0;
        if (!d) return;
        e.preventDefault();
        onChange(fit(width + d));
        onDone(fit(width + d));
      }}
    />
  );
}

// ---------- Teclado ----------

const TABS = ["home", "bandeja", "avisos", "ajustes"] as const;
/** Atajos de toda la app. Los de escribir están en el editor. */
export function useKeys(state: State): void {
  const createNote = useMut(api.createNote);
  const say = useSay();
  const screen = useScreen();
  const live = useRef({ state, screen });
  live.current = { state, screen };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || document.querySelector('[aria-modal="true"]')) return;
      const { screen: s } = live.current;
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k") { e.preventDefault(); return searchAll(); }
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const tab = TABS[Number(/^Digit([1-4])$/.exec(e.code)?.[1] ?? 0) - 1];
      if (tab) { e.preventDefault(); return go({ name: tab }); }
      if (e.code === "KeyN") {
        e.preventDefault();
        if (!("bundleId" in s)) return say("Abre un bundle y ahí nace la nota nueva.");
        return createNote.mutate({ bundleId: s.bundleId }, { onSuccess: (r) => go({ name: "note", bundleId: s.bundleId, noteId: r.id }) });
      }
      if (e.key === "ArrowUp" || e.key === "ArrowDown") {
        const rows = [...document.querySelectorAll<HTMLElement>("[data-note]")];
        if (rows.length === 0) return;
        e.preventDefault();
        const at = s.name === "note" ? rows.findIndex((r) => r.dataset.note === String(s.noteId)) : -1;
        const next = rows[at < 0 ? 0 : at + (e.key === "ArrowDown" ? 1 : -1)];
        if (!next || !("bundleId" in s)) return;
        next.scrollIntoView({ block: "nearest" });
        go({ name: "note", bundleId: s.bundleId, noteId: Number(next.dataset.note) });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [createNote, say]);
}

/** Soltar archivos del sistema o de otra ventana encima de un panel. */
export function useFileDrop(onFiles: (files: File[]) => void) {
  const [over, setOver] = useState(false);
  const has = (e: React.DragEvent) => e.dataTransfer.types.includes("Files");
  return {
    over,
    handlers: {
      onDragOver: (e: React.DragEvent) => { if (has(e)) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; if (!over) setOver(true); } },
      onDragLeave: (e: React.DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); },
      onDrop: (e: React.DragEvent) => {
        if (!has(e)) return;
        e.preventDefault();
        setOver(false);
        const files = [...e.dataTransfer.files];
        if (files.length > 0) onFiles(files);
      },
    },
  };
}
