import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { useQuery } from "@tanstack/react-query";
// Edición local: sin SDK de Muse. La franja de área segura y el aviso de
// errores del SDK no aplican; los errores ya salen en español de la capa local.
const SafeAreaTopScrim = (_props: { backgroundColor?: string }) => null;
const setFailureNoticeText = (
  _fn: (error: unknown, message: string) => string,
) => {};
import { Bell, Eraser, Layers, Settings } from "lucide-react";
import { api } from "./api";
import { isOverdue, type State } from "./lib";
import { Home } from "./Home";
import { BundleView } from "./BundleView";
import { NoteEditor } from "./NoteEditor";
import { Tray } from "./Tray";
import { RemindersPage, SettingsPage, TrashPage } from "./Pages";

setFailureNoticeText((_error, message) => {
  if (/[áéíóúñ¿¡]/i.test(message) || !/invalid|expected|required/i.test(message)) {
    return message;
  }
  return "No se pudo completar la acción. Revisa los datos e inténtalo de nuevo.";
});

type Screen =
  | { name: "home" }
  | { name: "bundle"; bundleId: number }
  | { name: "note"; bundleId: number; noteId: number }
  | { name: "bandeja" }
  | { name: "avisos" }
  | { name: "ajustes" }
  | { name: "papelera" };

const HASH_TABS: Record<string, Screen["name"]> = {
  "#/bandeja": "bandeja",
  "#/avisos": "avisos",
  "#/ajustes": "ajustes",
};

export function App() {
  const [screen, setScreen] = useState<Screen>(() => {
    const tab = HASH_TABS[window.location.hash];
    return tab ? ({ name: tab } as Screen) : { name: "home" };
  });
  const stateQuery = useQuery({
    queryKey: ["state"],
    queryFn: () => api.getState({}),
  });

  const state: State | undefined = stateQuery.data;
  const settings = state?.settings ?? {};
  const theme = settings.theme ?? "sistema";
  const font = settings.font ?? "redonda";
  const textSize = settings.textSize ?? "16";
  const lineHeight = settings.lineHeight ?? "1.6";

  const overdueCount = useMemo(
    () => (state ? state.notes.filter((n) => isOverdue(n)).length : 0),
    [state],
  );

  const rootStyle = {
    "--note-size": `${textSize}px`,
    "--note-leading": lineHeight,
  } as CSSProperties;

  const openNote = (bundleId: number, noteId: number) =>
    setScreen({ name: "note", bundleId, noteId });
  const openBundle = (bundleId: number) => setScreen({ name: "bundle", bundleId });

  // Las pestañas principales viven en el hash (#/bandeja, #/avisos,
  // #/ajustes) para que los accesos directos de la pantalla de inicio
  // (manifest shortcuts) abran en su pestaña.
  useEffect(() => {
    const onHash = () => {
      const tab = HASH_TABS[window.location.hash];
      if (tab) setScreen({ name: tab } as Screen);
      else if (window.location.hash === "#/" || window.location.hash === "") {
        setScreen({ name: "home" });
      }
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  // La cáscara de Android pinta sus franjas (la de estado arriba y la de
  // navegación abajo, fuera de la web) con el color que la web le pasa por
  // el puente: así esas franjas siguen al tema elegido y nunca queda una
  // barra clara bajo la app en modo oscuro. En el navegador no hay puente
  // y solo se ajusta el color del tema del propio navegador.
  useEffect(() => {
    const sync = () => {
      const el = document.querySelector(".app-root");
      if (!el) return;
      const bg = getComputedStyle(el).getPropertyValue("--bg").trim();
      if (!bg) return;
      const w = window as unknown as { AtlasNative?: { setChrome?: (c: string) => void } };
      try {
        w.AtlasNative?.setChrome?.(bg);
      } catch {
        // Sin puente: nada que pintar fuera de la web.
      }
      document.querySelector('meta[name="theme-color"]')?.setAttribute("content", bg);
    };
    sync();
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, [theme]);

  const goTab = (name: Screen["name"]) => {
    const hash =
      name === "bandeja"
        ? "#/bandeja"
        : name === "avisos"
          ? "#/avisos"
          : name === "ajustes"
            ? "#/ajustes"
            : "#/";
    if (window.location.hash !== hash) window.location.hash = hash;
    setScreen({ name } as Screen);
  };

  const navItem = (
    name: Screen["name"],
    label: string,
    icon: React.ReactNode,
    badge?: number,
  ) => {
    const active =
      screen.name === name ||
      (name === "home" && (screen.name === "bundle" || screen.name === "note")) ||
      (name === "ajustes" && screen.name === "papelera");
    return (
      <button
        key={name}
        type="button"
        aria-label={label}
        aria-current={active ? "page" : undefined}
        onClick={() => goTab(name)}
        className="relative flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] font-bold"
        style={{ color: active ? "var(--accent)" : "var(--dim)" }}
      >
        {icon}
        {label}
        {badge != null && badge > 0 ? (
          <span
            className="absolute right-1/2 top-1 flex h-5 min-w-5 translate-x-5 items-center justify-center rounded-full px-1 text-[10px] font-extrabold text-white"
            style={{ background: "var(--danger)" }}
          >
            {badge}
          </span>
        ) : null}
      </button>
    );
  };

  return (
    <div
      className={`app-root font-${font}`}
      data-theme={theme}
      style={rootStyle}
    >
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      {stateQuery.isPending ? (
        <main className="px-4 py-16 text-center">
          <p className="font-bold">Cargando tus bundles…</p>
        </main>
      ) : stateQuery.error || !state ? (
        <main className="px-4 py-16 text-center">
          <p className="font-bold">No se pudieron cargar tus datos.</p>
          <button
            type="button"
            onClick={() => void stateQuery.refetch()}
            className="mt-3 rounded-full px-5 py-2 font-bold text-white"
            style={{ background: "var(--accent)" }}
          >
            Reintentar
          </button>
        </main>
      ) : (
        <>
          {screen.name === "home" ? (
            <Home state={state} onOpenBundle={openBundle} onOpenNote={openNote} />
          ) : null}
          {screen.name === "bundle" ? (
            (() => {
              const bundle = state.bundles.find((b) => b.id === screen.bundleId);
              if (!bundle) {
                return (
                  <main className="px-4 py-16 text-center">
                    <p className="font-bold">Ese bundle ya no existe.</p>
                    <button type="button" onClick={() => setScreen({ name: "home" })} className="mt-3 font-bold" style={{ color: "var(--accent)" }}>
                      Volver a la portada
                    </button>
                  </main>
                );
              }
              return (
                <BundleView
                  key={bundle.id}
                  state={state}
                  bundle={bundle}
                  onBack={() => setScreen({ name: "home" })}
                  onOpenNote={(noteId) => openNote(bundle.id, noteId)}
                />
              );
            })()
          ) : null}
          {screen.name === "note" ? (
            (() => {
              const bundle = state.bundles.find((b) => b.id === screen.bundleId);
              const note = state.notes.find((n) => n.id === screen.noteId);
              if (!bundle || !note) {
                return (
                  <main className="px-4 py-16 text-center">
                    <p className="font-bold">Esa nota ya no existe.</p>
                    <button type="button" onClick={() => setScreen({ name: "home" })} className="mt-3 font-bold" style={{ color: "var(--accent)" }}>
                      Volver a la portada
                    </button>
                  </main>
                );
              }
              return (
                <NoteEditor
                  key={note.id}
                  state={state}
                  note={note}
                  bundle={bundle}
                  onBack={() => openBundle(bundle.id)}
                />
              );
            })()
          ) : null}
          {screen.name === "bandeja" ? <Tray /> : null}
          {screen.name === "avisos" ? (
            <RemindersPage state={state} onOpenNote={openNote} />
          ) : null}
          {screen.name === "ajustes" ? (
            <SettingsPage state={state} onOpenTrash={() => setScreen({ name: "papelera" })} />
          ) : null}
          {screen.name === "papelera" ? (
            <TrashPage state={state} onBack={() => setScreen({ name: "ajustes" })} />
          ) : null}
        </>
      )}

      <nav
        aria-label="Navegación principal"
        className="fixed inset-x-0 bottom-0 z-30 flex pb-safe"
        style={{
          background: "var(--surface)",
          borderTop: "1px solid var(--border)",
        }}
      >
        <div className="mx-auto flex w-full max-w-3xl">
          {navItem("home", "Bundles", <Layers size={22} aria-hidden />)}
          {navItem("bandeja", "Bandeja", <Eraser size={22} aria-hidden />)}
          {navItem("avisos", "Avisos", <Bell size={22} aria-hidden />, overdueCount)}
          {navItem("ajustes", "Ajustes", <Settings size={22} aria-hidden />)}
        </div>
      </nav>
    </div>
  );
}
