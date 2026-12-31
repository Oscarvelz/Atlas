import { useState } from "react";
import { AlarmClock, Bell, BellRing, Plus, Trash2 } from "lucide-react";
import { api, remindersOf, type ReminderDto } from "./api";
import { formatDateTime, isOverdue, noteName, repeatLabel, WEEK_DAYS, type Note } from "./lib";
import { native } from "./nav";
import { can, shellStatus } from "./shell";
import { Field, Segmented, Sheet, Toggle, useMut } from "./ui";

export const LEVELS = [
  { value: "silencioso", label: "Discreto" },
  { value: "normal", label: "Normal" },
  { value: "alarma", label: "Alarma" },
];
const LEVEL_HINT: Record<string, string> = {
  silencioso: "Aparece sin sonido.",
  normal: "Suena una vez, como un mensaje.",
  alarma: "Suena fuerte y no se va hasta que lo atiendas.",
};

const inputValue = (at: number) => new Date(at - new Date(at).getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
const soon = (days: number, hour?: number) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  if (hour != null) d.setHours(hour, 0, 0, 0);
  else d.setSeconds(0, 0);
  return d.getTime();
};
const fresh = (at: number): ReminderDto => ({ at, repeat: "ninguna", days: [], level: "normal" });

function QuickTimes({ onPick }: { onPick: (at: number) => void }) {
  return (
    <div className="grid grid-cols-2 gap-2 quick @[26rem]:grid-cols-4">
      <button type="button" onClick={() => onPick(Date.now() + 3_600_000)} className="btn btn-sm">En una hora</button>
      <button type="button" onClick={() => onPick(soon(1, 9))} className="btn btn-sm">Mañana, 9:00</button>
      <button type="button" onClick={() => onPick(soon(1))} className="btn btn-sm">Mañana a esta hora</button>
      <button type="button" onClick={() => onPick(soon(7))} className="btn btn-sm">En una semana</button>
    </div>
  );
}

function ReminderForm({ value, onChange, onRemove }: { value: ReminderDto; onChange: (r: ReminderDto) => void; onRemove: () => void }) {
  const toggle = (d: number) => onChange({ ...value, days: value.days.includes(d) ? value.days.filter((x) => x !== d) : [...value.days, d] });
  return (
    <div className="space-y-3 border-t pt-3" style={{ borderColor: "var(--border)" }}>
      <div className="grid gap-3 @[26rem]:grid-cols-2">
        <Field label="Fecha y hora">
          {(id) => <input id={id} type="datetime-local" value={inputValue(value.at)} onChange={(e) => (e.target.value ? onChange({ ...value, at: new Date(e.target.value).getTime() }) : onRemove())} className="field" />}
        </Field>
        <Field label="Repetir">
          {(id) => (
            <select id={id} value={value.repeat} onChange={(e) => onChange({ ...value, repeat: e.target.value, days: [] })} className="field">
              <option value="ninguna">No se repite</option>
              <option value="diaria">Cada día</option>
              <option value="semanal">Cada semana</option>
              <option value="mensual">Cada mes</option>
              <option value="anual">Cada año</option>
            </select>
          )}
        </Field>
      </div>
      {value.repeat === "semanal" ? (
        <div role="group" aria-label="Días de la semana">
          <span className="label">Qué días (sin elegir, el de la fecha)</span>
          <div className="-mx-1 grid grid-cols-7 gap-0.5">
            {[1, 2, 3, 4, 5, 6, 0].map((d) => <button key={d} type="button" aria-pressed={value.days.includes(d)} aria-label={WEEK_DAYS[d]} onClick={() => toggle(d)} className="day">{WEEK_DAYS[d]!.slice(0, 2)}</button>)}
          </div>
        </div>
      ) : null}
      {value.repeat === "mensual" ? (
        <div role="group" aria-label="Días del mes">
          <span className="label">Qué días (sin elegir, el de la fecha)</span>
          <div className="-mx-1 grid grid-cols-7 gap-0.5">
            {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => <button key={d} type="button" aria-pressed={value.days.includes(d)} aria-label={`Día ${d}`} onClick={() => toggle(d)} className="day">{d}</button>)}
          </div>
        </div>
      ) : null}
      <div>
        <span className="label">Cómo avisa</span>
        <Segmented label="Cómo avisa" value={value.level} onChange={(level) => onChange({ ...value, level })} options={LEVELS} />
        <p className="tiny dim mt-1.5">{can("avisos") ? LEVEL_HINT[value.level] : "El nivel cuenta en la app de Android al día. Aquí Atlas avisa solo mientras está abierta."}</p>
      </div>
      <button type="button" onClick={onRemove} className="btn btn-sm btn-danger"><Trash2 size={16} aria-hidden /> Quitar este recordatorio</button>
    </div>
  );
}

export function ReminderEditor({ note }: { note: Note }) {
  const setReminders = useMut(api.setReminders);
  const updateNote = useMut(api.updateNote);
  const all = remindersOf(note);
  const [open, setOpen] = useState<number | null>(null);
  const late = isOverdue(note);

  const put = (reminders: ReminderDto[], focus?: number) =>
    setReminders.mutate({ noteId: note.id, reminders }, {
      onSuccess: () => {
        // La lista va por fecha: el que se editaba puede haber cambiado de sitio.
        if (focus != null) setOpen(reminders.map((r) => r.at).sort((a, b) => a - b).indexOf(focus));
        askNotifications();
      },
    });
  const add = (at: number) => put([...all, fresh(at)], at);

  return (
    <>
      {all.length === 0 ? <div className="mt-2.5"><QuickTimes onPick={add} /></div> : (
        <div className="mt-2.5 space-y-2">
          {all.map((r, i) => {
            const past = r.at < Date.now() && !note.completed;
            const rep = repeatLabel(r.repeat, r.days);
            return (
              <div key={i} className="rounded-xl px-3 pb-1" style={{ background: "var(--surface-alt)" }}>
                <button type="button" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)} className="flex min-h-12 w-full items-center gap-2.5 text-left">
                  {r.level === "alarma" ? <BellRing size={18} aria-label="Alarma" style={{ color: "var(--accent-text)" }} /> : <AlarmClock size={18} aria-hidden className="dim" />}
                  <span className="min-w-0 flex-1">
                    <span className="block font-bold" style={{ color: past ? "var(--danger)" : undefined }}>{formatDateTime(new Date(r.at).toISOString())}{past ? ", vencido" : note.completed ? ", hecho" : ""}</span>
                    {rep ? <span className="tiny dim block">{rep}</span> : null}
                  </span>
                  <span className="small font-bold" style={{ color: "var(--accent-text)" }}>{open === i ? "Cerrar" : "Cambiar"}</span>
                </button>
                {open === i ? <div className="pb-2"><ReminderForm value={r} onChange={(x) => put(all.map((y, k) => (k === i ? x : y)), x.at)} onRemove={() => { setOpen(null); put(all.filter((_, k) => k !== i)); }} /></div> : null}
              </div>
            );
          })}
          {late ? <button type="button" onClick={() => updateNote.mutate({ id: note.id, completed: true })} className="btn btn-sm">Marcar hecho</button> : null}
          <button type="button" onClick={() => add(soon(1, 9))} className="btn btn-sm btn-plain -ml-2"><Plus size={16} aria-hidden /> Otro recordatorio</button>
        </div>
      )}
      <Toggle
        label="Permanente"
        hint={can("avisos") ? "Se queda fija en las notificaciones y arriba en Avisos hasta que la marques hecha." : "Se queda arriba en Avisos, con fecha o sin ella, hasta que la marques hecha."}
        checked={note.reminderPersistent}
        onChange={(v) => updateNote.mutate({ id: note.id, reminderPersistent: v, ...(v ? { completed: false } : {}) }, { onSuccess: () => { if (v) askNotifications(); } })}
      />
    </>
  );
}

/** El permiso se pide cuando hace falta: al poner el primer aviso. */
function askNotifications(): void {
  if (can("avisos") && shellStatus()?.notifications === false) native()?.ask?.("avisos");
}

export function ReminderSection({ note }: { note: Note }) {
  return (
    <section className="card mt-3 p-3.5">
      <h2 className="section flex items-center gap-2"><Bell size={18} aria-hidden className="dim" /> Recordatorio</h2>
      <ReminderEditor note={note} />
    </section>
  );
}

export function ReminderSheet({ note, onClose }: { note: Note; onClose: () => void }) {
  return (
    <Sheet title={`Recordatorio de ${noteName(note)}`} icon={<Bell size={20} aria-hidden />} onClose={onClose}>
      <ReminderEditor note={note} />
      <button type="button" onClick={onClose} className="btn btn-main mt-3 w-full">Listo</button>
    </Sheet>
  );
}
