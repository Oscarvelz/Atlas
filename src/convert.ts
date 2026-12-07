import {
download, escapeHtml, renderMarkdown, slugify, stripMarkdown, toCsv, toDocxBlob,
toEpubBlob, toHtmlDocument, toRtf, printAsPdf, type Bundle, type ConvertSource,
type Note,
} from "./lib";

export const NOTE_WHEEL_OPTIONS = [
  { key: "txt", label: "A TXT" },
  { key: "md", label: "A MD" },
  { key: "html", label: "A HTML" },
  { key: "csv", label: "A CSV" },
  { key: "json", label: "A JSON" },
  { key: "rtf", label: "A RTF" },
  { key: "docx", label: "A DOCX" },
  { key: "pdf", label: "A PDF" },
  { key: "epub", label: "A EPUB" },
];

export const BUNDLE_WHEEL_OPTIONS = [
  { key: "txt", label: "TXT junto" },
  { key: "md", label: "MD junto" },
  { key: "html", label: "A HTML" },
  { key: "csv", label: "A CSV" },
  { key: "json", label: "A JSON" },
  { key: "epub", label: "A EPUB" },
];

export async function downloadSourceAs(source: ConvertSource, key: string): Promise<void> {
  const base = slugify(source.title || "texto");
  switch (key) {
    case "txt":
      download(`${base}.txt`, source.title ? `${source.title}\n\n${stripMarkdown(source.body)}` : stripMarkdown(source.body), "text/plain");
      break;
    case "md":
      download(`${base}.md`, source.title ? `# ${source.title}\n\n${source.body}` : source.body, "text/markdown");
      break;
    case "html":
      download(`${base}.html`, toHtmlDocument(source), "text/html");
      break;
    case "csv":
      download(`${base}.csv`, toCsv([["titulo", "cuerpo"], [source.title, stripMarkdown(source.body)]]), "text/csv");
      break;
    case "json":
      download(`${base}.json`, JSON.stringify({ titulo: source.title, cuerpo: source.body }, null, 2), "application/json");
      break;
    case "rtf":
      download(`${base}.rtf`, toRtf(source), "application/rtf");
      break;
    case "docx": {
      const blob = await toDocxBlob(source);
      download(`${base}.docx`, blob, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
      break;
    }
    case "epub": {
      const blob = await toEpubBlob(source.title || "Nota", [source]);
      download(`${base}.epub`, blob, "application/epub+zip");
      break;
    }
    case "pdf":
      printAsPdf(source);
      break;
    default:
      break;
  }
}

export interface BundleExportNote {
  title: string;
  body: string;
  tagNames: string[];
  createdAt: string;
  updatedAt: string;
}

export async function downloadBundleAs(
  bundle: Bundle,
  notes: BundleExportNote[],
  key: string,
): Promise<void> {
  const base = slugify(bundle.name);
  const joined = notes
    .map((n) => `${n.title || "Sin título"}\n\n${stripMarkdown(n.body)}`)
    .join("\n\n————————\n\n");
  const joinedMd = notes
    .map((n) => `# ${n.title || "Sin título"}\n\n${n.body}`)
    .join("\n\n---\n\n");
  switch (key) {
    case "txt":
      download(`${base}.txt`, `${bundle.name}\n\n${joined}`, "text/plain");
      break;
    case "md":
      download(`${base}.md`, joinedMd, "text/markdown");
      break;
    case "html": {
      const body = notes
        .map((n) => `<h1>${escapeHtml(n.title || "Sin título")}</h1>${renderMarkdown(n.body)}`)
        .join("<hr/>");
      download(
        `${base}.html`,
        `<!doctype html><html lang="es"><head><meta charset="utf-8"/><title>${escapeHtml(bundle.name)}</title><style>body{font-family:Georgia,serif;max-width:42rem;margin:2rem auto;padding:0 1rem;line-height:1.6}</style></head><body>${body}</body></html>`,
        "text/html",
      );
      break;
    }
    case "csv":
      download(
        `${base}.csv`,
        toCsv([
          ["titulo", "etiquetas", "cuerpo", "creada", "editada"],
          ...notes.map((n) => [
            n.title,
            n.tagNames.join(" · "),
            stripMarkdown(n.body),
            n.createdAt,
            n.updatedAt,
          ]),
        ]),
        "text/csv",
      );
      break;
    case "json":
      download(
        `${base}.json`,
        JSON.stringify({ bundle: bundle.name, notas: notes }, null, 2),
        "application/json",
      );
      break;
    case "epub": {
      const blob = await toEpubBlob(
        bundle.name,
        notes.map((n) => ({ title: n.title || "Sin título", body: n.body })),
      );
      download(`${base}.epub`, blob, "application/epub+zip");
      break;
    }
    default:
      break;
  }
}

export function noteSource(note: Note): ConvertSource {
  return { title: note.title, body: note.body };
}
