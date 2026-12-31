import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, Eraser, Layers, Settings, TriangleAlert } from "lucide-react";
import { api, dailyCopy, moveFilesOut, pack, remindersOf, storage } from "./api";
import { FilesPage, SaveSheet } from "./Attach";
import { download, isOverdue, noteName, type State } from "./lib";
import { Home } from "./Home";
import { BundleView } from "./BundleView";
import { NoteEditor } from "./NoteEditor";
import { Tray } from "./Tray";
import { RemindersPage, SettingsPage, TrashPage, exportEverything, phoneNotes } from "./Pages";
import { go, native, onOpen, up, useScreen, type Screen } from "./nav";
import { tellPhone } from "./phone";
import { can, sendFile, shellStatus, takeIncoming, type Incoming } from "./shell";
import { ToastHost, useSay } from "./ui";

type Tone = "claro" | "oscuro" | "oled";

function useTone(theme: string, nightOled: boolean): Tone {
  const dark = useSyncExternalStore(
    (l) => {
      const mq = window.matchMedia("(prefers-color-scheme: dark)");
      mq.addEventListener("change", l);
      return () => mq.removeEventListener("change", l);
    },
    () => window.matchMedia("(prefers-color-scheme: dark)").matches,
  );
  if (theme === "claro" || theme === "oscuro" || theme === "oled") return theme;
  return dark ? (nightOled ? "oled" : "oscuro") : "claro";
}

/** Reloj de la app: un aviso vence aunque nadie toque nada. */
function useClock(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const t = setInterval(tick, 20_000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);
  return now;
}

function Missing({ text }: { text: string }) {
  return (
    <main className="page pt-16 text-center">
      <p className="section">{text}</p>
      <button type="button" onClick={() => go({ name: "home" })} className="btn btn-main mt-4">Ir a la portada</button>
    </main>
  );
}

function StorageNotices() {
  const st = useSyncExternalStore(storage.subscribe, storage.get);
  const say = useSay();
  if (st.saved && !st.rescued) return null;
  return (
    <div className="page" style={{ paddingBottom: 0, paddingTop: "0.75rem" }} role="alert">
      <div className="card flex gap-3 p-3.5" style={{ background: "var(--danger-soft)", color: "var(--danger)", borderColor: "transparent" }}>
        <TriangleAlert size={20} className="mt-0.5 shrink-0" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="small font-bold">
            {st.saved
              ? "Tus datos guardados no se pudieron leer. Hay una copia intacta aparte."
              : "Lo último no se pudo guardar: este dispositivo no tiene espacio. Sigue aquí mientras no cierres Atlas."}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {st.saved ? (
              <>
                <button type="button" className="btn btn-sm btn-danger-full" onClick={() => download("atlas-copia-ilegible.json", storage.rescueCopy() ?? "", "application/json")}>
                  Descargar la copia
                </button>
                <button type="button" className="btn btn-sm" onClick={() => storage.dropRescue()}>Ya no la necesito</button>
              </>
            ) : (
              <button type="button" className="btn btn-sm btn-danger-full" onClick={() => void exportEverything(say)}>
                Descargar un respaldo
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

interface PhoneAction { type: "hecha" | "posponer"; note: number; from: number; at: number }

/** Lo que pasó fuera de Atlas mientras no miraba: botones de los avisos y cosas compartidas. */
function useInbox(state: State): [Incoming | null, () => void] {
  const queryClient = useQueryClient();
  const say = useSay();
  const [incoming, setIncoming] = useState<Incoming | null>(null);
  const now = useRef(state);
  now.current = state;
  useEffect(() => {
    let busy = false;
    const look = async () => {
      if (busy || document.visibilityState === "hidden") return;
      busy = true;
      try {
        const got = await takeIncoming();
        if (got) setIncoming(got);
        const actions = can("avisos") ? (JSON.parse(native()?.takeActions?.() || "[]") as PhoneAction[]) : [];
        for (const a of actions) {
          const note = now.current.notes.find((n) => n.id === a.note);
          if (!note) continue;
          if (a.type === "hecha") await api.updateNote({ id: note.id, completed: true });
          else {
            // Posponer uno que se repite no mueve los siguientes.
            const all = remindersOf(note);
            const old = all.find((r) => r.at === a.from);
            const later = { at: a.at, repeat: "ninguna", days: [], level: old?.level ?? "normal" };
            await api.setReminders({ noteId: note.id, reminders: [...all.filter((r) => r !== old || r.repeat !== "ninguna"), later] });
          }
        }
        if (actions.length > 0) await queryClient.invalidateQueries({ queryKey: ["state"] });
      } catch {
        // Un mensaje ilegible del teléfono no detiene a Atlas.
      } finally {
        busy = false;
      }
    };
    void look();
    const w = window as unknown as { AtlasInbox?: () => void };
    w.AtlasInbox = () => void look();
    document.addEventListener("visibilitychange", look);
    return () => {
      delete w.AtlasInbox;
      document.removeEventListener("visibilitychange", look);
    };
  }, [queryClient, say]);
  return [incoming, () => setIncoming(null)];
}

const DAY = 86_400_000;
/** El respaldo que se guarda solo en Descargas/Atlas. */
async function autoBackup(settings: Record<string, string>): Promise<void> {
  const every = settings.autoBackup ?? "diario";
  const phone = shellStatus();
  if (!can("copias") || !phone || every === "no") return;
  if (Date.now() - phone.lastBackup < (every === "semanal" ? 7 : 1) * DAY - 3_600_000) return;
  const { data } = await api.exportAll({ phone: phoneNotes() });
  const { blob, ext } = await pack(data);
  const d = new Date();
  const day = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((x) => String(x).padStart(2, "0")).join("-");
  await sendFile(blob, `atlas-automatico-${day}.${ext === "json" ? "atlas.json" : "atlas.zip"}`, "copia");
}

/** Cuidado de los datos al abrir: fotos a su sitio, copia del día y respaldo. */
function useUpkeep(state: State): void {
  const queryClient = useQueryClient();
  const settings = useRef(state.settings);
  settings.current = state.settings;
  useEffect(() => {
    const care = async () => {
      if ((await moveFilesOut()).moved > 0) await queryClient.invalidateQueries({ queryKey: ["state"] });
      await dailyCopy();
      await autoBackup(settings.current);
    };
    const run = () => { if (document.visibilityState === "visible") void care().catch(() => {}); };
    const t = setTimeout(run, 1200);
    document.addEventListener("visibilitychange", run);
    return () => {
      clearTimeout(t);
      document.removeEventListener("visibilitychange", run);
    };
  }, [queryClient]);
  useEffect(() => {
    const t = setTimeout(() => void tellPhone(state), 350);
    return () => clearTimeout(t);
  }, [state]);
}

function Shell({ state }: { state: State }) {
  const screen = useScreen();
  const say = useSay();
  const now = useClock();
  const overdue = state.notes.filter((n) => isOverdue(n) && !n.trashed);
  const [incoming, dropIncoming] = useInbox(state);
  useUpkeep(state);

  // «#/nueva/3»: un acceso directo crea la nota y la abre.
  const queryClient = useQueryClient();
  const latest = useRef(state);
  latest.current = state;
  useEffect(() => {
    const open = (hash: string) => {
      const id = /^#\/nueva\/(\d+)$/.exec(hash)?.[1];
      if (!id) return false;
      const target = latest.current.bundles.find((b) => b.id === Number(id));
      if (!target) say("Ese bundle ya no existe.");
      else {
        void api.createNote({ bundleId: target.id }).then(async (r) => {
          await queryClient.invalidateQueries({ queryKey: ["state"] });
          go({ name: "bundle", bundleId: target.id });
          setTimeout(() => go({ name: "note", bundleId: target.id, noteId: r.id }), 60);
        });
      }
      return true;
    };
    const first = window.location.hash;
    if (/^#\/nueva\//.test(first)) {
      window.history.replaceState({ atlasPrev: null }, "", "#/");
      open(first);
    }
    return onOpen(open);
  }, [queryClient, say]);

  // Con la app abierta, un recordatorio que vence se anuncia solo.
  const seen = useRef<Set<string> | null>(null);
  useEffect(() => {
    const keys = overdue.map((n) => `${n.id}:${n.reminderAt}`);
    if (!seen.current) seen.current = new Set(keys);
    for (const n of overdue) {
      const key = `${n.id}:${n.reminderAt}`;
      if (seen.current.has(key)) continue;
      seen.current.add(key);
      // Una fecha puesta ya en el pasado no es un aviso que acaba de sonar.
      if ((n.reminderAt ?? 0) < now - 120_000) continue;
      // Con la app de Android avisa el teléfono; lo discreto solo cuenta en la barra.
      if (can("avisos") || n.reminderLevel === "silencioso") continue;
      if (n.reminderLevel === "alarma") navigator.vibrate?.([300, 150, 300]);
      say(`Aviso: ${noteName(n)}`, {
        sticky: n.reminderLevel === "alarma",
        action: { label: "Abrir", run: () => go({ name: "note", bundleId: n.bundleId, noteId: n.id }) },
      });
    }
  });

  const bundle = "bundleId" in screen ? state.bundles.find((b) => b.id === screen.bundleId) : undefined;
  let page: ReactNode;
  if (screen.name === "home") page = <Home state={state} />;
  else if (screen.name === "bandeja") page = <Tray />;
  else if (screen.name === "avisos") page = <RemindersPage state={state} />;
  else if (screen.name === "ajustes") page = <SettingsPage state={state} />;
  else if (screen.name === "archivos") page = <FilesPage state={state} />;
  else if (screen.name === "papelera") page = <TrashPage state={state} />;
  else if (!bundle) page = <Missing text="Ese bundle ya no existe." />;
  else if (screen.name === "bundle") page = <BundleView key={bundle.id} state={state} bundle={bundle} />;
  else {
    const note = state.notes.find((n) => n.id === screen.noteId && !n.trashed && n.bundleId === bundle.id);
    page = note ? (
      <NoteEditor key={note.id} state={state} note={note} bundle={bundle} onBack={up} />
    ) : (
      <Missing text="Esa nota ya no está aquí." />
    );
  }

  const tab: Screen["name"] =
    screen.name === "bundle" || screen.name === "note" ? "home" : screen.name === "papelera" || screen.name === "archivos" ? "ajustes" : screen.name;
  const item = (name: "home" | "bandeja" | "avisos" | "ajustes", label: string, icon: ReactNode, badge = 0) => (
    <button
      key={name}
      type="button"
      aria-label={badge > 0 ? `${label}, ${badge} sin atender` : label}
      aria-current={tab === name ? "page" : undefined}
      onClick={() => {
        if (screen.name === name) window.scrollTo({ top: 0, behavior: "smooth" });
        else go({ name });
      }}
      className="nav-item"
    >
      <span aria-hidden>{icon}</span>
      <span>{label}</span>
      {badge > 0 ? (
        <span className="absolute left-1/2 top-0.5 ml-1.5 flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-xs font-extrabold" style={{ background: "var(--danger)", color: "var(--on-danger)" }}>
          {badge}
        </span>
      ) : null}
    </button>
  );

  return (
    <>
      <StorageNotices />
      {page}
      {incoming ? <SaveSheet state={state} incoming={incoming} onClose={dropIncoming} /> : null}
      <nav aria-label="Navegación principal" className="nav">
        <div>
          {item("home", "Bundles", <Layers size={21} />)}
          {item("bandeja", "Bandeja", <Eraser size={21} />)}
          {item("avisos", "Avisos", <Bell size={21} />, overdue.length)}
          {item("ajustes", "Ajustes", <Settings size={21} />)}
        </div>
      </nav>
    </>
  );
}

export function App() {
  const queryClient = useQueryClient();
  const stateQuery = useQuery({ queryKey: ["state"], queryFn: () => api.getState({}) });
  const state: State | undefined = stateQuery.data;
  const settings = state?.settings ?? {};
  const tone = useTone(settings.theme ?? "sistema", settings.nightOled === "si");
  const font = ["redonda", "clasica", "mono"].includes(settings.font ?? "") ? settings.font : "redonda";
  const rootStyle = useMemo(
    () => ({ "--note-size": `${settings.textSize ?? "16"}px`, "--note-leading": settings.lineHeight ?? "1.6" }) as CSSProperties,
    [settings.textSize, settings.lineHeight],
  );

  // Otra ventana de Atlas cambió los datos: esta se pone al día.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === "atlas.v1") void queryClient.invalidateQueries({ queryKey: ["state"] });
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [queryClient]);

  // La cáscara de Android pinta sus franjas (la de estado arriba y la de
  // navegación abajo, fuera de la web) con el color que la web le pasa por
  // el puente: así esas franjas siguen al tema elegido y nunca queda una
  // barra clara bajo la app en modo oscuro. En el navegador no hay puente
  // y solo se ajusta el color del tema del propio navegador.
  useEffect(() => {
    const el = document.querySelector(".app-root");
    if (!el) return;
    const bg = getComputedStyle(el).getPropertyValue("--bg").trim();
    document.documentElement.dataset.tone = tone;
    document.documentElement.style.background = bg;
    try {
      native()?.setChrome?.(bg);
    } catch {
      // Sin puente: nada que pintar fuera de la web.
    }
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", bg);
  }, [tone]);

  return (
    <div className={`app-root font-${font}`} data-tone={tone} style={rootStyle}>
      <ToastHost>
        {state ? (
          <Shell state={state} />
        ) : stateQuery.error ? (
          <main className="page pt-16 text-center">
            <p className="section">No se pudieron cargar tus datos.</p>
            <button type="button" onClick={() => void stateQuery.refetch()} className="btn btn-main mt-4">Reintentar</button>
          </main>
        ) : null}
      </ToastHost>
    </div>
  );
}
