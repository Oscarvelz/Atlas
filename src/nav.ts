import { useEffect, useRef, useState } from "react";

// Navegación por historial: cada pantalla tiene su dirección y cada ventana
// abierta ocupa un paso. Así «atrás» (del navegador o del teléfono) cierra lo
// último que se abrió, en vez de cerrar la app.

export type Screen =
  | { name: "home" }
  | { name: "bundle"; bundleId: number }
  | { name: "note"; bundleId: number; noteId: number }
  | { name: "bandeja" }
  | { name: "avisos" }
  | { name: "ajustes" }
  | { name: "papelera" }
  | { name: "archivos" };

export function toHash(s: Screen): string {
  switch (s.name) {
    case "home": return "#/";
    case "bundle": return `#/bundle/${s.bundleId}`;
    case "note": return `#/bundle/${s.bundleId}/nota/${s.noteId}`;
    case "papelera": case "archivos": return `#/ajustes/${s.name}`;
    default: return `#/${s.name}`;
  }
}

export function fromHash(hash: string): Screen {
  const note = /^#\/bundle\/(\d+)\/nota\/(\d+)$/.exec(hash);
  if (note) return { name: "note", bundleId: Number(note[1]), noteId: Number(note[2]) };
  const bundle = /^#\/bundle\/(\d+)$/.exec(hash);
  if (bundle) return { name: "bundle", bundleId: Number(bundle[1]) };
  if (hash === "#/ajustes/papelera") return { name: "papelera" };
  if (hash === "#/ajustes/archivos") return { name: "archivos" };
  if (hash === "#/bandeja" || hash === "#/avisos" || hash === "#/ajustes") {
    return { name: hash.slice(2) as "bandeja" | "avisos" | "ajustes" };
  }
  return { name: "home" };
}

export function parentOf(s: Screen): Screen | null {
  if (s.name === "home") return null;
  if (s.name === "note") return { name: "bundle", bundleId: s.bundleId };
  if (s.name === "papelera" || s.name === "archivos") return { name: "ajustes" };
  return { name: "home" };
}

interface Overlay { close: () => void }
interface Entry { atlasPrev?: string | null; atlasOverlay?: boolean }

let current: Screen = fromHash(window.location.hash);
const listeners = new Set<(s: Screen) => void>();
const notify = (s: Screen) => listeners.forEach((l) => l(s));
/** Con paneles, pasar de una nota a otra de al lado no apila pasos de «atrás». */
let beside = false;
export const setBeside = (v: boolean) => { beside = v; };
const overlays: Overlay[] = [];
/** Pasos del historial de ventanas que ya se cerraron con su propio botón. */
let stale = 0;
/** Un retroceso pedido por Atlas: al llegar se ejecuta lo que faltaba. */
let arriving: (() => void) | null = null;

const state = (): Entry => (window.history.state ?? {}) as Entry;

function show(s: Screen): void {
  const changed = toHash(s) !== toHash(current);
  current = s;
  notify(s);
  if (changed) window.scrollTo(0, 0);
}

export function go(s: Screen): void {
  const hash = toHash(s);
  if (hash === toHash(current)) return show(s);
  const swap = beside && ((current.name === "note" && s.name === "note" && current.bundleId === s.bundleId) || (current.name === "bundle" && s.name === "bundle"));
  const from = toHash(current);
  rewind(0, () => {
    if (swap) window.history.replaceState({ atlasPrev: state().atlasPrev ?? null } satisfies Entry, "", hash);
    else window.history.pushState({ atlasPrev: from } satisfies Entry, "", hash);
  });
  show(s);
}

/** Retrocede los pasos pedidos más los de las ventanas, abiertas o cerradas. */
function rewind(steps: number, then: () => void): void {
  const total = steps + stale + overlays.length;
  stale = 0;
  overlays.length = 0;
  if (total === 0) return then();
  arriving = then;
  window.history.go(-total);
}

/** La flecha de volver: retrocede si el paso anterior es el de arriba. */
export function up(): void {
  const parent = parentOf(current);
  if (!parent) return;
  const direct = state().atlasPrev === toHash(parent);
  rewind(direct ? 1 : 0, () => {
    if (!direct || window.location.hash !== toHash(parent)) {
      window.history.replaceState({ atlasPrev: null } satisfies Entry, "", toHash(parent));
    }
  });
  show(parent);
}

window.addEventListener("popstate", () => {
  if (arriving) {
    const then = arriving;
    arriving = null;
    return then();
  }
  const next = fromHash(window.location.hash);
  if (overlays.length > 0) {
    if (toHash(next) === toHash(current)) {
      overlays.pop()?.close();
      return;
    }
    // Llegó otra dirección (un acceso directo) con una ventana abierta.
    for (const o of overlays.splice(0).reverse()) o.close();
  }
  if (toHash(next) === toHash(current) && stale > 0) {
    // Paso vacío de una ventana ya cerrada: se salta.
    stale--;
    window.history.back();
    return;
  }
  stale = 0;
  show(next);
});

window.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || e.defaultPrevented) return;
  overlays[overlays.length - 1]?.close();
});

// Lo llama la cáscara de Android al tocar «atrás».
interface Native {
  atRoot?: (msg: string) => void;
  setChrome?: (hex: string) => void;
  version?: () => string;
  caps?: () => string;
  status?: () => string;
  setReminders?: (json: string) => void;
  setWidgets?: (json: string) => void;
  takeActions?: () => string;
  ask?: (what: string) => void;
  setLock?: (on: boolean) => void;
  pin?: (json: string) => boolean;
  pinWidget?: () => boolean;
  share?: (title: string, text: string) => void;
  takeShared?: () => string;
  readShared?: (id: string, at: number, size: number) => string;
  dropShared?: () => void;
  fileStart?: (name: string, mime: string, use: string) => string;
  fileChunk?: (id: string, base64: string) => boolean;
  fileEnd?: (id: string) => boolean;
  linkInfo?: (id: string, url: string) => void;
}
const w = window as unknown as {
  AtlasBack?: () => string;
  AtlasOpen?: (hash: string) => void;
  AtlasNative?: Native;
};
// Un acceso directo, un widget o un aviso del teléfono abren su pantalla.
w.AtlasOpen = (hash) => {
  if (openers.some((f) => f(hash))) return;
  go(fromHash(hash));
};
const openers: ((hash: string) => boolean)[] = [];
/** Direcciones que hacen algo además de abrir una pantalla («nota nueva en…»). */
export function onOpen(f: (hash: string) => boolean): () => void {
  openers.push(f);
  return () => void openers.splice(openers.indexOf(f), 1);
}
w.AtlasBack = () => {
  const top = overlays[overlays.length - 1];
  if (top) {
    top.close();
    return "ok";
  }
  if (current.name !== "home") {
    up();
    return "ok";
  }
  if (!w.AtlasNative?.atRoot) return "none";
  w.AtlasNative.atRoot("");
  return "ok";
};
export const native = () => w.AtlasNative;

export function useScreen(): Screen {
  const [screen, setScreen] = useState<Screen>(current);
  useEffect(() => {
    listeners.add(setScreen);
    setScreen(current);
    return () => void listeners.delete(setScreen);
  }, []);
  return screen;
}

/** Una ventana abierta: «atrás» y Escape la cierran. */
export function useOverlay(onClose: () => void): void {
  const ref = useRef(onClose);
  ref.current = onClose;
  useEffect(() => {
    const o: Overlay = { close: () => ref.current() };
    overlays.push(o);
    if (stale > 0) stale--;
    else window.history.pushState({ ...state(), atlasOverlay: true } satisfies Entry, "");
    return () => {
      const i = overlays.indexOf(o);
      if (i < 0) return;
      overlays.splice(i, 1);
      stale++;
    };
  }, []);
}
