import type { ApiResponse } from "./api";
import type { api } from "./api";

// ---------- Minimal ZIP writer (stored entries) for DOCX/EPUB ----------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    crc = (CRC_TABLE[(crc ^ (data[i] ?? 0)) & 0xff] ?? 0) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export async function zipStoreBlob(
  files: { name: string; data: string }[],
): Promise<Blob> {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const file of files) {
    const nameBytes = encoder.encode(file.name);
    const data = encoder.encode(file.data);
    const crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true);
    local.setUint16(8, 0, true);
    local.setUint16(10, 0, true);
    local.setUint16(12, 0, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, nameBytes.length, true);
    local.setUint16(28, 0, true);
    chunks.push(new Uint8Array(local.buffer), nameBytes, data);

    const entry = new DataView(new ArrayBuffer(46));
    entry.setUint32(0, 0x02014b50, true);
    entry.setUint16(4, 20, true);
    entry.setUint16(6, 20, true);
    entry.setUint16(8, 0x0800, true);
    entry.setUint16(10, 0, true);
    entry.setUint16(12, 0, true);
    entry.setUint16(14, 0, true);
    entry.setUint32(16, crc, true);
    entry.setUint32(20, data.length, true);
    entry.setUint32(24, data.length, true);
    entry.setUint16(28, nameBytes.length, true);
    entry.setUint32(42, offset, true);
    central.push(new Uint8Array(entry.buffer), nameBytes);
    offset += 30 + nameBytes.length + data.length;
  }
  const centralSize = central.reduce((sum, c) => sum + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);
  const parts: BlobPart[] = [...chunks, ...central, new Uint8Array(end.buffer)];
  return new Blob(parts, { type: "application/zip" });
}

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

export function slugify(name: string): string {
  const clean = name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-zA-Z0-9-_ ]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .toLowerCase();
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

export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString("es", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

export function reminderLabel(note: Note): string | null {
  if (note.reminderAt == null) return null;
  const d = new Date(note.reminderAt);
  return d.toLocaleString("es", {
    day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
  });
}

export function isOverdue(note: Note): boolean {
  return note.reminderAt != null && note.reminderAt < Date.now() && !note.completed;
}

// ---------- Markdown ----------

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function inline(text: string): string {
  let out = escapeHtml(text);
  out = out.replace(/`([^`]+)`/g, "<code>$1</code>");
  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/__([^_]+)__/g, "<strong>$1</strong>");
  out = out.replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>");
  out = out.replace(/~~([^~]+)~~/g, "<del>$1</del>");
  out = out.replace(
    /\[([^\]]+)\]\((https?:[^)\s]+)\)/g,
    '<a href="$2" target="_blank" rel="noreferrer">$1</a>',
  );
  out = out.replace(
    /(?<![("=])(https?:\/\/[^\s<]+)/g,
    '<a href="$1" target="_blank" rel="noreferrer">$1</a>',
  );
  return out;
}

export function renderMarkdown(md: string): string {
  const lines = md.split("\n");
  const html: string[] = [];
  let inCode = false;
  let codeBuf: string[] = [];
  let listType: "ul" | "ol" | null = null;
  const closeList = () => {
    if (listType) {
      html.push(`</${listType}>`);
      listType = null;
    }
  };
  for (const raw of lines) {
    const line = raw;
    if (line.trim().startsWith("```")) {
      if (inCode) {
        html.push(`<pre><code>${escapeHtml(codeBuf.join("\n"))}</code></pre>`);
        codeBuf = [];
        inCode = false;
      } else {
        closeList();
        inCode = true;
      }
      continue;
    }
    if (inCode) {
      codeBuf.push(line);
      continue;
    }
    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    if (heading) {
      closeList();
      const level = (heading[1] ?? "#").length;
      html.push(`<h${level}>${inline(heading[2] ?? "")}</h${level}>`);
      continue;
    }
    if (/^\s*---+\s*$/.test(line)) {
      closeList();
      html.push("<hr/>");
      continue;
    }
    if (/^>\s?/.test(line)) {
      closeList();
      html.push(`<blockquote>${inline(line.replace(/^>\s?/, ""))}</blockquote>`);
      continue;
    }
    const task = /^[-*]\s+\[([ xX])\]\s+(.*)$/.exec(line);
    if (task) {
      if (listType !== "ul") {
        closeList();
        html.push('<ul class="task-list">');
        listType = "ul";
      }
      const checked = (task[1] ?? " ").toLowerCase() === "x";
      html.push(
        `<li class="task-item"><input type="checkbox" disabled ${checked ? "checked" : ""}/> <span>${inline(task[2] ?? "")}</span></li>`,
      );
      continue;
    }
    const bullet = /^[-*]\s+(.*)$/.exec(line);
    if (bullet) {
      if (listType !== "ul") {
        closeList();
        html.push("<ul>");
        listType = "ul";
      }
      html.push(`<li>${inline(bullet[1] ?? "")}</li>`);
      continue;
    }
    const numbered = /^\d+[.)]\s+(.*)$/.exec(line);
    if (numbered) {
      if (listType !== "ol") {
        closeList();
        html.push("<ol>");
        listType = "ol";
      }
      html.push(`<li>${inline(numbered[1] ?? "")}</li>`);
      continue;
    }
    closeList();
    if (line.trim() === "") {
      html.push("");
    } else {
      html.push(`<p>${inline(line)}</p>`);
    }
  }
  if (inCode) html.push(`<pre><code>${escapeHtml(codeBuf.join("\n"))}</code></pre>`);
  closeList();
  return html.join("\n");
}

export function stripMarkdown(md: string): string {
  return md
    .replace(/```[\s\S]*?```/g, (m) => m.replace(/```/g, ""))
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/\*([^*\n]+)\*/g, "$1")
    .replace(/~~([^~]+)~~/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/^>\s?/gm, "")
    .replace(/^\s*[-*]\s+\[[ xX]\]\s+/gm, "• ")
    .trim();
}

// ---------- Conversions ----------

export interface ConvertSource {
  title: string;
  body: string;
}

export function noteToText(note: Note): string {
  const title = note.title.trim();
  const body = stripMarkdown(note.body);
  return title ? `${title}\n\n${body}` : body;
}

function csvCell(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

export function toCsv(rows: string[][]): string {
  return rows.map((r) => r.map(csvCell).join(",")).join("\r\n");
}

function rtfEscape(s: string): string {
  return s
    .replace(/\\/g, "\\\\")
    .replace(/{/g, "\\{")
    .replace(/}/g, "\\}")
    .replace(/[^\x00-\x7F]/g, (c) => `\\u${c.charCodeAt(0)}?`);
}

export function toRtf(source: ConvertSource): string {
  const lines = (source.title ? `${source.title}\n\n` : "") + stripMarkdown(source.body);
  const body = lines
    .split("\n")
    .map((l) => `${rtfEscape(l)}\\par`)
    .join("\n");
  return `{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Arial;}}\\f0\\fs22\n${body}\n}`;
}

export function toHtmlDocument(source: ConvertSource): string {
  const title = escapeHtml(source.title || "Sin título");
  const bodyHtml = renderMarkdown(source.body);
  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"/><title>${title}</title>
<style>body{font-family:Georgia,serif;max-width:42rem;margin:2rem auto;padding:0 1rem;line-height:1.6;color:#222}code{background:#f0ece4;padding:.1em .3em;border-radius:4px}pre{background:#f0ece4;padding:1rem;overflow:auto}blockquote{border-left:3px solid #b6491f;margin-left:0;padding-left:1rem;color:#555}a{color:#b6491f}</style>
</head><body><h1>${title}</h1>${bodyHtml}</body></html>`;
}

function xmlEscape(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export async function toDocxBlob(source: ConvertSource): Promise<Blob> {
  const paragraphs: string[] = [];
  const allLines = [
    ...(source.title ? [source.title] : []),
    ...stripMarkdown(source.body).split("\n"),
  ];
  allLines.forEach((line, i) => {
    const isTitle = i === 0 && source.title !== "";
    const size = isTitle ? 36 : 24;
    const bold = isTitle ? "<w:b/>" : "";
    paragraphs.push(
      `<w:p><w:r><w:rPr>${bold}<w:sz w:val="${size}"/></w:rPr><w:t xml:space="preserve">${xmlEscape(line)}</w:t></w:r></w:p>`,
    );
  });
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`;
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraphs.join("")}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:bottom="1440" w:left="1440" w:right="1440"/></w:sectPr></w:body></w:document>`;
  const blob = await zipStoreBlob([
    { name: "[Content_Types].xml", data: contentTypes },
    { name: "_rels/.rels", data: rels },
    { name: "word/document.xml", data: document },
  ]);
  return new Blob([blob], {
    type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  });
}

export async function toEpubBlob(
  bookTitle: string,
  chapters: ConvertSource[],
): Promise<Blob> {
  const files: { name: string; data: string }[] = [
    { name: "mimetype", data: "application/epub+zip" },
    {
      name: "META-INF/container.xml",
      data: `<?xml version="1.0" encoding="UTF-8"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`,
    },
  ];
  const manifest: string[] = [];
  const spine: string[] = [];
  chapters.forEach((ch, i) => {
    const id = `cap${i + 1}`;
    manifest.push(`<item id="${id}" href="${id}.xhtml" media-type="application/xhtml+xml"/>`);
    spine.push(`<itemref idref="${id}"/>`);
    files.push({
      name: `OEBPS/${id}.xhtml`,
      data: `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" lang="es"><head><title>${xmlEscape(ch.title || `Parte ${i + 1}`)}</title></head><body><h1>${xmlEscape(ch.title || "")}</h1>${renderMarkdown(ch.body)}</body></html>`,
    });
  });
  const uid = `atlas-${Date.now()}`;
  files.push({
    name: "OEBPS/content.opf",
    data: `<?xml version="1.0" encoding="UTF-8"?><package xmlns="http://www.idpf.org/2007/opf" unique-identifier="BookID" version="2.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf"><dc:title>${xmlEscape(bookTitle)}</dc:title><dc:language>es</dc:language><dc:identifier id="BookID">${uid}</dc:identifier><dc:creator>Atlas</dc:creator></metadata><manifest>${manifest.join("")}</manifest><spine>${spine.join("")}</spine></package>`,
  });
  const blob = await zipStoreBlob(files);
  return new Blob([blob], { type: "application/epub+zip" });
}

export function printAsPdf(source: ConvertSource) {
  const html = toHtmlDocument(source);
  const win = window.open("", "_blank");
  if (win) {
    win.document.write(html);
    win.document.close();
    win.focus();
    setTimeout(() => {
      try {
        win.print();
      } catch {
        /* the opened page still lets the user print manually */
      }
    }, 350);
  } else {
    download(`${slugify(source.title || "nota")}.html`, html, "text/html");
  }
}
