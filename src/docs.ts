// Un solo lector de Markdown y los escritores de cada formato.
// Todo se genera en el dispositivo, sin librerías.

export interface Span {
  t: string;
  b?: boolean;
  i?: boolean;
  s?: boolean;
  code?: boolean;
  href?: string;
}

export type Block =
  | { k: "h"; n: number; spans: Span[] }
  | { k: "p" | "quote"; spans: Span[] }
  | { k: "li"; depth: number; num: number | null; spans: Span[] }
  | { k: "task"; depth: number; done: boolean; line: number; spans: Span[] }
  | { k: "code"; text: string }
  | { k: "hr" }
  | { k: "blank" };

const INLINE =
  /`([^`\n]+)`|\*\*(?=\S)(.+?)\*\*|__(?=\S)(.+?)__|~~(?=\S)(.+?)~~|\*(?=\S)([^*\n]+?)\*|\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)|(https?:\/\/[^\s<>)\]]+)/;

export function parseInline(text: string, style: Omit<Span, "t"> = {}): Span[] {
  const out: Span[] = [];
  let rest = text;
  while (rest) {
    const m = INLINE.exec(rest);
    if (!m) break;
    if (m.index > 0) out.push({ ...style, t: rest.slice(0, m.index) });
    let used = m[0].length;
    if (m[1] != null) out.push({ ...style, code: true, t: m[1] });
    else if (m[2] != null) out.push(...parseInline(m[2], { ...style, b: true }));
    else if (m[3] != null) out.push(...parseInline(m[3], { ...style, b: true }));
    else if (m[4] != null) out.push(...parseInline(m[4], { ...style, s: true }));
    else if (m[5] != null) out.push(...parseInline(m[5], { ...style, i: true }));
    else if (m[6] != null) out.push({ ...style, href: m[7], t: m[6] });
    else if (m[8] != null) {
      const url = m[8].replace(/[.,;:!?]+$/, "");
      used = url.length;
      out.push({ ...style, href: url, t: url });
    }
    rest = rest.slice(m.index + used);
  }
  if (rest) out.push({ ...style, t: rest });
  return out;
}

export function parseBlocks(md: string): Block[] {
  const out: Block[] = [];
  let code: string[] | null = null;
  md.split("\n").forEach((line, i) => {
    if (line.trim().startsWith("```")) {
      if (code) {
        out.push({ k: "code", text: code.join("\n") });
        code = null;
      } else code = [];
      return;
    }
    if (code) {
      code.push(line);
      return;
    }
    const indent = /^[ \t]*/.exec(line)?.[0].replace(/\t/g, "  ").length ?? 0;
    const depth = Math.min(4, Math.floor(indent / 2));
    let m: RegExpExecArray | null;
    if ((m = /^(#{1,6})\s+(.*)$/.exec(line))) {
      out.push({ k: "h", n: Math.min(4, m[1]!.length), spans: parseInline(m[2]!) });
    } else if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) out.push({ k: "hr" });
    else if (/^>\s?/.test(line)) out.push({ k: "quote", spans: parseInline(line.replace(/^>\s?/, "")) });
    else if ((m = /^\s*[-*]\s+\[([ xX])\]\s?(.*)$/.exec(line))) {
      out.push({ k: "task", depth, done: m[1] !== " ", line: i, spans: parseInline(m[2]!) });
    } else if ((m = /^\s*[-*]\s+(.*)$/.exec(line))) {
      out.push({ k: "li", depth, num: null, spans: parseInline(m[1]!) });
    } else if ((m = /^\s*(\d{1,9})[.)]\s+(.*)$/.exec(line))) {
      out.push({ k: "li", depth, num: Number(m[1]), spans: parseInline(m[2]!) });
    } else if (line.trim() === "") out.push({ k: "blank" });
    else out.push({ k: "p", spans: parseInline(line) });
  });
  if (code) out.push({ k: "code", text: (code as string[]).join("\n") });
  return out;
}

/** Numera de verdad: una lista escrita «1. 1. 1.» cuenta 1, 2, 3. */
function numbered(blocks: Block[]): Block[] {
  const next: (number | undefined)[] = [];
  return blocks.map((b) => {
    if (b.k !== "li" || b.num == null) {
      if (b.k !== "li" && b.k !== "task") next.length = 0;
      else next.length = Math.min(next.length, b.depth + (b.k === "li" ? 1 : 0));
      return b;
    }
    const n = next[b.depth] ?? b.num;
    next.length = b.depth + 1;
    next[b.depth] = n + 1;
    return { ...b, num: n };
  });
}

export function escapeHtml(s: string): string {
  return s
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function spansHtml(spans: Span[]): string {
  return spans
    .map((s) => {
      let h = escapeHtml(s.t);
      if (s.code) h = `<code>${h}</code>`;
      if (s.i) h = `<em>${h}</em>`;
      if (s.b) h = `<strong>${h}</strong>`;
      if (s.s) h = `<del>${h}</del>`;
      if (s.href) h = `<a href="${escapeHtml(s.href)}" target="_blank" rel="noreferrer">${h}</a>`;
      return h;
    })
    .join("");
}

/** HTML bien formado también como XHTML, porque el EPUB lo exige. */
export function renderMarkdown(md: string, interactive = false): string {
  const html: string[] = [];
  let open: "ul" | "ol" | "task" | null = null;
  const want = (kind: typeof open, start?: number) => {
    if (open === kind) return;
    if (open) html.push(open === "ol" ? "</ol>" : "</ul>");
    open = kind;
    if (kind === "ul") html.push("<ul>");
    if (kind === "task") html.push('<ul class="task-list">');
    if (kind === "ol") html.push(start != null && start !== 1 ? `<ol start="${start}">` : "<ol>");
  };
  for (const b of numbered(parseBlocks(md))) {
    if (b.k === "li") {
      want(b.num == null ? "ul" : "ol", b.num ?? undefined);
      html.push(`<li${b.depth ? ` style="margin-left:${b.depth * 1.3}em"` : ""}>${spansHtml(b.spans)}</li>`);
    } else if (b.k === "task") {
      want("task");
      const mark = interactive
        ? `<input type="checkbox" data-line="${b.line}"${b.done ? ' checked="checked"' : ""}/>`
        : `<input type="checkbox" disabled="disabled"${b.done ? ' checked="checked"' : ""}/>`;
      html.push(
        `<li class="task-item"${b.depth ? ` style="margin-left:${b.depth * 1.3}em"` : ""}><label>${mark} <span>${spansHtml(b.spans)}</span></label></li>`,
      );
    } else {
      want(null);
      if (b.k === "h") html.push(`<h${b.n}>${spansHtml(b.spans)}</h${b.n}>`);
      else if (b.k === "p") html.push(`<p>${spansHtml(b.spans)}</p>`);
      else if (b.k === "quote") html.push(`<blockquote>${spansHtml(b.spans)}</blockquote>`);
      else if (b.k === "code") html.push(`<pre><code>${escapeHtml(b.text)}</code></pre>`);
      else if (b.k === "hr") html.push("<hr/>");
    }
  }
  want(null);
  return html.join("\n");
}

const plain = (spans: Span[]) =>
  spans.map((s) => (s.href && s.href !== s.t ? `${s.t} (${s.href})` : s.t)).join("");

export function stripMarkdown(md: string): string {
  return numbered(parseBlocks(md))
    .map((b) => {
      if (b.k === "blank") return "";
      if (b.k === "hr") return "————————";
      if (b.k === "code") return b.text;
      const pad = b.k === "li" || b.k === "task" ? "  ".repeat(b.depth) : "";
      if (b.k === "li") return `${pad}${b.num == null ? "•" : `${b.num}.`} ${plain(b.spans)}`;
      if (b.k === "task") return `${pad}${b.done ? "☑" : "☐"} ${plain(b.spans)}`;
      return plain(b.spans);
    })
    .join("\n")
    .trim();
}

/** Extracto de una sola tirada para tarjetas y resultados. */
export function excerpt(md: string, max: number): string {
  const text = parseBlocks(md)
    .map((b) => (b.k === "blank" || b.k === "hr" ? "" : b.k === "code" ? b.text : (b.k === "task" ? (b.done ? "☑ " : "☐ ") : "") + b.spans.map((s) => s.t).join("")))
    .filter(Boolean)
    .join(" · ")
    .replace(/\s+/g, " ");
  if (text.length <= max) return text;
  // Se corta en una palabra entera, sin puntos suspensivos.
  const cut = text.slice(0, max);
  return cut.slice(0, Math.max(cut.lastIndexOf(" "), max - 30)).replace(/[ ·,;:]+$/, "");
}

// ---------- Fuente común de los formatos ----------

export interface Picture {
  bytes: Uint8Array;
  mime: string;
  width: number;
  height: number;
  gray: boolean;
  url: string;
}
export interface Part {
  title: string;
  body: string;
  pictures: Picture[];
  links: string[];
}
export interface Doc {
  title: string;
  parts: Part[];
}

function jpegSize(b: Uint8Array): { width: number; height: number; gray: boolean } | null {
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return null;
    const m = b[i + 1]!;
    const len = (b[i + 2]! << 8) | b[i + 3]!;
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      return { height: (b[i + 5]! << 8) | b[i + 6]!, width: (b[i + 7]! << 8) | b[i + 8]!, gray: b[i + 9] === 1 };
    }
    i += 2 + len;
  }
  return null;
}

/** Separa las fotos guardadas en la nota de lo que solo es una dirección. */
export function splitAttachments(atts: { url: string }[]): { pictures: Picture[]; links: string[] } {
  const pictures: Picture[] = [];
  const links: string[] = [];
  for (const a of atts) {
    const m = /^data:(image\/jpeg);base64,(.+)$/.exec(a.url);
    if (!m) {
      if (/^https?:/.test(a.url)) links.push(a.url);
      continue;
    }
    try {
      const bytes = Uint8Array.from(atob(m[2]!), (c) => c.charCodeAt(0));
      const size = jpegSize(bytes);
      if (size && size.width && size.height) pictures.push({ bytes, mime: m[1]!, url: a.url, ...size });
    } catch {
      // Imagen ilegible: el texto sale igual.
    }
  }
  return { pictures, links };
}

export function toText(doc: Doc): string {
  return doc.parts
    .map((p) => [p.title, stripMarkdown(p.body), p.links.join("\n")].filter(Boolean).join("\n\n"))
    .join("\n\n————————\n\n");
}

export function toMarkdown(doc: Doc): string {
  return doc.parts
    .map((p) => [p.title ? `# ${p.title}` : "", p.body, p.links.map((l) => `- ${l}`).join("\n")].filter(Boolean).join("\n\n"))
    .join("\n\n---\n\n");
}

function partHtml(p: Part, src: (pic: Picture, i: number) => string): string {
  return [
    p.title ? `<h1>${escapeHtml(p.title)}</h1>` : "",
    renderMarkdown(p.body),
    ...p.pictures.map((pic, i) => `<p><img src="${src(pic, i)}" alt="Imagen ${i + 1}" style="max-width:100%"/></p>`),
    ...p.links.map((l) => `<p><a href="${escapeHtml(l)}">${escapeHtml(l)}</a></p>`),
  ].filter(Boolean).join("\n");
}

const DOC_CSS =
  "body{font-family:Georgia,serif;max-width:42rem;margin:2rem auto;padding:0 1rem;line-height:1.6;color:#222}h1,h2,h3{line-height:1.25}code{background:#f0ece4;padding:.1em .3em;border-radius:4px}pre{background:#f0ece4;padding:1rem;overflow:auto}blockquote{border-left:3px solid #b6491f;margin-left:0;padding-left:1rem;color:#555}a{color:#b6491f}.task-list{list-style:none;padding-left:0}";

export function toHtmlDocument(doc: Doc): string {
  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width"/><title>${escapeHtml(doc.title)}</title>
<style>${DOC_CSS}</style>
</head><body>${doc.parts.map((p) => partHtml(p, (pic) => pic.url)).join("\n<hr/>\n")}</body></html>`;
}

function csvCell(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

/** Con marca BOM: sin ella Excel lee mal las tildes. */
export function toCsv(rows: string[][]): string {
  return "\uFEFF" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n");
}

// ---------- RTF ----------

function rtfEscape(s: string): string {
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c === 92 || c === 123 || c === 125) out += `\\${s[i]}`;
    else if (c === 10) out += "\\line ";
    else if (c < 32) continue;
    else if (c < 128) out += s[i];
    else out += `\\u${c > 32767 ? c - 65536 : c}?`;
  }
  return out;
}

export function toRtf(doc: Doc): string {
  const runs = (spans: Span[]) =>
    spans
      .map((s) => {
        const on = `${s.b ? "\\b" : ""}${s.i ? "\\i" : ""}${s.s ? "\\strike" : ""}${s.code ? "\\f1" : ""}`;
        const text = rtfEscape(s.href && s.href !== s.t ? `${s.t} (${s.href})` : s.t);
        return on ? `{${on} ${text}}` : text;
      })
      .join("");
  const par = (inner: string, fmt = "") => `{\\pard${fmt}\\sa120 ${inner}\\par}`;
  const out: string[] = [];
  doc.parts.forEach((p, n) => {
    if (n > 0) out.push("\\page");
    if (p.title) out.push(par(`{\\b\\fs36 ${rtfEscape(p.title)}}`));
    for (const b of numbered(parseBlocks(p.body))) {
      if (b.k === "h") out.push(par(`{\\b\\fs${[0, 32, 28, 26, 24][b.n]} ${runs(b.spans)}}`));
      else if (b.k === "p") out.push(par(runs(b.spans)));
      else if (b.k === "quote") out.push(par(`{\\i ${runs(b.spans)}}`, "\\li480"));
      else if (b.k === "code") out.push(par(`{\\f1 ${rtfEscape(b.text)}}`, "\\li240"));
      else if (b.k === "hr") out.push(par(rtfEscape("————————"), "\\qc"));
      else if (b.k === "li") out.push(par(`${b.num == null ? "\\bullet" : `${b.num}.`}\\tab ${runs(b.spans)}`, `\\fi-360\\li${360 * (b.depth + 1)}`));
      else if (b.k === "task") out.push(par(`${rtfEscape(b.done ? "☑" : "☐")}\\tab ${runs(b.spans)}`, `\\fi-360\\li${360 * (b.depth + 1)}`));
    }
    for (const pic of p.pictures) {
      const w = Math.min(9000, pic.width * 15);
      const hex = Array.from(pic.bytes, (x) => x.toString(16).padStart(2, "0")).join("");
      out.push(par(`{\\pict\\jpegblip\\picw${pic.width}\\pich${pic.height}\\picwgoal${Math.round(w)}\\pichgoal${Math.round((w * pic.height) / pic.width)}\n${hex}}`));
    }
    for (const l of p.links) out.push(par(rtfEscape(l)));
  });
  return `{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Arial;}{\\f1 Courier New;}}\\f0\\fs22\n${out.join("\n")}\n}`;
}

// ---------- ZIP mínimo (sin comprimir) para DOCX y EPUB ----------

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

async function zipStoreBlob(
  files: { name: string; data: string | Uint8Array }[],
): Promise<Blob> {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const file of files) {
    const nameBytes = encoder.encode(file.name);
    const data = typeof file.data === "string" ? encoder.encode(file.data) : file.data;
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
  const parts = [...chunks, ...central, new Uint8Array(end.buffer)] as BlobPart[];
  return new Blob(parts, { type: "application/zip" });
}

// ---------- DOCX ----------

export async function toDocxBlob(doc: Doc): Promise<Blob> {
  const rels: string[] = [];
  const media: { name: string; data: Uint8Array }[] = [];
  const rel = (type: string, target: string, external: boolean) => {
    const id = `r${rels.length + 1}`;
    rels.push(
      `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${escapeHtml(target)}"${external ? ' TargetMode="External"' : ""}/>`,
    );
    return id;
  };
  const run = (s: Span, size = 24, bold = false) => {
    const pr = `${s.code ? '<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New" w:cs="Courier New"/>' : ""}${s.b || bold ? "<w:b/>" : ""}${s.i ? "<w:i/>" : ""}${s.s ? "<w:strike/>" : ""}${s.href ? '<w:color w:val="9C3D18"/>' : ""}<w:sz w:val="${size}"/>${s.href ? '<w:u w:val="single"/>' : ""}`;
    const text = s.t
      .split("\n")
      .map((l) => `<w:t xml:space="preserve">${escapeHtml(l)}</w:t>`)
      .join("<w:br/>");
    const r = `<w:r><w:rPr>${pr}</w:rPr>${text}</w:r>`;
    return s.href ? `<w:hyperlink r:id="${rel("hyperlink", s.href, true)}">${r}</w:hyperlink>` : r;
  };
  const par = (inner: string, pr = "") => `<w:p><w:pPr>${pr}<w:spacing w:after="120"/></w:pPr>${inner}</w:p>`;
  const indented = (inner: string, pr: string) => `<w:p><w:pPr><w:spacing w:after="80"/>${pr}</w:pPr>${inner}</w:p>`;
  const item = (mark: string, depth: number, spans: Span[]) =>
    indented(
      `<w:r><w:rPr><w:sz w:val="24"/></w:rPr><w:t>${mark}</w:t><w:tab/></w:r>${spans.map((s) => run(s)).join("")}`,
      `<w:ind w:left="${420 * (depth + 1)}" w:hanging="420"/>`,
    );
  const body: string[] = [];
  doc.parts.forEach((p, n) => {
    if (n > 0) body.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
    if (p.title) body.push(par(run({ t: p.title }, 40, true), "<w:keepNext/>"));
    for (const b of numbered(parseBlocks(p.body))) {
      if (b.k === "h") body.push(par(b.spans.map((s) => run(s, [0, 34, 30, 27, 25][b.n], true)).join(""), "<w:keepNext/>"));
      else if (b.k === "p") body.push(par(b.spans.map((s) => run(s)).join("")));
      else if (b.k === "quote") body.push(indented(b.spans.map((s) => run({ ...s, i: true })).join(""), '<w:ind w:left="480"/>'));
      else if (b.k === "code") body.push(par(run({ t: b.text, code: true }, 21)));
      else if (b.k === "hr") body.push(par("", '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="C9BDA8"/></w:pBdr>'));
      else if (b.k === "li") body.push(item(b.num == null ? "•" : `${b.num}.`, b.depth, b.spans));
      else if (b.k === "task") body.push(item(b.done ? "☑" : "☐", b.depth, b.spans));
    }
    for (const pic of p.pictures) {
      const file = `imagen${media.length + 1}.jpg`;
      media.push({ name: `word/media/${file}`, data: pic.bytes });
      const id = rel("image", `media/${file}`, false);
      const cx = Math.min(5943600, pic.width * 9525);
      const cy = Math.round((cx * pic.height) / pic.width);
      const k = media.length;
      body.push(
        par(`<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${k}" name="Imagen ${k}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${k}" name="${file}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`),
      );
    }
    for (const l of p.links) body.push(par(run({ t: l, href: l })));
  });
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const pkg = "http://schemas.openxmlformats.org/package/2006";
  const blob = await zipStoreBlob([
    { name: "[Content_Types].xml", data: `${head}<Types xmlns="${pkg}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>` },
    { name: "_rels/.rels", data: `${head}<Relationships xmlns="${pkg}/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>` },
    { name: "word/document.xml", data: `${head}<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><w:body>${body.join("")}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>` },
    { name: "word/_rels/document.xml.rels", data: `${head}<Relationships xmlns="${pkg}/relationships">${rels.join("")}</Relationships>` },
    ...media,
  ]);
  return new Blob([blob], {
    type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  });
}

// ---------- EPUB 3 (con índice de EPUB 2 para lectores viejos) ----------

export async function toEpubBlob(doc: Doc): Promise<Blob> {
  const media: { name: string; data: Uint8Array }[] = [];
  const pages: { name: string; data: string }[] = [];
  const titles = doc.parts.map((p, i) => p.title || (doc.parts.length === 1 ? doc.title : `Parte ${i + 1}`));
  const head = '<?xml version="1.0" encoding="utf-8"?>';
  doc.parts.forEach((p, i) => {
    const html = partHtml({ ...p, title: titles[i]! }, (pic, j) => {
      const file = `img-${i + 1}-${j + 1}.jpg`;
      media.push({ name: file, data: pic.bytes });
      return file;
    });
    pages.push({
      name: `cap${i + 1}.xhtml`,
      data: `${head}<html xmlns="http://www.w3.org/1999/xhtml" lang="es" xml:lang="es"><head><title>${escapeHtml(titles[i]!)}</title><link rel="stylesheet" type="text/css" href="libro.css"/></head><body>${html}</body></html>`,
    });
  });
  const uid = `urn:uuid:${crypto.randomUUID()}`;
  const manifest = [
    '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>',
    '<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>',
    '<item id="css" href="libro.css" media-type="text/css"/>',
    ...pages.map((p, i) => `<item id="cap${i + 1}" href="${p.name}" media-type="application/xhtml+xml"/>`),
    ...media.map((m, i) => `<item id="img${i + 1}" href="${m.name}" media-type="image/jpeg"/>`),
  ].join("");
  const blob = await zipStoreBlob([
    { name: "mimetype", data: "application/epub+zip" },
    { name: "META-INF/container.xml", data: '<?xml version="1.0" encoding="UTF-8"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>' },
    { name: "OEBPS/content.opf", data: `${head}<package xmlns="http://www.idpf.org/2007/opf" unique-identifier="BookID" version="3.0" xml:lang="es"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="BookID">${uid}</dc:identifier><dc:title>${escapeHtml(doc.title)}</dc:title><dc:language>es</dc:language><dc:creator>Atlas</dc:creator><meta property="dcterms:modified">${new Date().toISOString().slice(0, 19)}Z</meta></metadata><manifest>${manifest}</manifest><spine toc="ncx">${pages.map((_p, i) => `<itemref idref="cap${i + 1}"/>`).join("")}</spine></package>` },
    { name: "OEBPS/nav.xhtml", data: `${head}<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="es" xml:lang="es"><head><title>Índice</title></head><body><nav epub:type="toc"><h1>Índice</h1><ol>${pages.map((p, i) => `<li><a href="${p.name}">${escapeHtml(titles[i]!)}</a></li>`).join("")}</ol></nav></body></html>` },
    { name: "OEBPS/toc.ncx", data: `${head}<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head><meta name="dtb:uid" content="${uid}"/></head><docTitle><text>${escapeHtml(doc.title)}</text></docTitle><navMap>${pages.map((p, i) => `<navPoint id="n${i + 1}" playOrder="${i + 1}"><navLabel><text>${escapeHtml(titles[i]!)}</text></navLabel><content src="${p.name}"/></navPoint>`).join("")}</navMap></ncx>` },
    { name: "OEBPS/libro.css", data: "body{line-height:1.5}blockquote{margin-left:1em;font-style:italic}pre{white-space:pre-wrap}.task-list{list-style:none;padding-left:0}" },
    ...pages.map((p) => ({ name: `OEBPS/${p.name}`, data: p.data })),
    ...media.map((m) => ({ name: `OEBPS/${m.name}`, data: m.data })),
  ]);
  return new Blob([blob], { type: "application/epub+zip" });
}

// ---------- PDF ----------
// Texto de verdad (se puede buscar y copiar) con las fuentes que todo lector
// de PDF trae. Lo que esas fuentes no tienen, como un emoji, va dibujado.

const HELV = "278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 278 278 584 584 584 556 1015 667 667 722 722 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 667 667 611 278 278 278 469 556 333 556 556 500 556 556 278 556 556 222 222 500 222 833 556 556 556 556 333 500 278 556 500 722 500 500 500 334 260 334 584 350 556 350 222 556 333 1000 556 556 333 1000 667 333 1000 350 611 350 350 222 222 333 333 350 556 1000 333 1000 500 333 944 350 500 667 278 333 556 556 556 556 260 556 333 737 370 556 584 333 737 333 400 584 333 333 333 556 537 278 333 333 365 556 834 834 834 611 667 667 667 667 667 667 1000 722 667 667 667 667 278 278 278 278 722 722 778 778 778 778 778 584 778 722 722 722 722 667 667 611 556 556 556 556 556 556 889 500 556 556 556 556 278 278 278 278 556 556 556 556 556 556 556 584 611 556 556 556 556 500 556 500".split(" ").map(Number);
const HELV_B = "278 333 474 556 556 889 722 238 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 333 333 584 584 584 611 975 722 722 722 722 667 611 778 722 278 556 722 611 833 722 778 667 778 722 667 611 722 667 944 667 667 611 333 278 333 584 556 333 556 611 556 611 556 333 611 611 278 278 556 278 889 611 611 611 611 389 556 333 611 556 778 556 556 500 389 280 389 584 350 556 350 278 556 500 1000 556 556 333 1000 667 333 1000 350 611 350 350 278 278 500 500 350 556 1000 333 1000 556 333 944 350 500 667 278 333 556 556 556 556 280 556 333 737 370 556 584 333 737 333 400 584 333 333 333 611 556 278 333 333 365 556 834 834 834 611 722 722 722 722 722 722 1000 722 667 667 667 667 278 278 278 278 722 722 778 778 778 778 778 584 778 722 722 722 722 667 667 611 556 556 556 556 556 556 889 556 556 556 556 556 278 278 278 278 611 611 611 611 611 611 611 584 611 611 611 611 611 556 611 556".split(" ").map(Number);
const CP1252 = "€\0‚ƒ„…†‡ˆ‰Š‹Œ\0Ž\0\0‘’“”•–—˜™š›œ\0žŸ";

function winAnsi(ch: string): number | null {
  const c = ch.codePointAt(0) ?? 0;
  if ((c >= 32 && c < 127) || (c >= 160 && c <= 255)) return c;
  const i = c ? CP1252.indexOf(ch) : -1;
  return i >= 0 ? 128 + i : null;
}

interface Font { id: string; widths: number[] | null }
const FONTS: Record<string, Font> = {
  r: { id: "F1", widths: HELV },
  b: { id: "F2", widths: HELV_B },
  i: { id: "F3", widths: HELV },
  bi: { id: "F4", widths: HELV_B },
  c: { id: "F5", widths: null },
};
const fontOf = (s: Span): Font => (s.code ? FONTS.c! : FONTS[`${s.b ? "b" : ""}${s.i ? "i" : ""}` || "r"]!);

type Glyph = { ch: string; code: number | null; w: number; font: Font; span: Span };

async function deflate(data: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === "undefined") return null;
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function toPdfBlob(doc: Doc): Promise<Blob> {
  const W = 612, H = 792, M = 64, FOOT = 60;
  const enc = new TextEncoder();
  const latin = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 255);
  const objects: (Uint8Array[] | null)[] = [null];
  const add = (...parts: (string | Uint8Array)[]) => {
    objects.push(parts.map((p) => (typeof p === "string" ? latin(p) : p)));
    return objects.length - 1;
  };
  const reserve = () => objects.push(null) - 1;
  const pagesId = reserve();
  const xobjects = new Map<string, { id: number; w: number }>();
  const pageIds: number[] = [];
  let ops: string[] = [];
  let links: string[] = [];
  let y = H - M;

  const flush = () => {
    const stream = latin(ops.join("\n"));
    const content = add(`<< /Length ${stream.length} >>\nstream\n`, stream, "\nendstream");
    const annots = links.map((l) => add(l));
    pageIds.push(
      add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${W} ${H}] /Contents ${content} 0 R /Resources RES${annots.length ? ` /Annots [${annots.map((a) => `${a} 0 R`).join(" ")}]` : ""} >>`),
    );
    ops = [];
    links = [];
    y = H - M;
  };
  const room = (h: number) => {
    if (y - h < FOOT && ops.length > 0) flush();
  };

  // Dibuja en un lienzo la letra que las fuentes base no tienen.
  const drawn = async (ch: string): Promise<{ id: number; w: number } | null> => {
    const known = xobjects.get(ch);
    if (known) return known;
    if (typeof document === "undefined") return null;
    const px = 64;
    const cv = document.createElement("canvas");
    const cx = cv.getContext("2d", { willReadFrequently: true });
    if (!cx) return null;
    cx.font = `${px * 0.8}px system-ui, sans-serif`;
    const w = Math.max(1, Math.ceil(cx.measureText(ch).width));
    cv.width = w;
    cv.height = px;
    cx.fillStyle = "#fff";
    cx.fillRect(0, 0, w, px);
    cx.fillStyle = "#222";
    cx.font = `${px * 0.8}px system-ui, sans-serif`;
    cx.textBaseline = "alphabetic";
    cx.fillText(ch, 0, px * 0.78);
    const rgba = cx.getImageData(0, 0, w, px).data;
    const rgb = new Uint8Array(w * px * 3);
    for (let i = 0, j = 0; i < rgba.length; i += 4) {
      rgb[j++] = rgba[i]!; rgb[j++] = rgba[i + 1]!; rgb[j++] = rgba[i + 2]!;
    }
    const z = await deflate(rgb);
    const data = z ?? rgb;
    const id = add(`<< /Type /XObject /Subtype /Image /Width ${w} /Height ${px} /ColorSpace /DeviceRGB /BitsPerComponent 8${z ? " /Filter /FlateDecode" : ""} /Length ${data.length} >>\nstream\n`, data, "\nendstream");
    const x = { id, w: (w / (px * 0.8)) * 1000 };
    xobjects.set(ch, x);
    return x;
  };

  const glyphs = async (spans: Span[]): Promise<Glyph[]> => {
    const out: Glyph[] = [];
    for (const span of spans) {
      const font = fontOf(span);
      for (const ch of span.t.replace(/\t/g, "    ").replace(/[\u200b-\u200d\ufe0e\ufe0f]/g, "")) {
        const code = winAnsi(ch);
        if (code != null) out.push({ ch, code, w: font.widths ? font.widths[code - 32]! : 600, font, span });
        else if (ch >= " ") out.push({ ch, code: null, w: (await drawn(ch))?.w ?? 556, font, span });
      }
    }
    return out;
  };

  const text = async (
    spans: Span[],
    o: { size?: number; indent?: number; mark?: string | boolean; after?: number; color?: string; bar?: boolean } = {},
  ) => {
    const size = o.size ?? 11.5;
    const lead = size * 1.42;
    const x0 = M + (o.indent ?? 0);
    const max = ((W - M - x0) / size) * 1000;
    const gs = await glyphs(spans);
    const rows: Glyph[][] = [];
    let row: Glyph[] = [];
    let width = 0;
    let space = -1;
    for (const g of gs) {
      row.push(g);
      width += g.w;
      if (g.ch === " ") space = row.length;
      if (width > max && g.ch !== " " && row.length > 1) {
        const cut = space > 0 ? space : row.length - 1;
        rows.push(row.slice(0, cut));
        row = row.slice(cut);
        width = row.reduce((a, x) => a + x.w, 0);
        space = -1;
      }
    }
    rows.push(row);
    for (const [n, r] of rows.entries()) {
      room(lead);
      y -= lead;
      const base = y + size * 0.3;
      if (o.bar) ops.push(`0.71 0.29 0.12 rg ${(x0 - 10).toFixed(2)} ${(y - 1).toFixed(2)} 2 ${lead.toFixed(2)} re f`);
      if (n === 0 && typeof o.mark === "string") {
        const hex = [...o.mark].map((c) => (winAnsi(c) ?? 63).toString(16).padStart(2, "0")).join("");
        ops.push(`0.13 g BT /F1 ${size} Tf ${(x0 - 16).toFixed(2)} ${base.toFixed(2)} Td <${hex}> Tj ET`);
      } else if (n === 0 && typeof o.mark === "boolean") {
        const s = size * 0.72, bx = x0 - 16, by = base - 0.5;
        ops.push(`0.35 G 0.9 w ${bx.toFixed(2)} ${by.toFixed(2)} ${s.toFixed(2)} ${s.toFixed(2)} re S`);
        if (o.mark) ops.push(`0.37 0.48 0.35 RG 1.5 w ${(bx + s * 0.2).toFixed(2)} ${(by + s * 0.5).toFixed(2)} m ${(bx + s * 0.42).toFixed(2)} ${(by + s * 0.25).toFixed(2)} l ${(bx + s * 0.82).toFixed(2)} ${(by + s * 0.8).toFixed(2)} l S`);
      }
      let x = x0;
      let i = 0;
      while (i < r.length) {
        const g = r[i]!;
        if (g.code == null) {
          const im = xobjects.get(g.ch);
          const w = (g.w / 1000) * size;
          if (im) ops.push(`q ${w.toFixed(2)} 0 0 ${(size * 1.25).toFixed(2)} ${x.toFixed(2)} ${(base - size * 0.275).toFixed(2)} cm /X${im.id} Do Q`);
          x += w;
          i++;
          continue;
        }
        let j = i;
        let w = 0;
        let hex = "";
        while (j < r.length && r[j]!.span === g.span && r[j]!.code != null) {
          hex += r[j]!.code!.toString(16).padStart(2, "0");
          w += (r[j]!.w / 1000) * size;
          j++;
        }
        const color = g.span.href ? "0.61 0.24 0.09 rg" : (o.color ?? "0.13 g");
        ops.push(`${color} BT /${g.font.id} ${size} Tf ${x.toFixed(2)} ${base.toFixed(2)} Td <${hex}> Tj ET`);
        if (g.span.s) ops.push(`0.13 G 0.7 w ${x.toFixed(2)} ${(base + size * 0.28).toFixed(2)} m ${(x + w).toFixed(2)} ${(base + size * 0.28).toFixed(2)} l S`);
        if (g.span.href) {
          const uri = encodeURI(decodeURI2(g.span.href)).replace(/[()\\]/g, "\\$&");
          links.push(`<< /Type /Annot /Subtype /Link /Border [0 0 0] /Rect [${x.toFixed(2)} ${(base - 2).toFixed(2)} ${(x + w).toFixed(2)} ${(base + size).toFixed(2)}] /A << /S /URI /URI (${uri}) >> >>`);
        }
        x += w;
        i = j;
      }
    }
    y -= o.after ?? size * 0.35;
  };

  for (const [n, p] of doc.parts.entries()) {
    if (n > 0) flush();
    if (p.title) await text([{ t: p.title, b: true }], { size: 21, after: 10 });
    for (const b of numbered(parseBlocks(p.body))) {
      if (b.k === "h") {
        y -= 6;
        room(40);
        await text(b.spans.map((s) => ({ ...s, b: true })), { size: [0, 17, 15, 13, 12][b.n]!, after: 4 });
      } else if (b.k === "p") await text(b.spans);
      else if (b.k === "quote") await text(b.spans.map((s) => ({ ...s, i: true })), { indent: 14, bar: true, color: "0.35 g" });
      else if (b.k === "code") {
        for (const line of b.text.split("\n")) await text([{ t: line || " ", code: true }], { size: 10, indent: 8, after: 0 });
        y -= 6;
      } else if (b.k === "li") await text(b.spans, { indent: 18 + b.depth * 16 + (b.num != null && b.num > 99 ? 8 : 0), mark: b.num == null ? "•" : `${b.num}.`, after: 2 });
      else if (b.k === "task") await text(b.spans, { indent: 18 + b.depth * 16, mark: b.done, after: 2 });
      else if (b.k === "hr") {
        room(20);
        y -= 10;
        ops.push(`0.79 0.74 0.66 RG 0.8 w ${M} ${y.toFixed(2)} m ${W - M} ${y.toFixed(2)} l S`);
        y -= 6;
      } else y -= 5;
    }
    for (const pic of p.pictures) {
      let w = Math.min(W - 2 * M, pic.width * 0.75);
      let h = (w * pic.height) / pic.width;
      const tall = H - M - FOOT - 10;
      if (h > tall) { w = (w * tall) / h; h = tall; }
      room(h + 10);
      const id = add(`<< /Type /XObject /Subtype /Image /Width ${pic.width} /Height ${pic.height} /ColorSpace /${pic.gray ? "DeviceGray" : "DeviceRGB"} /BitsPerComponent 8 /Filter /DCTDecode /Length ${pic.bytes.length} >>\nstream\n`, pic.bytes, "\nendstream");
      xobjects.set(`img${id}`, { id, w: 0 });
      y -= h + 8;
      ops.push(`q ${w.toFixed(2)} 0 0 ${h.toFixed(2)} ${M} ${y.toFixed(2)} cm /X${id} Do Q`);
    }
    for (const l of p.links) await text([{ t: l, href: l }]);
  }
  flush();

  const font = (name: string) => add(`<< /Type /Font /Subtype /Type1 /BaseFont /${name} /Encoding /WinAnsiEncoding >>`);
  const f = ["Helvetica", "Helvetica-Bold", "Helvetica-Oblique", "Helvetica-BoldOblique", "Courier"].map(font);
  const xo = [...xobjects.values()].map((x) => `/X${x.id} ${x.id} 0 R`).join(" ");
  const res = add(`<< /Font << ${f.map((id, i) => `/F${i + 1} ${id} 0 R`).join(" ")} >>${xo ? ` /XObject << ${xo} >>` : ""} >>`);
  for (const id of pageIds) {
    const s = String.fromCharCode(...objects[id]![0]!);
    objects[id] = [latin(s.replace("/Resources RES", `/Resources ${res} 0 R`))];
  }
  objects[pagesId] = [latin(`<< /Type /Pages /Kids [${pageIds.map((p) => `${p} 0 R`).join(" ")}] /Count ${pageIds.length} >>`)];
  const catalog = add(`<< /Type /Catalog /Pages ${pagesId} 0 R /Lang (es) >>`);
  const title16 = [...`\uFEFF${doc.title}`].join("").split("").map((c) => c.charCodeAt(0).toString(16).padStart(4, "0")).join("");
  const info = add(`<< /Title <${title16}> /Creator (Atlas) >>`);

  const chunks: Uint8Array[] = [latin("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")];
  let offset = chunks[0]!.length;
  const offsets: number[] = [];
  for (let i = 1; i < objects.length; i++) {
    offsets.push(offset);
    for (const c of [latin(`${i} 0 obj\n`), ...objects[i]!, latin("\nendobj\n")]) {
      chunks.push(c);
      offset += c.length;
    }
  }
  chunks.push(
    enc.encode(
      `xref\n0 ${objects.length}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objects.length} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${offset}\n%%EOF\n`,
    ),
  );
  return new Blob(chunks as BlobPart[], { type: "application/pdf" });
}

function decodeURI2(u: string): string {
  try {
    return decodeURI(u);
  } catch {
    return u;
  }
}
