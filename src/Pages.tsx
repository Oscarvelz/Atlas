import { useRef, useState } from "react";
import {
AlarmClock, ArrowLeft, Bell, Download, LayoutTemplate, RotateCcw, Trash2,
Upload,
} from "lucide-react";
import { api } from "./api";
import { isOverdue, reminderLabel, type State } from "./lib";
import { Confirm, Sheet, ghostBtn, inputStyle, primaryBtn, useMut } from "./ui";
import { TagManager } from "./Tags";

// ---------- Reminders ----------

export function RemindersPage({
  state,
  onOpenNote,
}: {
  state: State;
  onOpenNote: (bundleId: number, noteId: number) => void;
}) {
  const withReminder = state.notes
    .filter((n) => n.reminderAt != null && !n.trashed)
    .slice()
    .sort((a, b) => (a.reminderAt ?? 0) - (b.reminderAt ?? 0));
  const overdue = withReminder.filter((n) => isOverdue(n));
  const upcoming = withReminder.filter((n) => !isOverdue(n));
  const updateNote = useMut((args: Parameters<typeof api.updateNote>[0]) => api.updateNote(args));

  const row = (note: State["notes"][number]) => {
    const bundle = state.bundles.find((b) => b.id === note.bundleId);
    return (
      <div
        key={note.id}
        className="flex w-full items-center gap-3 rounded-2xl p-3"
        style={{
          background: "var(--surface)",
          border: isOverdue(note) ? "2px solid var(--danger)" : "1px solid var(--border)",
        }}
      >
        <button type="button" onClick={() => onOpenNote(note.bundleId, note.id)} className="min-w-0 flex-1 text-left">
          <span className="flex items-center gap-2 text-xs font-bold" style={{ color: bundle?.color ?? "var(--dim)" }}>
            {bundle?.name ?? ""}
            {note.reminderPersistent ? " · permanente" : ""}
            {note.reminderRepeat !== "ninguna" ? ` · se repite: ${note.reminderRepeat}` : ""}
          </span>
          <span className="mt-0.5 block font-bold" style={{ textDecoration: note.completed ? "line-through" : "none" }}>
            {note.title || "Sin título"}
          </span>
          <span className="flex items-center gap-1 text-sm font-bold" style={{ color: isOverdue(note) ? "var(--danger)" : "var(--dim)" }}>
            <AlarmClock size={14} aria-hidden />
            {reminderLabel(note)}
            {isOverdue(note) ? " · vencido" : ""}
          </span>
        </button>
        {!note.completed ? (
          <button
            type="button"
            onClick={() => updateNote.mutate({ id: note.id, completed: true })}
            className="shrink-0 rounded-full px-3 py-2 text-xs font-bold"
            style={ghostBtn}
          >
            Marcar hecha
          </button>
        ) : (
          <span className="shrink-0 text-xs font-bold" style={{ color: "var(--sage)" }}>
            Hecha
          </span>
        )}
      </div>
    );
  };

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-28">
      <header
        className="mt-5 rounded-3xl p-4"
        style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
      >
        <h1 className="flex items-center gap-2 text-2xl font-extrabold">
          <Bell size={24} aria-hidden style={{ color: "var(--accent)" }} /> Avisos
        </h1>
        <p className="mt-1 text-sm" style={{ color: "var(--dim)" }}>
          Los recordatorios se ven aquí dentro de la app al abrirla; esta versión web no puede sonar alarmas del
          sistema con la app cerrada.
        </p>
      </header>
      {overdue.length > 0 ? (
        <section className="mt-5">
          <h2 className="mb-2 text-sm font-extrabold" style={{ color: "var(--danger)" }}>
            VENCIDOS ({overdue.length})
          </h2>
          <div className="space-y-2">{overdue.map(row)}</div>
        </section>
      ) : null}
      <section className="mt-5">
        <h2 className="mb-2 text-sm font-extrabold" style={{ color: "var(--dim)" }}>
          PRÓXIMOS ({upcoming.length})
        </h2>
        {upcoming.length > 0 ? (
          <div className="space-y-2">{upcoming.map(row)}</div>
        ) : (
          <p className="rounded-3xl p-6 text-center text-sm" style={{ background: "var(--surface)", border: "1px dashed var(--border)", color: "var(--dim)" }}>
            No hay recordatorios próximos. Pon uno desde cualquier nota, en su sección «Recordatorio».
          </p>
        )}
      </section>
    </div>
  );
}

// ---------- Trash ----------

export function TrashPage({ state, onBack }: { state: State; onBack: () => void }) {
  const trashed = state.notes
    .filter((n) => n.trashed)
    .slice()
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const updateNote = useMut((args: Parameters<typeof api.updateNote>[0]) => api.updateNote(args));
  const deleteForever = useMut((args: { id: number }) => api.deleteNoteForever(args));
  const emptyTrash = useMut((args: Record<string, never>) => api.emptyTrash(args));
  const [confirmEmpty, setConfirmEmpty] = useState(false);
  const [confirmOne, setConfirmOne] = useState<number | null>(null);

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-28">
      <button type="button" onClick={onBack} className="mt-3 flex items-center gap-1 rounded-full px-2 py-1 font-bold" style={{ color: "var(--accent)" }}>
        <ArrowLeft size={20} aria-hidden /> Ajustes
      </button>
      <header
        className="mt-2 rounded-3xl p-4"
        style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
      >
        <h1 className="flex items-center gap-2 text-2xl font-extrabold">
          <Trash2 size={24} aria-hidden style={{ color: "var(--accent)" }} /> Papelera
        </h1>
        <p className="mt-1 text-sm" style={{ color: "var(--dim)" }}>
          Las notas de tus bundles llegan aquí al borrarlas. Restaurarlas las devuelve a su bundle; borrarlas aquí es
          para siempre.
        </p>
      </header>
      {trashed.length > 0 ? (
        <>
          <button type="button" onClick={() => setConfirmEmpty(true)} className="mt-4 rounded-full px-4 py-2 font-bold text-white" style={{ background: "var(--danger)" }}>
            Vaciar la papelera
          </button>
          <div className="mt-4 space-y-2">
            {trashed.map((note) => {
              const bundle = state.bundles.find((b) => b.id === note.bundleId);
              return (
                <div key={note.id} className="flex items-center gap-2 rounded-2xl p-3" style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
                  <div className="min-w-0 flex-1">
                    <p className="font-bold">{note.title || "Sin título"}</p>
                    <p className="text-xs" style={{ color: "var(--dim)" }}>
                      De {bundle?.name ?? "un bundle borrado"}
                    </p>
                  </div>
                  <button type="button" onClick={() => updateNote.mutate({ id: note.id, trashed: false })} className="flex items-center gap-1 rounded-full px-3 py-2 text-xs font-bold" style={ghostBtn}>
                    <RotateCcw size={13} aria-hidden /> Restaurar
                  </button>
                  <button type="button" onClick={() => setConfirmOne(note.id)} className="rounded-full px-3 py-2 text-xs font-bold" style={{ color: "var(--danger)" }}>
                    Borrar
                  </button>
                </div>
              );
            })}
          </div>
        </>
      ) : (
        <p className="mt-6 rounded-3xl p-6 text-center text-sm" style={{ background: "var(--surface)", border: "1px dashed var(--border)", color: "var(--dim)" }}>
          La papelera está vacía.
        </p>
      )}
      {confirmEmpty ? (
        <Confirm
          title="Vaciar la papelera"
          message={`Se borrarán para siempre ${trashed.length} nota${trashed.length === 1 ? "" : "s"}. No se puede deshacer.`}
          confirmLabel="Vaciar"
          icon={<Trash2 size={20} aria-hidden />}
          onCancel={() => setConfirmEmpty(false)}
          onConfirm={() => {
            emptyTrash.mutate({});
            setConfirmEmpty(false);
          }}
        />
      ) : null}
      {confirmOne != null ? (
        <Confirm
          title="Borrar para siempre"
          message="Esta nota se borrará de forma permanente."
          confirmLabel="Borrar"
          icon={<Trash2 size={20} aria-hidden />}
          onCancel={() => setConfirmOne(null)}
          onConfirm={() => {
            deleteForever.mutate({ id: confirmOne });
            setConfirmOne(null);
          }}
        />
      ) : null}
    </div>
  );
}

// ---------- Settings ----------

export function SettingsPage({
  state,
  onOpenTrash,
}: {
  state: State;
  onOpenTrash: () => void;
}) {
  const saveSetting = useMut((args: Parameters<typeof api.saveSetting>[0]) => api.saveSetting(args));
  const deleteTemplate = useMut((args: { id: number }) => api.deleteTemplate(args));
  const fromTemplate = useMut((args: Parameters<typeof api.createBundleFromTemplate>[0]) => api.createBundleFromTemplate(args));
  const exportAll = useMut((args: Record<string, never>) => api.exportAll(args));
  const importData = useMut((args: { data: string }) => api.importData(args));
  const fileRef = useRef<HTMLInputElement>(null);
  const [pendingImport, setPendingImport] = useState<string | null>(null);
  const [importNotice, setImportNotice] = useState("");
  const [guideOpen, setGuideOpen] = useState(false);

  const settings = state.settings;
  const theme = settings.theme ?? "sistema";
  const font = settings.font ?? "redonda";
  const textSize = Number(settings.textSize ?? "16");
  const lineHeight = settings.lineHeight ?? "1.6";
  const trashedCount = state.notes.filter((n) => n.trashed).length;

  const set = (key: string, value: string) => saveSetting.mutate({ key, value });

  const handleFile = async (file: File) => {
    const text = await file.text();
    try {
      const parsed = JSON.parse(text) as { app?: string; kind?: string };
      if (parsed.app !== "atlas" && parsed.app !== "atado") {
        setImportNotice("Ese archivo no es una exportación de Atlas.");
        return;
      }
      if (parsed.kind === "bundle") {
        importData.mutate(
          { data: text },
          { onSuccess: () => setImportNotice("Bundle importado. Lo encontrarás en la portada.") },
        );
      } else {
        setPendingImport(text);
      }
    } catch {
      setImportNotice("El archivo no se pudo leer como JSON.");
    }
  };

  return (
    <div className="mx-auto w-full max-w-3xl space-y-8 px-4 pb-28">
      <header className="pt-5">
        <h1 className="text-2xl font-extrabold">Ajustes</h1>
      </header>

      <section>
        <h2 className="mb-2 text-sm font-extrabold" style={{ color: "var(--dim)" }}>
          ASPECTO
        </h2>
        <div className="rounded-3xl p-4" style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
          <label className="block text-sm font-bold" htmlFor="set-theme">Tema</label>
          <select id="set-theme" value={theme} onChange={(e) => set("theme", e.target.value)} className="mt-1 w-full rounded-xl px-3 py-2" style={inputStyle}>
            <option value="sistema">Seguir el sistema</option>
            <option value="claro">Claro</option>
            <option value="oscuro">Oscuro</option>
            <option value="oled">OLED (negro puro)</option>
          </select>
          <label className="mt-4 block text-sm font-bold" htmlFor="set-font">Fuente</label>
          <select id="set-font" value={font} onChange={(e) => set("font", e.target.value)} className="mt-1 w-full rounded-xl px-3 py-2" style={inputStyle}>
            <option value="redonda">Redonda (por defecto)</option>
            <option value="clasica">Clásica (serif)</option>
            <option value="mono">Monoespaciada</option>
          </select>
          <label className="mt-4 block text-sm font-bold" htmlFor="set-size">
            Tamaño del texto de las notas: {textSize}px
          </label>
          <input
            id="set-size"
            type="range"
            min={14}
            max={21}
            step={1}
            value={textSize}
            onChange={(e) => set("textSize", e.target.value)}
            className="w-full accent-[#b6491f]"
          />
          <label className="mt-2 block text-sm font-bold" htmlFor="set-leading">Altura de línea</label>
          <select id="set-leading" value={lineHeight} onChange={(e) => set("lineHeight", e.target.value)} className="mt-1 w-full rounded-xl px-3 py-2" style={inputStyle}>
            <option value="1.4">Compacta (1.4)</option>
            <option value="1.6">Normal (1.6)</option>
            <option value="1.85">Amplia (1.85)</option>
          </select>
        </div>
      </section>

      <section>
        <h2 className="mb-2 text-sm font-extrabold" style={{ color: "var(--dim)" }}>
          ETIQUETAS GLOBALES
        </h2>
        <div className="rounded-3xl p-4" style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
          <p className="mb-3 text-sm" style={{ color: "var(--dim)" }}>
            Disponibles en todos los bundles: sirven para mover y encontrar contenido entre bundles.
          </p>
          <TagManager state={state} bundleId={null} heading="Etiquetas globales" />
        </div>
      </section>

      <section>
        <h2 className="mb-2 text-sm font-extrabold" style={{ color: "var(--dim)" }}>
          PLANTILLAS DE BUNDLE
        </h2>
        <div className="rounded-3xl p-4" style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
          {state.templates.length === 0 ? (
            <p className="text-sm" style={{ color: "var(--dim)" }}>
              Aún no hay plantillas. Guarda una desde los ajustes de un bundle o desde una nota.
            </p>
          ) : (
            <div className="space-y-2">
              {state.templates.map((tpl) => (
                <div key={tpl.id} className="flex items-center gap-2 rounded-2xl px-3 py-2" style={{ border: "1px solid var(--border)" }}>
                  <LayoutTemplate size={17} aria-hidden style={{ color: "var(--accent)" }} />
                  <span className="flex-1 font-bold">{tpl.name}</span>
                  <button type="button" onClick={() => fromTemplate.mutate({ templateId: tpl.id })} className="rounded-full px-3 py-1.5 text-xs font-bold" style={ghostBtn}>
                    Crear bundle
                  </button>
                  <button type="button" aria-label={`Borrar plantilla ${tpl.name}`} onClick={() => deleteTemplate.mutate({ id: tpl.id })} className="rounded-full p-1.5" style={{ color: "var(--danger)" }}>
                    <Trash2 size={15} aria-hidden />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      <section>
        <h2 className="mb-2 text-sm font-extrabold" style={{ color: "var(--dim)" }}>
          RESPALDO: EXPORTAR E IMPORTAR
        </h2>
        <div className="rounded-3xl p-4" style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
          <p className="text-sm" style={{ color: "var(--dim)" }}>
            Exporta todo (bundles, grupos, etiquetas, notas y plantillas) a un archivo JSON, e impórtalo cuando
            quieras para restaurarlo. Importar una exportación completa reemplaza lo que haya ahora.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() =>
                exportAll.mutate(
                  {},
                  {
                    onSuccess: (r) => {
                      const blob = new Blob([r.data], { type: "application/json" });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement("a");
                      a.href = url;
                      a.download = "atlas-respaldo.json";
                      a.click();
                      setTimeout(() => URL.revokeObjectURL(url), 3000);
                    },
                  },
                )
              }
              className="flex items-center gap-1.5 rounded-full px-4 py-2 font-bold text-white"
              style={primaryBtn}
            >
              <Download size={16} aria-hidden /> Exportar todo
            </button>
            <button type="button" onClick={() => fileRef.current?.click()} className="flex items-center gap-1.5 rounded-full px-4 py-2 font-bold" style={ghostBtn}>
              <Upload size={16} aria-hidden /> Importar archivo
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              aria-label="Archivo JSON a importar"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleFile(file);
                e.target.value = "";
              }}
            />
          </div>
          {importNotice ? (
            <p className="mt-2 text-sm font-semibold" style={{ color: "var(--sage)" }}>
              {importNotice}
            </p>
          ) : null}
        </div>
      </section>

      <section>
        <h2 className="mb-2 text-sm font-extrabold" style={{ color: "var(--dim)" }}>
          PAPELERA
        </h2>
        <button type="button" onClick={onOpenTrash} className="flex w-full items-center gap-3 rounded-3xl p-4 text-left font-bold" style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
          <Trash2 size={19} aria-hidden style={{ color: "var(--accent)" }} />
          Papelera
          <span className="ml-auto text-sm" style={{ color: "var(--dim)" }}>
            {trashedCount} nota{trashedCount === 1 ? "" : "s"}
          </span>
        </button>
      </section>

      <section>
        <h2 className="mb-2 text-sm font-extrabold" style={{ color: "var(--dim)" }}>
          GUÍA RÁPIDA
        </h2>
        <div className="rounded-3xl p-4" style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
          <button type="button" onClick={() => setGuideOpen(!guideOpen)} aria-expanded={guideOpen} className="w-full text-left font-bold">
            Primeros pasos {guideOpen ? "· ocultar" : "· mostrar"}
          </button>
          {guideOpen ? (
            <div className="mt-3 space-y-3 text-sm leading-relaxed">
              <p>
                <strong>¿Qué es un bundle?</strong> Es un cuaderno: un tema con su nombre, icono y color. Dentro
                guardas notas. Ideas para empezar: <em>Recetas</em>, <em>Películas por ver</em>,{" "}
                <em>Notas de estudio</em>, <em>Diario</em>, <em>Libros por leer</em>.
              </p>
              <p>
                <strong>Etiquetas.</strong> Cada bundle tiene las suyas y además hay etiquetas globales para todos.
                Una etiqueta marcada como «de tarea» convierte sus notas en tareas que se pueden completar. Una
                etiqueta también puede poner botones en sus notas: archivar, mover a otro bundle o cambiar de
                etiqueta.
              </p>
              <p>
                <strong>Tablero.</strong> Dentro de un bundle, el botón Tablero convierte las etiquetas en
                columnas: mover una nota de columna le cambia la etiqueta.
              </p>
              <p>
                <strong>Plantillas.</strong> Guarda un bundle entero como plantilla cuando repites la misma
                estructura (por ejemplo, una lista de la compra semanal) y crea bundles nuevos desde ella.
              </p>
              <p>
                <strong>La rueda.</strong> En cualquier nota, en un bundle o en la bandeja desechable, la rueda
                convierte el contenido a TXT, Markdown, HTML, CSV, JSON, RTF, DOCX, PDF (para imprimir) o EPUB.
              </p>
              <p>
                <strong>Bandeja desechable.</strong> Es solo para formato: pegar, limpiar, convertir y copiar.
                Nunca se mezcla con tus bundles, y puede borrarse sola al copiar.
              </p>
              <p style={{ color: "var(--dim)" }}>
                En camino, todavía no en esta versión: widgets del teléfono, fijar notas a la bandeja de
                notificaciones, alarmas del sistema con la app cerrada y sincronización entre dispositivos.
                Los adjuntos de imagen pueden subirse desde el teléfono o el ordenador (se guardan reducidos
                dentro de la nota) o pegarse como enlace.
              </p>
            </div>
          ) : null}
        </div>
      </section>

      {pendingImport ? (
        <Sheet title="Importar exportación completa" onClose={() => setPendingImport(null)}>
          <p className="text-sm" style={{ color: "var(--dim)" }}>
            Esto reemplaza todos los bundles, notas, etiquetas y plantillas actuales por los del archivo. Si
            quieres conservar lo de ahora, exporta primero un respaldo.
          </p>
          <div className="mt-4 flex gap-2">
            <button type="button" onClick={() => setPendingImport(null)} className="flex-1 rounded-full px-4 py-2.5 font-bold" style={ghostBtn}>
              Cancelar
            </button>
            <button
              type="button"
              onClick={() =>
                importData.mutate(
                  { data: pendingImport },
                  {
                    onSuccess: () => {
                      setPendingImport(null);
                      setImportNotice("Importación completa. Tus datos se restauraron desde el archivo.");
                    },
                  },
                )
              }
              className="flex-1 rounded-full px-4 py-2.5 font-bold text-white"
              style={primaryBtn}
            >
              Reemplazar todo
            </button>
          </div>
        </Sheet>
      ) : null}
    </div>
  );
}
