// Lo que la web le cuenta a la carcasa de Android: avisos que debe dar con la
// app cerrada, datos de los widgets y accesos directos.
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { createElement } from "react";
import { remindersOf } from "./api";
import { excerpt } from "./docs";
import { inkOn, noteName, type Bundle, type State } from "./lib";
import { native } from "./nav";
import { can } from "./shell";
import { BundleIconView } from "./ui";
import { sortNotes } from "./BundleView";

const drawn = new Map<string, Promise<string>>();
/** El icono de un bundle como PNG: la pantalla de inicio no entiende SVG. */
function iconPng(name: string, color: string, size: number, round: boolean): Promise<string> {
  const key = `${name}${color}${size}${round}`;
  let p = drawn.get(key);
  if (!p) {
    p = new Promise<string>((resolve) => {
      const host = document.createElement("div");
      const root = createRoot(host);
      flushSync(() => root.render(createElement(BundleIconView, { name, size })));
      const svg = host.querySelector("svg");
      svg?.setAttribute("xmlns", "http://www.w3.org/2000/svg");
      const code = (svg?.outerHTML ?? "").replace(/currentColor/g, inkOn(color));
      setTimeout(() => root.unmount());
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = size;
        const ctx = canvas.getContext("2d")!;
        ctx.fillStyle = color;
        ctx.beginPath();
        if (round) ctx.rect(0, 0, size, size);
        else ctx.roundRect(0, 0, size, size, size * 0.26);
        ctx.fill();
        const pad = size * (round ? 0.31 : 0.22);
        ctx.drawImage(img, pad, pad, size - 2 * pad, size - 2 * pad);
        resolve(canvas.toDataURL("image/png").split(",")[1] ?? "");
      };
      img.onerror = () => resolve("");
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(code)}`;
    });
    drawn.set(key, p);
  }
  return p;
}

export async function pinShortcut(b: Bundle, note: boolean): Promise<boolean> {
  const icon = await iconPng(b.icon, b.color, 192, true);
  return native()?.pin?.(JSON.stringify({ id: `${note ? "nueva" : "bundle"}-${b.id}`, label: note ? `Nota en ${b.name}` : b.name, hash: note ? `#/nueva/${b.id}` : `#/bundle/${b.id}`, icon })) ?? false;
}

let sentReminders = "", sentWidgets = "";
/** Manda solo lo que cambió desde la última vez. */
export async function tellPhone(state: State): Promise<void> {
  if (can("avisos")) {
    const list = state.notes.filter((n) => !n.trashed && !n.completed && (n.reminderAt != null || n.reminderPersistent)).map((n) => ({
      note: n.id, bundle: n.bundleId, title: noteName(n), text: n.title ? excerpt(n.body, 180) : "", fixed: n.reminderPersistent,
      where: state.bundles.find((b) => b.id === n.bundleId)?.name ?? "", at: remindersOf(n),
    }));
    const json = JSON.stringify(list);
    if (json !== sentReminders) {
      sentReminders = json;
      native()?.setReminders?.(json);
    }
  }
  if (can("widgets")) {
    const bundles = await Promise.all(state.bundles.filter((b) => !b.archived).map(async (b) => {
      const notes = sortNotes(state.notes.filter((n) => n.bundleId === b.id && !n.trashed && !n.archived), b);
      return {
        id: b.id, name: b.name, color: b.color, ink: inkOn(b.color), icon: await iconPng(b.icon, b.color, 96, false), count: notes.length,
        group: state.groups.find((g) => g.id === b.groupId)?.name ?? "",
        notes: notes.slice(0, 60).map((n) => ({
          id: n.id, title: noteName(n), text: n.title ? excerpt(n.body, 90) : "", done: n.completed,
          color: state.tags.find((t) => n.tagIds.includes(t.id))?.color ?? "",
        })),
      };
    }));
    const json = JSON.stringify(bundles);
    if (json !== sentWidgets) {
      sentWidgets = json;
      native()?.setWidgets?.(json);
    }
  }
}
