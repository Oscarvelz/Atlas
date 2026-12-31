import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlarmClock, BellRing, Check, ChevronDown, ChevronRight, ChevronUp, Download, Fingerprint, Images, LayoutTemplate, RotateCcw, Smartphone, Trash2,
  Upload,
} from "lucide-react";
import { api, keepBefore, listCopies, moveFilesOut, restoreCopy, storage, unpack, type CopyInfo } from "./api";
import { getCopy, sizeLabel } from "./files";
import { formatDateTime, isOverdue, noteName, plural, reminderCount, reminderLabel, repeatLabel, saveJson, type Note, type State } from "./lib";
import { go, native, up } from "./nav";
import { can, shellStatus, type ShellStatus } from "./shell";
import { BackButton, BundleIconView, Confirm, Fold, Segmented, Sheet, Toggle, tagStyle, useMut, useSay } from "./ui";
import { TagManager } from "./Tags";
import { isZip } from "./zip";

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
    const more = reminderCount(n) - 1;
    const details = [bundle?.name, repeatLabel(n.reminderRepeat, n.reminderDays), more > 0 ? `y ${plural(more, "aviso")} más` : ""].filter(Boolean).join(" · ");
    return (
      <div key={n.id} className="flex items-center gap-1 pr-2.5" style={tagStyle(bundle?.color ?? "#546e7a")}>
        <button type="button" onClick={() => go({ name: "note", bundleId: n.bundleId, noteId: n.id })} className="row min-w-0 flex-1">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg" style={{ background: "var(--t)", color: "var(--t-ink)" }}><BundleIconView name={bundle?.icon ?? "Folder"} size={18} /></span>
          <span className="min-w-0 flex-1">
            <span className="block font-bold leading-snug" style={{ overflowWrap: "anywhere", textDecoration: n.completed ? "line-through" : "none" }}>{noteName(n)}</span>
            {n.reminderAt != null ? <span className="small flex items-center gap-1 font-bold" style={{ color: isLate ? "var(--danger)" : "var(--text)" }}>{n.reminderLevel === "alarma" ? <BellRing size={14} aria-label="Alarma" /> : <AlarmClock size={14} aria-hidden />} {reminderLabel(n)}</span> : null}
            <span className="tiny dim block">{details}</span>
          </span>
        </button>
        {n.completed ? (
          <button type="button" onClick={() => updateNote.mutate({ id: n.id, completed: false })} className="btn btn-sm">Reabrir</button>
        ) : (
          <button type="button" aria-label={`Marcar hecha ${noteName(n)}`} onClick={() => finish(n)} className="btn btn-sm"><Check size={17} aria-hidden /> Hecha</button>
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
    <main className="page page-wide">
      <h1 className="title pt-4">Avisos</h1>
      <p className="small dim mt-1">{can("avisos") ? "Suenan aunque Atlas esté cerrada, y vuelven a ponerse solos si reinicias el teléfono." : "Atlas te avisa mientras está abierta. Cerrada no suena: para una hora crítica, pon también la alarma del teléfono."}</p>
      <PhoneNeeds state={state} only="avisos" />
      <div className="cols">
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
      </div>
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
    <main className="page page-wide">
      <div className="flex items-center gap-1 pt-2">
        <BackButton label="Volver a Ajustes" onClick={up} />
        <h1 className="title flex-1">Papelera</h1>
        {trashed.length > 0 ? <button type="button" onClick={() => setConfirmEmpty(true)} className="btn btn-sm btn-danger">Vaciar</button> : null}
      </div>
      {trashed.length > 0 ? (
        <>
          <p className="small dim mt-1">Se quedan aquí hasta que las borres. Restaurar devuelve cada nota a su bundle.</p>
          <div className="card list list-cols mt-3.5">
            {trashed.map((n) => {
              const bundle = state.bundles.find((b) => b.id === n.bundleId);
              return (
                <div key={n.id} className="p-3.5">
                  <p className="font-bold leading-snug" style={{ overflowWrap: "anywhere" }}>{noteName(n)}</p>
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
        <Confirm title="Borrar para siempre" message={`«${noteName(confirmOne)}» no se podrá recuperar.`} confirmLabel="Borrar" onCancel={() => setConfirmOne(null)} onConfirm={() => { deleteForever.mutate({ id: confirmOne.id }, { onSuccess: () => say("Nota borrada.", { undo: true }) }); setConfirmOne(null); }} />
      ) : null}
    </main>
  );
}

// ---------- Ajustes ----------

const dayStamp = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
/** Datos de este teléfono que no se copian solos: el respaldo los anota. */
export const phoneNotes = () => { const p = shellStatus(); return p ? { widgets: p.widgets, lock: p.lock, notifications: p.notifications } : undefined; };

export async function exportEverything(say: (t: string) => void, refresh?: () => void): Promise<void> {
  try {
    const { data } = await api.exportAll({ phone: phoneNotes() });
    const name = await saveJson(`atlas-respaldo-${dayStamp()}`, data);
    await api.saveSetting({ key: "lastBackup", value: String(Date.now()) });
    refresh?.();
    say(`Respaldo descargado: ${name}.`);
  } catch (e) {
    say(e instanceof Error ? e.message : "No se pudo hacer el respaldo.");
  }
}

const relativeDay = (at: number) => {
  const days = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 86_400_000);
  return days <= 0 ? "hoy" : days === 1 ? "ayer" : `hace ${days} días`;
};

// ---------- Lo que pide un toque en el teléfono ----------

/** Permisos y ajustes que solo la persona puede dar, y que un respaldo no puede llevar. */
export function PhoneNeeds({ state, only }: { state: State; only?: "avisos" }) {
  const [phone, setPhone] = useState<ShellStatus | null>(() => shellStatus());
  useEffect(() => {
    const again = () => { if (document.visibilityState === "visible") setPhone(shellStatus()); };
    document.addEventListener("visibilitychange", again);
    window.addEventListener("focus", again);
    const t = setInterval(again, 2000);
    return () => {
      document.removeEventListener("visibilitychange", again);
      window.removeEventListener("focus", again);
      clearInterval(t);
    };
  }, []);
  const saveSetting = useMut(api.saveSetting);
  if (!phone) return null;
  const s = state.settings;
  const usesReminders = state.notes.some((n) => !n.trashed && !n.completed && (n.reminderAt != null || n.reminderPersistent));
  const had = Number(s.phoneWidgets ?? "0");
  const needs = [
    ...(can("avisos") && usesReminders && !phone.notifications ? [{ key: "avisos", text: "Permitir que Atlas enseñe avisos. Sin eso no suena ninguno.", label: "Permitir", run: () => native()?.ask?.("avisos") }] : []),
    ...(can("avisos") && usesReminders && !phone.exact ? [{ key: "exacta", text: "Permitir la hora exacta, para que suenen a tiempo.", label: "Permitir", run: () => native()?.ask?.("exacta") }] : []),
    ...(can("avisos") && usesReminders && phone.notifications && !phone.battery && s.batteryAsked !== "si" ? [{ key: "bateria", text: "Dejar que Atlas trabaje sin límite de batería, si tu teléfono retrasa los avisos.", label: "Ver", run: () => { saveSetting.mutate({ key: "batteryAsked", value: "si" }); native()?.ask?.("bateria"); } }] : []),
    ...(!only && can("bloqueo") && s.appLock === "si" && !phone.lock ? [{ key: "bloqueo", text: phone.canLock ? "Volver a poner el bloqueo: cada teléfono guarda el suyo." : "Tu respaldo pedía bloqueo. Pon antes huella o PIN en los ajustes del teléfono.", label: phone.canLock ? "Poner" : "", run: () => native()?.setLock?.(true) }] : []),
    ...(!only && can("widgets") && had > 0 && phone.widgets === 0 ? [{ key: "widgets", text: `Poner otra vez ${had === 1 ? "tu widget" : `tus ${had} widgets`} en la pantalla de inicio.`, label: "Poner", run: () => native()?.pinWidget?.() }, { key: "sinwidgets", text: "O seguir sin widgets en este teléfono.", label: "Así está bien", run: () => saveSetting.mutate({ key: "phoneWidgets", value: "0" }) }] : []),
  ];
  if (needs.length === 0) return null;
  return (
    <div className="card mt-3 p-3.5" style={{ background: "var(--accent-soft)", borderColor: "transparent" }} role="status">
      <p className="section">{plural(needs.length, "cosa")} que solo tú puedes hacer</p>
      <div className="mt-1.5 space-y-1">
        {needs.map((n) => (
          <div key={n.key} className="flex items-center gap-3">
            <span className="small min-w-0 flex-1 py-1.5">{n.text}</span>
            {n.label ? <button type="button" onClick={() => { n.run(); setTimeout(() => setPhone(shellStatus()), 400); }} className="btn btn-sm">{n.label}</button> : null}
          </div>
        ))}
      </div>
    </div>
  );
}

const KIND_TEXT: Record<CopyInfo["kind"], string> = { dia: "Copia del día", migracion: "Antes de pasar tus fotos a su sitio nuevo", importar: "Antes de importar", restaurar: "Antes de restaurar" };

function CopiesList() {
  const [copies, setCopies] = useState<CopyInfo[] | null>(null);
  const [chosen, setChosen] = useState<CopyInfo | null>(null);
  const restore = useMut((a: { id: string }) => restoreCopy(a.id));
  const say = useSay();
  const load = () => void listCopies().then(setCopies, () => setCopies([]));
  useEffect(load, []);
  if (!copies) return <p className="small dim">Buscando copias…</p>;
  if (copies.length === 0) return <p className="small dim">Todavía no hay ninguna. La primera se hace sola al abrir Atlas mañana.</p>;
  return (
    <>
      <p className="small dim mb-2">Atlas guarda sola cómo estaba todo al empezar cada día, y conserva diez. Viven en este dispositivo: contra un teléfono perdido o roto, usa el respaldo.</p>
      <div className="card list">
        {copies.map((c) => (
          <div key={c.id} className="flex items-center gap-2 py-1.5 pl-3 pr-1.5">
            <span className="min-w-0 flex-1">
              <span className="block font-bold leading-snug">{KIND_TEXT[c.kind]}</span>
              <span className="tiny dim block">{formatDateTime(new Date(c.at).toISOString())} · {plural(c.bundles, "bundle")} y {plural(c.notes, "nota")}</span>
            </span>
            <button type="button" aria-label={`Descargar la copia del ${formatDateTime(new Date(c.at).toISOString())}`} onClick={() => void getCopy(c.id).then((x) => { if (x) return saveJson(`atlas-copia-${new Date(c.at).toISOString().slice(0, 10)}`, JSON.stringify({ app: "atlas", version: 2, ...(JSON.parse(x.data) as object) })).then((n) => say(`Descargado: ${n}.`)); }).catch(() => say("No se pudo descargar esa copia."))} className="icon-btn"><Download size={18} aria-hidden /></button>
            <button type="button" onClick={() => setChosen(c)} className="btn btn-sm">Restaurar</button>
          </div>
        ))}
      </div>
      {chosen ? (
        <Confirm title="Volver a esta copia" message={`Todo vuelve a como estaba el ${formatDateTime(new Date(chosen.at).toISOString())}: ${plural(chosen.bundles, "bundle")} y ${plural(chosen.notes, "nota")}. Lo de ahora queda guardado como otra copia.`} confirmLabel="Restaurar" onCancel={() => setChosen(null)} onConfirm={() => { restore.mutate({ id: chosen.id }, { onSuccess: () => { say("Copia restaurada."); load(); } }); setChosen(null); }} />
      ) : null}
    </>
  );
}

export function SettingsPage({ state }: { state: State }) {
  const saveSetting = useMut(api.saveSetting);
  const deleteTemplate = useMut(api.deleteTemplate);
  const fromTemplate = useMut(api.createBundleFromTemplate);
  const importData = useMut(async (a: { data: string; settings: Record<string, string> }) => { await keepBefore("importar"); return api.importData(a); });
  // Solo vuelve a leer los datos.
  const importRefresh = useMut((_: Record<string, never>) => Promise.resolve(null));
  const say = useSay();
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<{ data: string; bundles: number; notes: number; from: string } | null>(null);
  const [reading, setReading] = useState(false);
  const [restored, setRestored] = useState<string | null>(null);
  const [phone, setPhone] = useState(() => shellStatus());
  const [notice, setNotice] = useState("");
  const [guide, setGuide] = useState(false);
  const [confirmTpl, setConfirmTpl] = useState<{ id: number; name: string } | null>(null);
  const s = state.settings;
  const trashed = state.notes.filter((n) => n.trashed).length;
  const usage = useMemo(() => storage.usage(), [state]);
  const percent = Math.min(100, Math.round((usage.used / usage.limit) * 100));
  const attached = useMemo(() => state.notes.flatMap((n) => n.attachments), [state.notes]);
  const fileBytes = attached.reduce((m, a) => m + (a.size ?? 0), 0);
  const [room, setRoom] = useState<number | null>(null);
  useEffect(() => void navigator.storage?.estimate?.().then((e) => setRoom(e.quota != null && e.usage != null ? e.quota - e.usage : null)).catch(() => {}), []);
  const last = Math.max(Number(s.lastBackup ?? "0"), phone?.lastBackup ?? 0);
  const set = (key: string, value: string) => saveSetting.mutate({ key, value });

  const runImport = (data: string) => {
    const had = (JSON.parse(data) as { phone?: { widgets?: number } | null }).phone?.widgets ?? 0;
    // Va en el mismo guardado: uno aparte se llevaría el «Deshacer».
    importData.mutate({ data, settings: { phoneWidgets: String(phone ? had : 0) } }, {
      onSuccess: (r) => {
        const extra = r.skipped > 0 ? ` ${plural(r.skipped, "nota")} venía${r.skipped === 1 ? "" : "n"} sin bundle y no entr${r.skipped === 1 ? "ó" : "aron"}.` : "";
        const text = `${plural(r.bundles, "bundle")} y ${plural(r.notes, "nota")}.${extra}`;
        say(`Importado: ${text}`, { undo: true });
        // Un respaldo viejo trae las fotos dentro del texto: aquí pasan a su sitio.
        if (/"data:/.test(data)) setTimeout(() => void moveFilesOut().then((m) => { if (m.moved > 0) void refresh(); }), 9500);
        if (r.mode === "todo" && phone) setRestored(text);
      },
    });
  };
  const refresh = () => importRefresh.mutate({});
  const handleFile = async (file: File) => {
    setNotice("");
    setReading(true);
    try {
      const text = (await isZip(file)) ? await unpack(file) : await file.text();
      const parsed = JSON.parse(text.replace(/^\uFEFF/, "")) as { app?: string; kind?: string; bundles?: unknown[]; notes?: unknown[]; exportedAt?: string } | null;
      if (parsed?.app !== "atlas" && parsed?.app !== "atado") return setNotice("Ese archivo no es una exportación de Atlas.");
      if (!Array.isArray(parsed.bundles)) return setNotice("Ese archivo de Atlas está incompleto: no trae bundles. No se cambió nada.");
      if (parsed.kind === "bundle") runImport(text);
      else setPending({ data: text, bundles: parsed.bundles.length, notes: parsed.notes?.length ?? 0, from: parsed.exportedAt ?? "" });
    } catch (e) {
      setNotice(e instanceof SyntaxError ? "Ese archivo está dañado o a medias, y no se pudo leer. No se cambió nada." : `${e instanceof Error ? e.message : "Ese archivo no se pudo leer."} No se cambió nada.`);
    } finally {
      setReading(false);
    }
  };

  return (
    <main className="page page-wide">
      <h1 className="title pt-4">Ajustes</h1>

      <div className="cols">
      <section className="mt-5">
        <h2 className="section mb-2.5">Aspecto</h2>
        <div className="card space-y-4 p-3.5">
          <div>
            <span className="label">Tema</span>
            <Segmented label="Tema" value={s.theme ?? "sistema"} onChange={(v) => set("theme", v)} options={[{ value: "sistema", label: "Sistema" }, { value: "claro", label: "Claro" }, { value: "oscuro", label: "Oscuro" }, { value: "oled", label: "Negro" }]} />
            {(s.theme ?? "sistema") === "sistema" ? <Toggle label="De noche, negro del todo" hint="Cuando el teléfono pasa a oscuro." checked={s.nightOled === "si"} onChange={(v) => set("nightOled", v ? "si" : "no")} /> : null}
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

      <PhoneNeeds state={state} />

      <section className="mt-7">
        <h2 className="section">Respaldo</h2>
        <p className="small dim mb-2.5 mt-1">Tus notas viven solo en este dispositivo. Un respaldo guarda todo en un archivo (notas, fotos, papelera, plantillas, orden y ajustes), y con ese archivo Atlas queda igual aquí o en otro teléfono.</p>
        <div className="card p-3.5">
          <div className="grid gap-2 @[40rem]:grid-cols-2 @[56rem]:grid-cols-1">
            <button type="button" onClick={() => void exportEverything(say, refresh)} className="btn btn-main"><Download size={18} aria-hidden /> Exportar todo</button>
            <button type="button" onClick={() => fileRef.current?.click()} className="btn"><Upload size={18} aria-hidden /> Importar archivo</button>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,application/zip,.json,.zip"
            aria-label="Archivo de respaldo a importar"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleFile(file);
              e.target.value = "";
            }}
          />
          {notice ? <p className="error" role="alert">{notice}</p> : null}
          {reading ? <p className="small dim mt-2 font-semibold" role="status">Leyendo el respaldo…</p> : null}
          <p className="small mt-3 font-semibold">{last > 0 ? `Último respaldo: ${relativeDay(last)}.` : "Todavía no has hecho ningún respaldo."}</p>
          {can("copias") ? (
            <div className="mt-2 border-t pt-3" style={{ borderColor: "var(--border)" }}>
              <span className="label">Respaldo automático en el teléfono</span>
              <Segmented label="Respaldo automático" value={s.autoBackup ?? "diario"} onChange={(v) => set("autoBackup", v)} options={[{ value: "diario", label: "Cada día" }, { value: "semanal", label: "Cada semana" }, { value: "no", label: "No" }]} />
              <p className="tiny dim mt-1.5">Va a la carpeta Descargas/Atlas, donde quedan los 7 últimos{phone && phone.backups > 0 ? `; ahora hay ${phone.backups}` : ""}. Sigue ahí aunque desinstales la app. Cópialo fuera del teléfono de vez en cuando.</p>
            </div>
          ) : null}
          <div className="mt-4">
            <div className="small flex justify-between font-semibold"><span>Texto de tus notas</span><span>{percent < 1 ? "Menos del 1%" : `${percent}%`} de 5 MB</span></div>
            <div className="mt-1.5 h-2 overflow-hidden rounded-full" style={{ background: "var(--surface-alt)" }} role="meter" aria-label="Espacio del texto" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
              <div className="h-full rounded-full" style={{ width: `${Math.max(1, percent)}%`, background: percent > 80 ? "var(--danger)" : "var(--sage)" }} />
            </div>
            <p className="tiny dim mt-1.5">Las fotos y archivos van aparte: {sizeLabel(fileBytes)}{room != null ? `, y quedan ${sizeLabel(room)} libres para Atlas` : ""}.</p>
          </div>
        </div>
        <div className="mt-2.5"><Fold title="Copias de los últimos días" hint="Para volver atrás si algo sale mal"><CopiesList /></Fold></div>
      </section>

      <section className="mt-7">
        <h2 className="section mb-2.5">Notas</h2>
        <div className="card space-y-4 p-3.5">
          {([["swipeRight", "Deslizar a la derecha", "fijar"], ["swipeLeft", "Deslizar a la izquierda", "archivar"]] as const).map(([key, label, def]) => (
            <div key={key}>
              <label className="label" htmlFor={key}>{label}</label>
              <select id={key} value={s[key] ?? def} onChange={(e) => set(key, e.target.value)} className="field">
                <option value="nada">No hace nada</option>
                <option value="fijar">Fija la nota</option>
                <option value="completar">La marca hecha</option>
                <option value="recordar">Le pone un recordatorio</option>
                <option value="archivar">La archiva</option>
                <option value="papelera">La manda a la papelera</option>
              </select>
            </div>
          ))}
          <div>
            <span className="label">Fotos que añades</span>
            <Segmented label="Fotos que añades" value={s.photoQuality ?? "ligera"} onChange={(v) => set("photoQuality", v)} options={[{ value: "ligera", label: "Ligeras" }, { value: "original", label: "Originales" }]} />
            <p className="tiny dim mt-1.5">{s.photoQuality === "original" ? "Se guardan tal cual, con su peso y sus datos de lugar." : "Hasta 2048 píxeles: se ven bien y pesan mucho menos."}</p>
          </div>
          {can("enlaces") ? <Toggle label="Vista previa de los enlaces" hint="Atlas visita la página del enlace para traer su título y su imagen. Es lo único que Atlas pide a internet." checked={s.linkPreviews === "si"} onChange={(v) => set("linkPreviews", v ? "si" : "no")} /> : null}
        </div>
      </section>

      {phone ? (
        <section className="mt-7">
          <h2 className="section mb-2.5">En este teléfono</h2>
          <div className="card px-3.5 py-1.5">
            {can("bloqueo") ? (
              phone.canLock ? (
                <Toggle label="Pedir huella o PIN al abrir" hint="Usa el bloqueo de tu teléfono: Atlas no guarda ninguna clave." checked={phone.lock} onChange={(v) => { native()?.setLock?.(v); set("appLock", v ? "si" : "no"); const again = () => setPhone(shellStatus()); setTimeout(again, 300); setTimeout(again, 4000); }} />
              ) : <p className="small dim flex items-center gap-2 py-2.5"><Fingerprint size={18} aria-hidden /> Para bloquear Atlas, pon antes huella o PIN en los ajustes del teléfono.</p>
            ) : null}
            {can("widgets") ? (
              <button type="button" onClick={() => { if (!native()?.pinWidget?.()) say("Mantén tocada la pantalla de inicio, elige Widgets y busca Atlas."); }} className="flex min-h-12 w-full items-center gap-3 py-2 text-left font-semibold"><Smartphone size={19} aria-hidden style={{ color: "var(--accent-text)" }} /><span className="flex-1">Poner un widget en la pantalla de inicio</span><span className="tiny dim">{phone.widgets > 0 ? `${phone.widgets} puestos` : ""}</span></button>
            ) : null}
          </div>
        </section>
      ) : null}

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
          <button type="button" onClick={() => go({ name: "archivos" })} className="row font-bold">
            <Images size={20} aria-hidden style={{ color: "var(--accent-text)" }} />
            <span className="flex-1">Archivos</span>
            <span className="small dim">{plural(attached.length, "adjunto")}</span>
            <ChevronRight size={18} className="dim" aria-hidden />
          </button>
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
                <p><strong>Mover rápido.</strong> Desliza una nota a los lados, o mantenla tocada para elegir varias y cambiarlas juntas. Lo que hace cada lado se elige aquí en Ajustes.</p>
                <p><strong>Tablero.</strong> Convierte las etiquetas del bundle en columnas. Arrastra una nota por su asa, o elige la columna en su lista, y cambia de etiqueta.</p>
                <p><strong>Archivos.</strong> Una nota lleva fotos, videos, audios y documentos de hasta 100 MB cada uno.</p>
                <p><strong>Compartir con Atlas.</strong> Desde otra app, toca Compartir y elige Atlas: el texto, el enlace o las fotos se guardan en el bundle que digas.</p>
                <p><strong>Recordatorio.</strong> Una nota puede tener varios. Si se repite, al marcarlo hecho pasa a su próxima fecha.</p>
                <p><strong>Rueda.</strong> Descarga una nota, un bundle entero o el texto de la bandeja en nueve formatos.</p>
                <p><strong>Pantalla grande.</strong> En una tableta se ven a la vez los bundles, las notas y la nota abierta. Arrastra la línea que las separa para repartir el espacio, y arrastra una nota hasta otro bundle para mudarla (con el dedo, mantenla tocada antes de moverla).</p>
                <p><strong>Teclado.</strong> Ctrl+K busca en todo, Alt+N crea una nota, Alt con flecha arriba o abajo pasa a la nota de al lado y Alt con 1 a 4 cambia de sección. Al escribir: Ctrl+B, Ctrl+I, Ctrl+Z y Ctrl+F.</p>
                <p><strong>Lo que Atlas no hace.</strong> No sincroniza entre dispositivos: para pasar todo a otro, usa el respaldo.{can("avisos") ? "" : " Desde el navegador tampoco suena cerrada ni pone widgets; eso lo hace la app de Android al día."}</p>
              </div>
            ) : null}
          </div>
        </div>
        <p className="tiny dim text-center">Atlas {__ATLAS_VERSION__}{phone ? `, app de Android ${native()?.version?.() ?? ""}` : ""}</p>
      </section>
      </div>

      {pending ? (
        <Sheet title="Restaurar este respaldo" onClose={() => setPending(null)}>
          <p className="small">Trae {plural(pending.bundles, "bundle")} y {plural(pending.notes, "nota")}{pending.from ? `, del ${formatDateTime(pending.from)}` : ""}, con sus ajustes.</p>
          <p className="small dim mt-2">Lo que tienes ahora ({plural(state.bundles.length, "bundle")} y {plural(state.notes.length, "nota")}) sale, y queda una copia en «Copias de los últimos días».</p>
          <div className="mt-4 grid gap-2">
            <button type="button" onClick={() => void exportEverything(say, refresh)} className="btn"><Download size={18} aria-hidden /> Descargar respaldo antes</button>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setPending(null)} className="btn">Cancelar</button>
              <button type="button" onClick={() => { runImport(pending.data); setPending(null); }} className="btn btn-danger-full">Reemplazar todo</button>
            </div>
          </div>
        </Sheet>
      ) : null}
      {restored ? (
        <Sheet title="Tu respaldo está de vuelta" icon={<Check size={21} aria-hidden />} onClose={() => setRestored(null)}>
          <p className="small">{restored} Los avisos se programan solos.</p>
          <PhoneNeeds state={state} />
          <button type="button" onClick={() => setRestored(null)} className="btn btn-main mt-4 w-full">Listo</button>
        </Sheet>
      ) : null}
      {confirmTpl ? (
        <Confirm title={`Borrar «${confirmTpl.name}»`} message="Los bundles que ya creaste con ella se quedan." confirmLabel="Borrar plantilla" onCancel={() => setConfirmTpl(null)} onConfirm={() => { deleteTemplate.mutate({ id: confirmTpl.id }, { onSuccess: () => say("Plantilla borrada.", { undo: true }) }); setConfirmTpl(null); }} />
      ) : null}
    </main>
  );
}
