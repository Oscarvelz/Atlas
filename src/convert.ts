import { inline } from "./api";
import { blobToDataUrl, getFile, isRef, refKey, toJpeg } from "./files";
import {
  splitAttachments as split, stripMarkdown, toCsv, toDocxBlob, toEpubBlob, toHtmlDocument, toMarkdown, toPdfBlob, toRtf,
  toText, type Doc,
} from "./docs";
import { download, slugify, type Bundle, type Note, type State } from "./lib";

export interface WheelOption {
  key: string;
  label: string;
  hint: string;
}

/** Los mismos nueve formatos para una nota, un bundle entero o la bandeja. */
export const WHEEL_OPTIONS: WheelOption[] = [
  { key: "txt", label: "TXT", hint: "Texto simple, sin formato" },
  { key: "md", label: "MD", hint: "Markdown, para otras apps de notas" },
  { key: "html", label: "HTML", hint: "Página web, se abre en el navegador" },
  { key: "csv", label: "CSV", hint: "Tabla para Excel o Sheets" },
  { key: "json", label: "JSON", hint: "Datos, para programas" },
  { key: "rtf", label: "RTF", hint: "Texto con formato, para cualquier editor" },
  { key: "docx", label: "DOCX", hint: "Documento de Word" },
  { key: "pdf", label: "PDF", hint: "Para imprimir o mandar" },
  { key: "epub", label: "EPUB", hint: "Libro para lectores electrónicos" },
];

export interface Convertible {
  /** Nombre del archivo, sin extensión. */
  file: string;
  doc: Doc;
  csv: string[][];
  json: string;
}

/** Las fotos guardadas aparte vuelven a ir dentro del documento, en JPEG. */
async function splitAttachments(list: Note["attachments"]): Promise<ReturnType<typeof split>> {
  const ready: { url: string }[] = [];
  for (const a of list) {
    if (a.kind !== "imagen" || !(isRef(a.url) || /^data:image\//.test(a.url))) { ready.push(a); continue; }
    const blob = isRef(a.url) ? (await getFile(refKey(a.url)).catch(() => undefined))?.blob : await (await fetch(a.url)).blob();
    const jpeg = blob ? (blob.type === "image/jpeg" ? blob : await toJpeg(blob)) : null;
    if (jpeg) ready.push({ url: await blobToDataUrl(jpeg) });
  }
  return split(ready);
}
const others = (list: Note["attachments"]) => list.filter((a) => isRef(a.url) && a.kind !== "imagen").map((a) => a.name ?? "archivo");
/** Lo que un documento no puede llevar dentro se nombra al final. */
const withNames = (body: string, list: Note["attachments"]) => {
  const names = others(list);
  return names.length > 0 ? `${body}\n\nArchivos de esta nota: ${names.join(", ")}` : body;
};

export async function noteSource(note: Note): Promise<Convertible> {
  const { pictures, links } = await splitAttachments(note.attachments);
  return {
    file: slugify(note.title || "nota"),
    doc: { title: note.title || "Nota", parts: [{ title: note.title, body: withNames(note.body, note.attachments), pictures, links }] },
    csv: [["titulo", "cuerpo"], [note.title, stripMarkdown(note.body)]],
    json: JSON.stringify({ titulo: note.title, cuerpo: note.body }, null, 2),
  };
}

/** La bandeja no tiene título: el texto sale una sola vez, tal como está. */
export function traySource(text: string): Convertible {
  const first = text.split("\n").find((l) => l.trim())?.trim().slice(0, 40) ?? "texto";
  return {
    file: slugify(first),
    doc: { title: first, parts: [{ title: "", body: text, pictures: [], links: [] }] },
    csv: text.split("\n").map((l) => [l]),
    json: JSON.stringify({ texto: text }, null, 2),
  };
}

export async function bundleSource(bundle: Bundle, notes: Note[], state: State, json: string): Promise<Convertible> {
  const parts = [];
  for (const n of notes) parts.push({ title: n.title || "Sin título", body: withNames(n.body, n.attachments), ...(await splitAttachments(n.attachments)) });
  return {
    file: slugify(bundle.name),
    doc: {
      title: bundle.name,
      parts,
    },
    csv: [
      ["titulo", "etiquetas", "cuerpo", "creada", "editada"],
      ...notes.map((n) => [
        n.title,
        state.tags.filter((t) => n.tagIds.includes(t.id)).map((t) => t.name).join(" · "),
        stripMarkdown(n.body), n.createdAt, n.updatedAt,
      ]),
    ],
    json: await inline(json),
  };
}

export async function convert(src: Convertible, key: string): Promise<{ name: string; blob: Blob }> {
  const text = (data: string, type: string) => new Blob([data], { type });
  const make = async (): Promise<Blob> => {
    switch (key) {
      case "txt": return text(toText(src.doc), "text/plain");
      case "md": return text(toMarkdown(src.doc), "text/markdown");
      case "html": return text(toHtmlDocument(src.doc), "text/html");
      case "csv": return text(toCsv(src.csv), "text/csv");
      case "json": return text(src.json, "application/json");
      case "rtf": return text(toRtf(src.doc), "application/rtf");
      case "docx": return toDocxBlob(src.doc);
      case "pdf": return toPdfBlob(src.doc);
      case "epub": return toEpubBlob(src.doc);
      default: throw new Error("Formato desconocido.");
    }
  };
  return { name: `${src.file}.${key}`, blob: await make() };
}

export async function downloadAs(src: Convertible, key: string): Promise<string> {
  const { name, blob } = await convert(src, key);
  download(name, blob, blob.type);
  return name;
}
