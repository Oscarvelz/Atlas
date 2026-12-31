import {
  createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Apple, ArrowLeft, ChevronDown, Baby, Bath, Bed, Bike, BookOpen, Bookmark, Brain, Briefcase, Bus, Cake, Calculator,
  CalendarDays, Camera, Car, Cat, ChefHat, Church, Clapperboard, Code, Coffee, CreditCard, Dog, Dumbbell,
  FileQuestion, Fish, FlaskConical, Flower2, Folder, Gamepad2, Gift, GraduationCap, Hammer, Headphones, Heart,
  Home, KeyRound, Languages, Laptop, Leaf, Lightbulb, ListTodo, MapPin, MessageCircle, Moon, Mountain, Music,
  Newspaper, NotebookPen, Package, Palette, PartyPopper, PenLine, Phone, PiggyBank, Pill, Pizza, Plane, Receipt,
  Shield, Shirt, ShoppingCart, Star, Stethoscope, Store, Sun, Target, TreePine, Trophy, Tv, Users, Wallet, Wrench,
  X,
  type LucideIcon,
} from "lucide-react";
import { api, storage, type UndoPoint } from "./api";
import { inkOn } from "./lib";
import { useOverlay } from "./nav";
import { Over } from "./Over";

export const BUNDLE_ICON_MAP: Record<string, LucideIcon> = {
  NotebookPen, ChefHat, Clapperboard, BookOpen, Briefcase, Home, Heart, Dumbbell, Music, ShoppingCart, Plane,
  Wallet, GraduationCap, Lightbulb, Star, Folder, Camera, Code, Baby, Dog, Wrench, Leaf, Gamepad2, Gift, Brain,
  Stethoscope, Pill, Users, MessageCircle, CalendarDays, ListTodo, Target, Trophy, Bookmark, FlaskConical,
  Calculator, Languages, PenLine, Newspaper, Tv, Headphones, Palette, Car, Bike, Bus, MapPin, Mountain, TreePine,
  Flower2, Sun, Moon, Coffee, Pizza, Apple, Shirt, Bed, Bath, Cat, Fish, PartyPopper, Cake, CreditCard, PiggyBank,
  Receipt, Store, Package, Phone, Laptop, KeyRound, Shield, Hammer, Church,
};
const ICON_NAMES: Record<string, string> = {
  NotebookPen: "cuaderno", ChefHat: "cocina", Clapperboard: "cine", BookOpen: "libro", Briefcase: "trabajo",
  Home: "casa", Heart: "corazón", Dumbbell: "ejercicio", Music: "música", ShoppingCart: "compras", Plane: "viaje",
  Wallet: "cartera", GraduationCap: "estudio", Lightbulb: "idea", Star: "estrella", Folder: "carpeta",
  Camera: "cámara", Code: "código", Baby: "bebé", Dog: "perro", Wrench: "herramienta", Leaf: "hoja",
  Gamepad2: "juego", Gift: "regalo", Brain: "mente", Stethoscope: "salud", Pill: "medicina", Users: "personas",
  MessageCircle: "conversación", CalendarDays: "calendario", ListTodo: "tareas", Target: "meta", Trophy: "logro",
  Bookmark: "marcador", FlaskConical: "ciencia", Calculator: "cálculo", Languages: "idiomas", PenLine: "escritura",
  Newspaper: "noticias", Tv: "televisión", Headphones: "audífonos", Palette: "arte", Car: "auto",
  Bike: "bicicleta", Bus: "autobús", MapPin: "lugar", Mountain: "montaña", TreePine: "árbol", Flower2: "flor",
  Sun: "sol", Moon: "luna", Coffee: "café", Pizza: "pizza", Apple: "manzana", Shirt: "ropa", Bed: "descanso",
  Bath: "baño", Cat: "gato", Fish: "pez", PartyPopper: "fiesta", Cake: "cumpleaños", CreditCard: "tarjeta",
  PiggyBank: "ahorro", Receipt: "recibo", Store: "tienda", Package: "paquete", Phone: "teléfono",
  Laptop: "computadora", KeyRound: "llave", Shield: "seguridad", Hammer: "martillo", Church: "iglesia",
};

export function BundleIconView({ name, size = 22 }: { name: string; size?: number }) {
  const Icon = BUNDLE_ICON_MAP[name] ?? FileQuestion;
  return <Icon size={size} aria-hidden />;
}

// ---------- Avisos breves ----------

interface ToastData { id: number; text: string; undo?: UndoPoint; action?: { label: string; run: () => void }; sticky?: boolean }
type Say = (text: string, opts?: { undo?: boolean; action?: ToastData["action"]; sticky?: boolean }) => void;
const ToastContext = createContext<Say>(() => {});
export const useSay = () => useContext(ToastContext);

export function ToastHost({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ToastData | null>(null);
  const queryClient = useQueryClient();
  const seq = useRef(0);
  const say = useCallback<Say>((text, opts = {}) => {
    const undo = opts.undo ? (api.lastChange() ?? undefined) : undefined;
    setToast({ id: ++seq.current, text, undo, action: opts.action, sticky: opts.sticky });
  }, []);
  // Un «Deshacer» vale hasta el siguiente cambio: después borraría trabajo.
  useEffect(() => storage.onChange(() => setToast((t) => (t?.undo ? null : t))), []);
  useEffect(() => {
    if (!toast || toast.sticky) return;
    const t = setTimeout(() => setToast(null), toast.undo || toast.action ? 9000 : 4500);
    return () => clearTimeout(t);
  }, [toast]);
  return (
    <ToastContext.Provider value={say}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toast ? (
          <div key={toast.id} className="toast">
            <span className="py-1.5">{toast.text}</span>
            {toast.undo ? (
              <button
                type="button"
                onClick={() => {
                  const point = toast.undo!;
                  void api.undo(point).then(({ ok }) => {
                    void queryClient.invalidateQueries({ queryKey: ["state"] });
                    say(ok ? "Deshecho." : "Ya hubo otro cambio; no se puede deshacer.");
                  });
                }}
              >
                Deshacer
              </button>
            ) : null}
            {toast.action ? (
              <button type="button" onClick={() => { setToast(null); toast.action!.run(); }}>
                {toast.action.label}
              </button>
            ) : null}
            <button type="button" aria-label="Cerrar aviso" className="flex items-center justify-center" onClick={() => setToast(null)}>
              <X size={16} aria-hidden />
            </button>
          </div>
        ) : null}
      </div>
    </ToastContext.Provider>
  );
}

/**
 * Un cambio de datos. El resultado llega aunque la ventana que lo pidió ya se
 * haya cerrado, y cuando llega la pantalla ya enseña los datos nuevos.
 */
export function useMut<TArgs, TRes>(fn: (args: TArgs) => Promise<TRes>) {
  const queryClient = useQueryClient();
  const say = useSay();
  const fnRef = useRef(fn);
  fnRef.current = fn;
  return useMemo(
    () => ({
      mutate(args: TArgs, opts?: { onSuccess?: (result: TRes) => void }) {
        fnRef.current(args).then(
          async (result) => {
            await queryClient.invalidateQueries({ queryKey: ["state"] });
            opts?.onSuccess?.(result);
          },
          (e) => say(e instanceof Error ? e.message : "No se pudo completar la acción."),
        );
      },
    }),
    [queryClient, say],
  );
}

// ---------- Ventanas ----------

const FOCUSABLE = 'button:not(:disabled),[href],input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex="0"]';

export function useDialog(onClose: () => void) {
  useOverlay(onClose);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    ref.current?.focus({ preventScroll: true });
    const html = document.documentElement;
    const old = html.style.overflow;
    html.style.overflow = "hidden";
    return () => {
      html.style.overflow = old;
      before?.focus?.({ preventScroll: true });
    };
  }, []);
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== "Tab" || !ref.current) return;
    const items = [...ref.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
    const first = items[0], last = items[items.length - 1];
    if (!first || !last) return;
    if (e.shiftKey && (document.activeElement === first || document.activeElement === ref.current)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };
  return { ref, onKeyDown };
}

export function Sheet({ title, onClose, children, wide, icon }: {
  title: string; onClose: () => void; children: ReactNode; wide?: boolean; icon?: ReactNode;
}) {
  const { ref, onKeyDown } = useDialog(onClose);
  return (
    <Over><div className="veil" role="dialog" aria-modal="true" aria-label={title} onClick={onClose}>
      <div ref={ref} tabIndex={-1} onKeyDown={onKeyDown} className={`sheet ${wide ? "sheet-wide" : ""}`} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3 px-4 pb-3 pt-3.5">
          {icon ? <span style={{ color: "var(--accent-text)" }}>{icon}</span> : null}
          <h2 className="section min-w-0 flex-1" style={{ overflowWrap: "anywhere" }}>{title}</h2>
          <button type="button" aria-label="Cerrar" onClick={onClose} className="icon-btn -mr-1.5">
            <X size={20} aria-hidden />
          </button>
        </div>
        <div className="sheet-body">{children}</div>
      </div>
    </div></Over>
  );
}

export function Confirm({ title, message, confirmLabel, onConfirm, onCancel }: {
  title: string; message: string; confirmLabel: string; onConfirm: () => void; onCancel: () => void;
}) {
  const { ref, onKeyDown } = useDialog(onCancel);
  return (
    <Over><div className="veil" style={{ zIndex: 50, alignItems: "center", padding: "1.25rem" }} role="alertdialog" aria-modal="true" aria-label={title} onClick={onCancel}>
      <div ref={ref} tabIndex={-1} onKeyDown={onKeyDown} className="sheet p-5" style={{ maxWidth: "24rem", borderRadius: 20 }} onClick={(e) => e.stopPropagation()}>
        <h2 className="section" style={{ overflowWrap: "anywhere" }}>{title}</h2>
        <p className="small dim mt-2">{message}</p>
        <div className="mt-5 grid grid-cols-2 gap-2.5">
          <button type="button" onClick={onCancel} className="btn">Cancelar</button>
          <button type="button" onClick={onConfirm} className="btn btn-danger-full">{confirmLabel}</button>
        </div>
      </div>
    </div></Over>
  );
}

export function MenuRow({ icon, label, onClick, danger, disabled }: {
  icon: ReactNode; label: string; onClick: () => void; danger?: boolean; disabled?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="row -mx-2 rounded-xl font-semibold disabled:opacity-40"
      style={{ width: "calc(100% + 1rem)", padding: "0.5rem", color: danger ? "var(--danger)" : "var(--text)" }}
    >
      <span className={danger ? "" : "dim"}>{icon}</span>
      {label}
    </button>
  );
}

// ---------- Controles ----------

const COLOR_NAMES: Record<string, string> = {
  "#b6491f": "terracota", "#c98a2d": "ocre", "#5f7a5a": "salvia", "#2f6f6a": "verde azulado", "#33658a": "azul",
  "#7a5fa0": "violeta", "#a03d63": "granate", "#6b4f2e": "café", "#4a6741": "bosque", "#8a3324": "ladrillo",
  "#546e7a": "pizarra", "#795548": "cacao",
};

export function ColorRow({ value, onChange, colors, label }: {
  value: string; onChange: (c: string) => void; colors: string[]; label: string;
}) {
  const [hex, setHex] = useState(value);
  useEffect(() => setHex(value), [value]);
  const valid = /^#[0-9a-fA-F]{6}$/.test(hex);
  return (
    <div>
      <span className="label">{label}</span>
      <div className="grid grid-cols-6 gap-2" role="radiogroup" aria-label={label}>
        {colors.map((c) => {
          const on = value.toLowerCase() === c.toLowerCase();
          return (
            <button key={c} type="button" role="radio" aria-checked={on} aria-label={`Color ${COLOR_NAMES[c] ?? c}`} onClick={() => onChange(c)} className="h-11 rounded-xl" style={{ background: c, boxShadow: on ? "0 0 0 2px var(--surface), 0 0 0 4.5px var(--text)" : "none" }} />
          );
        })}
      </div>
      <label className="mt-3 flex items-center gap-3 text-sm">
        <span className="dim shrink-0">Otro color</span>
        <input
          aria-label="Código de color hexadecimal"
          value={hex}
          onChange={(e) => {
            const v = e.target.value.trim();
            setHex(v);
            if (/^#[0-9a-fA-F]{6}$/.test(v)) onChange(v);
          }}
          className="field max-w-32"
          placeholder="#b6491f"
        />
        {valid ? null : <span className="tiny" style={{ color: "var(--danger)" }}>Seis cifras, como #b6491f</span>}
      </label>
    </div>
  );
}

export function IconGrid({ value, onChange, color }: { value: string; onChange: (icon: string) => void; color: string }) {
  const names = Object.keys(BUNDLE_ICON_MAP);
  // Se abre entera sola si el icono de ahora está más abajo.
  const [all, setAll] = useState(names.indexOf(value) >= 24);
  return (
    <div>
      <span className="label">Icono</span>
      <div className="grid grid-cols-6 gap-2 @[28rem]:grid-cols-8" role="radiogroup" aria-label="Icono">
        {(all ? names : names.slice(0, 24)).map((name) => {
          const on = value === name;
          return (
            <button key={name} type="button" role="radio" aria-checked={on} aria-label={`Icono ${ICON_NAMES[name] ?? name}`} onClick={() => onChange(name)} className="flex h-11 items-center justify-center rounded-xl" style={{ background: on ? color : "var(--surface-alt)", color: on ? inkOn(color) : "var(--text)" }}>
              <BundleIconView name={name} size={20} />
            </button>
          );
        })}
      </div>
      <button type="button" aria-expanded={all} onClick={() => setAll(!all)} className="btn btn-sm btn-plain -ml-3 mt-1">{all ? "Ver menos iconos" : `Ver los ${names.length} iconos`}</button>
    </div>
  );
}

export function Toggle({ label, checked, onChange, hint }: {
  label: string; checked: boolean; onChange: (v: boolean) => void; hint?: string;
}) {
  return (
    <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)} className="flex min-h-12 w-full items-center justify-between gap-4 py-2 text-left">
      <span className="min-w-0">
        <span className="block text-[0.9375rem] font-semibold leading-snug">{label}</span>
        {hint ? <span className="tiny dim mt-0.5 block">{hint}</span> : null}
      </span>
      <span className="switch" aria-hidden />
    </button>
  );
}

/** Sección que se abre y se cierra dentro de una ventana larga. */
export function Fold({ title, hint, startOpen = false, children }: { title: string; hint?: string; startOpen?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(startOpen);
  return (
    <section className="rounded-2xl border" style={{ borderColor: "var(--border)" }}>
      <button type="button" aria-expanded={open} aria-label={`${title}, sección`} onClick={() => setOpen(!open)} className="flex min-h-14 w-full items-center gap-3 px-3.5 py-2 text-left">
        <span className="min-w-0 flex-1">
          <span className="section block">{title}</span>
          {hint && !open ? <span className="tiny dim block" style={{ overflowWrap: "anywhere" }}>{hint}</span> : null}
        </span>
        <ChevronDown size={19} aria-hidden className="dim shrink-0" style={{ transform: open ? "rotate(180deg)" : "none", transition: "transform 160ms" }} />
      </button>
      {open ? <div className="px-3.5 pb-4 pt-1">{children}</div> : null}
    </section>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label }: {
  value: T; options: { value: T; label: string; icon?: ReactNode; name?: string }[]; onChange: (v: T) => void; label: string;
}) {
  return (
    <div className="segs" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} aria-label={o.name} title={o.name} onClick={() => onChange(o.value)} className="seg">
          {o.icon}
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Field({ label, error, children }: { label: string; error?: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div>
      <label className="label" htmlFor={id}>{label}</label>
      {children(id)}
      {error ? <p className="error" role="alert">{error}</p> : null}
    </div>
  );
}

export function BackButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="icon-btn -ml-2.5">
      <ArrowLeft size={22} aria-hidden />
    </button>
  );
}

export const tagStyle = (color: string) => ({ "--t": color, "--t-ink": inkOn(color), "--t-soft": `color-mix(in srgb, ${color} 45%, var(--text))` }) as CSSProperties;

// ---------- Cubierta ----------

/** Curvas de nivel propias de cada bundle: el mismo número da el mismo mapa. */
function contourPaths(seed: number): string[] {
  let x = (seed * 2654435761) >>> 0 || 1;
  const rnd = () => {
    x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0;
    return x / 4294967296;
  };
  const cx = 130 + rnd() * 90, cy = 20 + rnd() * 90;
  const waves = [2, 3, 5].map((n) => ({ n, a: (0.2 * rnd() + 0.06) / Math.sqrt(n / 2), f: rnd() * 6.283 }));
  const out: string[] = [];
  for (let k = 1; k <= 11; k++) {
    const r = 9 + k * 15;
    const pts: string[] = [];
    for (let i = 0; i <= 60; i++) {
      const t = (i / 60) * 2 * Math.PI;
      const m = 1 + waves.reduce((s, q) => s + q.a * Math.sin(q.n * t + q.f + k * 0.07), 0);
      pts.push(`${(cx + Math.cos(t) * r * m * 1.25).toFixed(1)} ${(cy + Math.sin(t) * r * m).toFixed(1)}`);
    }
    out.push(`M${pts.join("L")}Z`);
  }
  return out;
}

export function Contours({ seed }: { seed: number }) {
  const paths = useMemo(() => contourPaths(seed), [seed]);
  return (
    <svg className="contours" viewBox="0 0 240 150" preserveAspectRatio="xMidYMid slice" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
      {paths.map((d, i) => <path key={i} d={d} />)}
    </svg>
  );
}

export const coverStyle = (color: string) => ({ "--c": color, "--c-ink": inkOn(color) }) as CSSProperties;
