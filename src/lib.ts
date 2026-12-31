import type { ApiResponse } from "./api";
import type { api } from "./api";

export type State = ApiResponse<typeof api, "getState">;
export type Bundle = State["bundles"][number];
export type Note = State["notes"][number];
export type Tag = State["tags"][number];
export type Group = State["groups"][number];
export type TagAction = Tag["actions"][number];

export const BUNDLE_COLORS = [
  "#b6491f", "#c98a2d", "#5f7a5a", "#2f6f6a", "#33658a", "#7a5fa0",
  "#a03d63", "#6b4f2e", "#4a6741", "#8a3324", "#546e7a", "#795548",
];

export const NOTE_COLORS = [
  "#f7e3c3", "#f6cfc0", "#dfe8cf", "#cfe3dd", "#d3e0ee", "#e6dcf2", "#f2d7e0",
];

export const BUNDLE_ICONS = [
  "NotebookPen", "ChefHat", "Clapperboard", "BookOpen", "Briefcase", "Home",
  "Heart", "Dumbbell", "Music", "ShoppingCart", "Plane", "Wallet",
  "GraduationCap", "Lightbulb", "Star", "Folder", "Camera", "Code",
  "Baby", "Dog", "Wrench", "Leaf", "Gamepad2", "Gift",
];

/** Nombre de archivo: conserva tildes y eñes («año» no se vuelve «ano»). */
export function slugify(name: string): string {
  const clean = name
    .normalize("NFC")
    .replace(/[^\p{L}\p{N}\-_ ]/gu, "")
    .trim()
    .replace(/[\s-]+/g, "-")
    .toLowerCase()
    .slice(0, 80)
    .replace(/-+$/, "");
  return clean || "nota";
}

export function download(filename: string, content: BlobPart, mime: string) {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function when(d: Date): string {
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleString("es", {
    day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
    ...(sameYear ? {} : { year: "numeric" }),
  });
}

export function formatDateTime(iso: string): string {
  return when(new Date(iso));
}

/** Compara sin tildes ni mayúsculas y conserva el largo, letra por letra. */
export function fold(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i] ?? "";
    out += c < "\x80" ? c.toLowerCase() : (c.normalize("NFD")[0] ?? c).toLowerCase()[0] ?? c;
  }
  return out;
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

function channels(hex: string): [number, number, number] {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  return m ? [parseInt(m[1]!, 16), parseInt(m[2]!, 16), parseInt(m[3]!, 16)] : [182, 73, 31];
}
function luminance(hex: string): number {
  const f = (v: number) => {
    const x = v / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  };
  const [r, g, b] = channels(hex);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
/** Tinta que se lee sobre un color elegido por la persona. */
export function inkOn(hex: string): string {
  const l = luminance(hex);
  return 1.05 / (l + 0.05) >= 4.5 ? "#ffffff" : (l + 0.05) / (luminance("#1c1712") + 0.05) >= 1.05 / (l + 0.05) ? "#1c1712" : "#ffffff";
}

export function reminderLabel(note: Note): string | null {
  if (note.reminderAt == null) return null;
  return when(new Date(note.reminderAt));
}

export function isOverdue(note: Note): boolean {
  return note.reminderAt != null && note.reminderAt < Date.now() && !note.completed;
}

