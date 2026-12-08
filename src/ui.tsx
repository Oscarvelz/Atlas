import { useState, type CSSProperties, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
Baby, BookOpen, Briefcase, Camera, ChefHat, Clapperboard, Code, Dog,
Dumbbell, Folder, Gamepad2, Gift, GraduationCap, Heart, Home, Leaf,
Lightbulb, Music, NotebookPen, Plane, ShoppingCart, Star, Wallet, Wrench,
FileQuestion, X, type LucideIcon,
} from "lucide-react";

export const BUNDLE_ICON_MAP: Record<string, LucideIcon> = {
  NotebookPen, ChefHat, Clapperboard, BookOpen, Briefcase, Home, Heart,
  Dumbbell, Music, ShoppingCart, Plane, Wallet, GraduationCap, Lightbulb,
  Star, Folder, Camera, Code, Baby, Dog, Wrench, Leaf, Gamepad2, Gift,
};

export function BundleIconView({
  name,
  size = 22,
  color,
}: {
  name: string;
  size?: number;
  color?: string;
}) {
  const Icon = BUNDLE_ICON_MAP[name] ?? FileQuestion;
  return <Icon size={size} color={color} aria-hidden />;
}

export function useMut<TArgs, TRes>(fn: (args: TArgs) => Promise<TRes>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["state"] }),
  });
}

export function Sheet({
  title,
  onClose,
  children,
  wide,
  icon,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
  icon?: ReactNode;
}) {
  return (
    <div
      className="fixed inset-0 z-40 flex items-end justify-center bg-black/45 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        className={`sheet-in max-h-[88vh] w-full overflow-y-auto rounded-t-3xl p-4 pb-6 sm:rounded-3xl ${wide ? "sm:max-w-2xl" : "sm:max-w-md"}`}
        style={{ background: "var(--surface)", color: "var(--text)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="flex items-center gap-2.5 text-lg font-extrabold">
            {icon ? (
              <span
                className="flex items-center justify-center rounded-full p-2"
                style={{ background: "var(--surface-alt)", color: "var(--accent)" }}
                aria-hidden
              >
                {icon}
              </span>
            ) : null}
            {title}
          </h2>
          <button
            type="button"
            aria-label="Cerrar"
            onClick={onClose}
            className="flex items-center justify-center rounded-full p-1"
            style={{ background: "var(--surface-alt)" }}
          >
            <X size={20} aria-hidden />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Confirm({
  title,
  message,
  confirmLabel,
  onConfirm,
  onCancel,
  icon,
}: {
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  icon?: ReactNode;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-5"
      role="alertdialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className="sheet-in w-full max-w-sm rounded-3xl p-5"
        style={{ background: "var(--surface)", color: "var(--text)" }}
      >
        <h2 className="flex items-center gap-2.5 text-lg font-extrabold">
          {icon ? (
            <span
              className="flex items-center justify-center rounded-full p-2"
              style={{ background: "var(--surface-alt)", color: "var(--danger)" }}
              aria-hidden
            >
              {icon}
            </span>
          ) : null}
          {title}
        </h2>
        <p className="mt-2 text-sm" style={{ color: "var(--dim)" }}>
          {message}
        </p>
        <div className="mt-5 flex gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 rounded-full px-4 py-2 font-bold"
            style={{ background: "var(--surface-alt)" }}
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="flex-1 rounded-full px-4 py-2 font-bold text-white"
            style={{ background: "var(--danger)" }}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export function ColorRow({
  value,
  onChange,
  colors,
  label,
}: {
  value: string;
  onChange: (c: string) => void;
  colors: string[];
  label: string;
}) {
  const [hex, setHex] = useState(value);
  return (
    <div>
      <span className="mb-2 block text-sm font-bold">{label}</span>
      <div className="flex flex-wrap items-center gap-2">
        {colors.map((c) => (
          <button
            key={c}
            type="button"
            aria-label={`Color ${c}`}
            onClick={() => {
              onChange(c);
              setHex(c);
            }}
            className="h-9 w-9 rounded-full"
            style={{
              background: c,
              outline: value.toLowerCase() === c.toLowerCase() ? "3px solid var(--text)" : "2px solid var(--border)",
              outlineOffset: 2,
            }}
          />
        ))}
        <label className="flex items-center gap-2 text-sm">
          <span style={{ color: "var(--dim)" }}>Hex</span>
          <input
            aria-label="Código de color hexadecimal"
            value={hex}
            onChange={(e) => {
              setHex(e.target.value);
              if (/^#[0-9a-fA-F]{6}$/.test(e.target.value)) onChange(e.target.value);
            }}
            className="w-24 rounded-lg px-2 py-1"
            style={{ background: "var(--surface-alt)", border: "1px solid var(--border)" }}
            placeholder="#b6491f"
          />
        </label>
      </div>
    </div>
  );
}

export function IconGrid({
  value,
  onChange,
  color,
}: {
  value: string;
  onChange: (icon: string) => void;
  color: string;
}) {
  return (
    <div>
      <span className="mb-2 block text-sm font-bold">Icono</span>
      <div className="grid grid-cols-6 gap-2">
        {Object.keys(BUNDLE_ICON_MAP).map((name) => (
          <button
            key={name}
            type="button"
            aria-label={`Icono ${name}`}
            aria-pressed={value === name}
            onClick={() => onChange(name)}
            className="flex items-center justify-center rounded-xl py-2"
            style={{
              background: value === name ? color : "var(--surface-alt)",
              color: value === name ? "#fff" : "var(--text)",
            }}
          >
            <BundleIconView name={name} size={20} color={value === name ? "#fff" : undefined} />
          </button>
        ))}
      </div>
    </div>
  );
}

export function Toggle({
  label,
  checked,
  onChange,
  hint,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  hint?: string;
}) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3 py-2">
      <span>
        <span className="block text-sm font-semibold">{label}</span>
        {hint ? (
          <span className="block text-xs" style={{ color: "var(--dim)" }}>
            {hint}
          </span>
        ) : null}
      </span>
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="h-6 w-6 shrink-0 accent-[var(--accent)]"
      />
    </label>
  );
}

export const inputStyle: CSSProperties = {
  background: "var(--surface-alt)",
  border: "1px solid var(--border)",
  color: "var(--text)",
};

export const primaryBtn: CSSProperties = {
  background: "var(--accent)",
  color: "#fff",
};

export const ghostBtn: CSSProperties = {
  background: "var(--surface-alt)",
  color: "var(--text)",
};
