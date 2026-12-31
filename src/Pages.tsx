import { useMemo, useRef, useState } from "react";
import { AlarmClock, Check, ChevronDown, ChevronRight, ChevronUp, Download, LayoutTemplate, RotateCcw, Trash2, Upload } from "lucide-react";
import { api, storage } from "./api";
import { download, formatDateTime, isOverdue, plural, reminderLabel, type Note, type State } from "./lib";
import { go, up } from "./nav";
import { BackButton, BundleIconView, Confirm, Segmented, Sheet, tagStyle, useMut, useSay } from "./ui";
import { TagManager } from "./Tags";

const REPEAT: Record<string, string> = { diaria: "cada día", semanal: "cada semana", mensual: "cada mes", anual: "cada año" };

// ---------- Avisos ----------

export function RemindersPage({ state }: { state: State }) {
  const updateNote = useMut(api.updateNote);
  const say = useSay();
  const [showDone, setShowDone] = useState(false);
  const all = state.notes.filter((n) => !n.trashed && (n.reminderAt != null || n.reminderPersistent)).sort((a, b) => (a.reminderAt ?? 0) - (b.reminderAt ?? 0));
  const open = all.filter((n) => !n.completed);
  const late = open.filter((n) => isOverdue(n));
  const fixed = open.filter((n) => n.reminderPersistent && !isOverdue(n));
  const next = open.filter((n) => !n.reminderPersistent && !isOverdue(n));
  const done = all.filter((n) => n.completed).reverse();

  const finish = (n: Note) =>
    updateNote.mutate({ id: n.id, completed: true }, {
      onSuccess: (r) => say(r.next ? `Hecha. Vuelve el ${formatDateTime(new Date(r.next).toISOString())}.` : "Hecha.", { undo: true }),
    });

  const row = (n: Note) => {
    const bundle = state.bundles.find((b) => b.id === n.bundleId);
    const isLate = isOverdue(n);
    const details = [bundle?.name, REPEAT[n.reminderRepeat]].filter(Boolean).join(" · ");
    return (
      <div key={n.id} className="flex items-center gap-1 pr-2.5" style={tagStyle(bundle?.color ?? "#546e7a")}>
        <button type="button" onClick={() => go({ name: "note", bundleId: n.bundleId, noteId: n.id })} className="row min-w-0 flex-1">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg" style={{ background: "var(--t)", color: "var(--t-ink)" }}><BundleIconView name={bundle?.icon ?? "Folder"} size={18} /></span>
          <span className="min-w-0 flex-1">
            <span className="block font-bold leading-snug" style={{ overflowWrap: "anywhere", textDecoration: n.completed ? "line-through" : "none" }}>{n.title || "Sin título"}</span>
            {n.reminderAt != null ? <span className="small flex items-center gap-1 font-bold" style={{ color: isLate ? "var(--danger)" : "var(--text)" }}><AlarmClock size={14} aria-hidden /> {reminderLabel(n)}</span> : null}
            <span className="tiny dim block">{details}</span>
          </span>
        </button>
        {n.completed ? (
          <button type="button" onClick={() => updateNote.mutate({ id: n.id, completed: false })} className="btn btn-sm">Reabrir</button>
        ) : (
          <button type="button" aria-label={`Marcar hecha ${n.title}`} onClick={() => finish(n)} className="btn btn-sm"><Check size={17} aria-hidden /> Hecha</button>
        )}
      </div>
    );
  };
  const section = (title: string, notes: Note[], danger = false) =>
    notes.length > 0 ? (
      <section className="mt-6">
        <h2 className="section mb-2.5" style={danger ? { color: "var(--danger)" } : undefined}>{title} ({notes.length})</h2>
        <div className="card list">{notes.map(row)}</div>
      </section>
    ) : null;

  return (
    <main className="page">
      <h1 className="title pt-4">Avisos</h1>
      <p className="small dim mt-1">Atlas te avisa mientras está abierta. Cerrada no suena: para una hora crítica, pon también la alarma del teléfono.</p>
      {section("Vencidos", late, true)}
      {section("Permanentes", fixed)}
      {next.length > 0 || open.length > 0 ? null : (
        <div className="empty mt-6">
          <p className="section">No tienes avisos pendientes.</p>
          <p className="small dim mt-1.5">Pon uno dentro de cualquier nota, en «Recordatorio».</p>
        </div>
      )}
      {section("Próximos", next)}
      {done.length > 0 ? (
        <section className="mt-5">
          <button type="button" aria-expanded={showDone} onClick={() => setShowDone(!showDone)} className="btn btn-plain -ml-3">
            {showDone ? <ChevronDown size={18} aria-hidden /> : <ChevronRight size={18} aria-hidden />} Hechos ({done.length})
          </button>
          {showDone ? <div className="card list mt-1.5">{done.map(row)}</div> : null}
        </section>
      ) : null}
    </main>
  );
}

// ---------- Papelera ----------

export function TrashPage({ state }: { state: State }) {
  const when = (n: Note) => n.trashedAt ?? n.updatedAt;
  const trashed = state.notes.filter((n) => n.trashed).sort((a, b) => when(b).localeCompare(when(a)));
  const updateNote = useMut(api.updateNote);
  const deleteForever = useMut(api.deleteNoteForever);
  const emptyTrash = useMut(api.emptyTrash);
  const say = useSay();
  const [confirmEmpty, setConfirmEmpty] = useState(false);
  const [confirmOne, setConfirmOne] = useState<Note | null>(null);

  return (
    <main className="page">
      <div className="flex items-center gap-1 pt-2">
        <BackButton label="Volver a Ajustes" onClick={up} />
        <h1 className="title flex-1">Papelera</h1>
        {trashed.length > 0 ? <button type="button" onClick={() => setConfirmEmpty(true)} className="btn btn-sm btn-danger">Vaciar</button> : null}
      </div>
      {trashed.length > 0 ? (
        <>
          <p className="small dim mt-1">Se quedan aquí hasta que las borres. Restaurar devuelve cada nota a su bundle.</p>
          <div className="card list mt-3.5">
            {trashed.map((n) => {
              const bundle = state.bundles.find((b) => b.id === n.bundleId);
              return (
                <div key={n.id} className="p-3.5">
                  <p className="font-bold leading-snug" style={{ overflowWrap: "anywhere" }}>{n.title || "Sin título"}</p>
                  <p className="tiny dim">{bundle?.name}{n.trashedAt ? ` · borrada el ${formatDateTime(n.trashedAt)}` : ""}</p>
                  <div className="mt-2.5 flex gap-2">
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() =>
                        updateNote.mutate({ id: n.id, trashed: false }, {
                          onSuccess: () => say(`De vuelta en «${bundle?.name}»${n.archived ? ", archivada" : ""}.`, { action: { label: "Ver", run: () => go({ name: "note", bundleId: n.bundleId, noteId: n.id }) } }),
                        })
                      }
                    >
                      <RotateCcw size={16} aria-hidden /> Restaurar
                    </button>
                    <button type="button" onClick={() => setConfirmOne(n)} className="btn btn-sm btn-danger">Borrar</button>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      ) : (
        <p className="empty dim mt-6">La papelera está vacía.</p>
      )}
      {confirmEmpty ? (
        <Confirm title="Vaciar la papelera" message={`${plural(trashed.length, "nota")} se borran para siempre.`} confirmLabel="Vaciar" onCancel={() => setConfirmEmpty(false)} onConfirm={() => { emptyTrash.mutate({}, { onSuccess: () => say("Papelera vacía.", { undo: true }) }); setConfirmEmpty(false); }} />
      ) : null}
      {confirmOne ? (
        <Confirm title="Borrar para siempre" message={`«${confirmOne.title || "Sin título"}» no se podrá recuperar.`} confirmLabel="Borrar" onCancel={() => setConfirmOne(null)} onConfirm={() => { deleteForever.mutate({ id: confirmOne.id }, { onSuccess: () => say("Nota borrada.", { undo: true }) }); setConfirmOne(null); }} />
      ) : null}
    </main>
  );
}

// ---------- Ajustes ----------

export async function exportEverything(say: (t: string) => void): Promise<void> {
  const { data } = await api.exportAll({});
  const d = new Date();
  const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  download(`atlas-respaldo-${day}.json`, data, "application/json");
  say("Respaldo descargado.");
}

export function SettingsPage({ state }: { state: State }) {
  const saveSetting = useMut(api.saveSetting);
  const deleteTemplate = useMut(api.deleteTemplate);
  const fromTemplate = useMut(api.createBundleFromTemplate);
  const importData = useMut(api.importData);
  const say = useSay();
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [guide, setGuide] = useState(false);
  const [confirmTpl, setConfirmTpl] = useState<{ id: number; name: string } | null>(null);
  const s = state.settings;
  const trashed = state.notes.filter((n) => n.trashed).length;
  const usage = useMemo(() => storage.usage(), [state]);
  const percent = Math.min(100, Math.round((usage.used / usage.limit) * 100));
  const set = (key: string, value: string) => saveSetting.mutate({ key, value });

  const runImport = (data: string) =>
    importData.mutate({ data }, {
      onSuccess: (r) => {
        const extra = r.skipped > 0 ? ` ${plural(r.skipped, "nota")} venía${r.skipped === 1 ? "" : "n"} sin bundle y no entr${r.skipped === 1 ? "ó" : "aron"}.` : "";
        say(`Importado: ${plural(r.bundles, "bundle")} y ${plural(r.notes, "nota")}.${extra}`, { undo: true });
      },
    });
  const handleFile = async (file: File) => {
    setNotice("");
    const text = await file.text();
    try {
      const parsed = JSON.parse(text.replace(/^\uFEFF/, "")) as { app?: string; kind?: string } | null;
      if (parsed?.app !== "atlas" && parsed?.app !== "atado") return setNotice("Ese archivo no es una exportación de Atlas.");
      if (parsed.kind === "bundle") runImport(text);
      else setPending(text);
    } catch {
      setNotice("Ese archivo no se pudo leer: no es un JSON.");
    }
  };

  return (
    <main className="page">
      <h1 className="title pt-4">Ajustes</h1>

      <section className="mt-5">
        <h2 className="section mb-2.5">Aspecto</h2>
        <div className="card space-y-4 p-3.5">
          <div>
            <span className="label">Tema</span>
            <Segmented label="Tema" value={s.theme ?? "sistema"} onChange={(v) => set("theme", v)} options={[{ value: "sistema", label: "Sistema" }, { value: "claro", label: "Claro" }, { value: "oscuro", label: "Oscuro" }, { value: "oled", label: "Negro" }]} />
          </div>
          <div>
            <span className="label">Letra</span>
            <Segmented label="Letra" value={s.font ?? "redonda"} onChange={(v) => set("font", v)} options={[{ value: "redonda", label: "Redonda" }, { value: "clasica", label: "Clásica" }, { value: "mono", label: "Fija" }]} />
          </div>
          <div>
            <label className="label" htmlFor="set-size">Tamaño del texto de las notas: {s.textSize ?? "16"}px</label>
            <input id="set-size" type="range" min={13} max={70} step={1} value={Number(s.textSize ?? "16")} onChange={(e) => set("textSize", e.target.value)} className="block h-10 w-full" style={{ accentColor: "var(--accent)" }} />
          </div>
          <div>
            <span className="label">Espacio entre renglones</span>
            <Segmented label="Espacio entre renglones" value={s.lineHeight ?? "1.6"} onChange={(v) => set("lineHeight", v)} options={[{ value: "1.4", label: "Junto" }, { value: "1.6", label: "Normal" }, { value: "1.85", label: "Amplio" }]} />
          </div>
          <p className="md-body rounded-xl p-3" style={{ background: "var(--bg)" }}>Así se lee una nota.</p>
        </div>
      </section>

      <section className="mt-7">
        <h2 className="section">Respaldo</h2>
        <p className="small dim mb-2.5 mt-1">Tus notas viven solo en este dispositivo. Un respaldo guarda todo en un archivo, y con ese archivo se recupera aquí o en otro teléfono.</p>
        <div className="card p-3.5">
          <div className="grid gap-2 sm:grid-cols-2">
            <button type="button" onClick={() => void exportEverything(say)} className="btn btn-main"><Download size={18} aria-hidden /> Exportar todo</button>
            <button type="button" onClick={() => fileRef.current?.click()} className="btn"><Upload size={18} aria-hidden /> Importar archivo</button>
          </div>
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
          {notice ? <p className="error" role="alert">{notice}</p> : null}
          <div className="mt-4">
            <div className="small flex justify-between font-semibold"><span>Espacio usado</span><span>{percent < 1 ? "Menos del 1%" : `${percent}%`} de 5 MB</span></div>
            <div className="mt-1.5 h-2 overflow-hidden rounded-full" style={{ background: "var(--surface-alt)" }} role="meter" aria-label="Espacio usado" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
              <div className="h-full rounded-full" style={{ width: `${Math.max(1, percent)}%`, background: percent > 80 ? "var(--danger)" : "var(--sage)" }} />
            </div>
            {percent > 80 ? <p className="tiny mt-1.5" style={{ color: "var(--danger)" }}>Queda poco. Las fotos dentro de las notas son lo que más ocupa.</p> : null}
          </div>
        </div>
      </section>

      <section className="mt-7">
        <h2 className="section">Etiquetas globales</h2>
        <p className="small dim mb-2.5 mt-1">Sirven en todos los bundles.</p>
        <TagManager state={state} bundleId={null} />
      </section>

      <section className="mt-7">
        <h2 className="section mb-2.5">Plantillas de bundle</h2>
        {state.templates.length === 0 ? (
          <p className="empty small dim">Guarda una desde los ajustes de un bundle o desde el menú de una nota.</p>
        ) : (
          <div className="card list">
            {state.templates.map((t) => (
              <div key={t.id} className="flex items-center gap-2 py-1.5 pl-3.5 pr-1.5">
                <LayoutTemplate size={19} aria-hidden className="shrink-0" style={{ color: "var(--accent-text)" }} />
                <span className="min-w-0 flex-1 font-bold" style={{ overflowWrap: "anywhere" }}>{t.name}</span>
                <button type="button" onClick={() => fromTemplate.mutate({ templateId: t.id }, { onSuccess: (r) => { go({ name: "bundle", bundleId: r.id }); say("Bundle creado desde la plantilla."); } })} className="btn btn-sm">Crear bundle</button>
                <button type="button" aria-label={`Borrar plantilla ${t.name}`} onClick={() => setConfirmTpl(t)} className="icon-btn"><Trash2 size={18} aria-hidden /></button>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="mt-7 space-y-3">
        <div className="card list">
          <button type="button" onClick={() => go({ name: "papelera" })} className="row font-bold">
            <Trash2 size={20} aria-hidden style={{ color: "var(--accent-text)" }} />
            <span className="flex-1">Papelera</span>
            <span className="small dim">{plural(trashed, "nota")}</span>
            <ChevronRight size={18} className="dim" aria-hidden />
          </button>
          <div>
            <button type="button" onClick={() => setGuide(!guide)} aria-expanded={guide} className="row font-bold">
              <BundleIconView name="Lightbulb" size={20} />
              <span className="flex-1">Guía rápida</span>
              {guide ? <ChevronUp size={18} className="dim" aria-hidden /> : <ChevronDown size={18} className="dim" aria-hidden />}
            </button>
            {guide ? (
              <div className="small space-y-3 px-3.5 pb-4 pt-1">
                <p><strong>Bundle.</strong> Un cuaderno con su nombre, icono y color. Dentro van las notas. Varios bundles se juntan en un grupo.</p>
                <p><strong>Etiquetas.</strong> Cada bundle tiene las suyas y las globales sirven en todos. Una «de tarea» deja marcar la nota como completa. Una etiqueta también puede poner botones en sus notas: archivar, mover o cambiar de etiqueta.</p>
                <p><strong>Tablero.</strong> Convierte las etiquetas del bundle en columnas. Arrastra una nota por su asa, o elige la columna en su lista, y cambia de etiqueta.</p>
                <p><strong>Recordatorio.</strong> Si se repite, al marcarlo hecho pasa a su próxima fecha.</p>
                <p><strong>Rueda.</strong> Descarga una nota, un bundle entero o el texto de la bandeja en nueve formatos.</p>
                <p><strong>Lo que Atlas no hace.</strong> No suena con la app cerrada, no tiene widgets y no sincroniza entre dispositivos: para pasar tus notas a otro, usa el respaldo.</p>
              </div>
            ) : null}
          </div>
        </div>
        <p className="tiny dim text-center">Atlas {__ATLAS_VERSION__}</p>
      </section>

      {pending ? (
        <Sheet title="Reemplazar todo con el archivo" onClose={() => setPending(null)}>
          <p className="small dim">Lo que tienes ahora ({plural(state.bundles.length, "bundle")} y {plural(state.notes.length, "nota")}) sale y entra lo del archivo. Si quieres conservarlo, descarga antes un respaldo.</p>
          <div className="mt-4 grid gap-2">
            <button type="button" onClick={() => void exportEverything(say)} className="btn"><Download size={18} aria-hidden /> Descargar respaldo antes</button>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setPending(null)} className="btn">Cancelar</button>
              <button type="button" onClick={() => { runImport(pending); setPending(null); }} className="btn btn-danger-full">Reemplazar todo</button>
            </div>
          </div>
        </Sheet>
      ) : null}
      {confirmTpl ? (
        <Confirm title={`Borrar «${confirmTpl.name}»`} message="Los bundles que ya creaste con ella se quedan." confirmLabel="Borrar plantilla" onCancel={() => setConfirmTpl(null)} onConfirm={() => { deleteTemplate.mutate({ id: confirmTpl.id }, { onSuccess: () => say("Plantilla borrada.", { undo: true }) }); setConfirmTpl(null); }} />
      ) : null}
    </main>
  );
}
