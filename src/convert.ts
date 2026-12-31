import {
  splitAttachments, stripMarkdown, toCsv, toDocxBlob, toEpubBlob, toHtmlDocument, toMarkdown, toPdfBlob, toRtf,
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

export function noteSource(note: Note): Convertible {
  const { pictures, links } = splitAttachments(note.attachments);
  return {
    file: slugify(note.title || "nota"),
    doc: { title: note.title || "Nota", parts: [{ title: note.title, body: note.body, pictures, links }] },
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

export function bundleSource(bundle: Bundle, notes: Note[], state: State, json: string): Convertible {
  return {
    file: slugify(bundle.name),
    doc: {
      title: bundle.name,
      parts: notes.map((n) => ({ title: n.title || "Sin título", body: n.body, ...splitAttachments(n.attachments) })),
    },
    csv: [
      ["titulo", "etiquetas", "cuerpo", "creada", "editada"],
      ...notes.map((n) => [
        n.title,
        state.tags.filter((t) => n.tagIds.includes(t.id)).map((t) => t.name).join(" · "),
        stripMarkdown(n.body), n.createdAt, n.updatedAt,
      ]),
    ],
    json,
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
