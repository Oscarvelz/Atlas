import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import {
  AudioLines, Camera, ChevronLeft, ChevronRight, Download, ExternalLink, FileText, Film, Image as ImageIcon, ImagePlus, Link2,
  Paperclip, Pencil, Share2, Trash2, Upload, X,
} from "lucide-react";
import { api, storage } from "./api";
import { blobToDataUrl, fileUrl, getFile, isRef, refKey, sizeLabel, storeFile, toJpeg, type Kind } from "./files";
import { download, noteName, plural, tagsFor, type Attachment, type Bundle, type Note, type State } from "./lib";
import { go, up } from "./nav";
import { can, canShare, linkInfo, sendFile, shareOut, type Incoming } from "./shell";
import { Over } from "./Over";
import { BackButton, Field, MenuRow, Segmented, Sheet, tagStyle, useDialog, useMut, useSay } from "./ui";

type NewAttachment = Omit<Attachment, "id">;
const KIND_ICON: Record<string, ReactNode> = {
  imagen: <ImageIcon size={20} aria-hidden />, video: <Film size={20} aria-hidden />, audio: <AudioLines size={20} aria-hidden />,
  enlace: <Link2 size={20} aria-hidden />, archivo: <FileText size={20} aria-hidden />,
};

/** Dirección que el navegador puede enseñar, venga de donde venga. */
export function useUrl(url: string | undefined, thumb = false): string | null | undefined {
  const stored = url != null && isRef(url);
  const [ready, setReady] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (!stored) return;
    let on = true;
    void fileUrl(url!, thumb).then((u) => { if (on) setReady(u); });
    return () => { on = false; };
  }, [url, stored, thumb]);
  if (!url) return null;
  return stored ? ready : /^(https?:|data:image\/)/i.test(url) ? url : null;
}

function Picture({ url, alt, thumb, className, contain }: { url: string; alt: string; thumb?: boolean; className?: string; contain?: boolean }) {
  const src = useUrl(url, thumb);
  const [bad, setBad] = useState(false);
  if (src === null || bad) return <span className={`flex items-center justify-center ${className ?? ""}`} style={{ background: "var(--surface-alt)", color: "var(--dim)" }}><ImageIcon size={20} aria-label="Imagen que no se puede abrir" /></span>;
  return <img src={src} alt={alt} loading="lazy" onError={() => setBad(true)} className={`${contain ? "object-contain" : "object-cover"} ${className ?? ""}`} style={{ background: "var(--surface-alt)" }} />;
}

/** Miniaturas de una tarjeta: fotos y videos se ven; lo demás lleva su icono. */
export function CardFiles({ note, max, big }: { note: Note; max: number; big?: boolean }) {
  const shown = note.attachments.slice(0, max);
  if (shown.length === 0) return null;
  const rest = note.attachments.length - shown.length;
  const visual = (a: Attachment) => a.kind === "imagen" || (a.kind === "video" && isRef(a.url)) || (a.kind === "enlace" && a.image);
  return (
    <span className="mt-2 flex flex-wrap items-center gap-1.5">
      {shown.map((a) => visual(a) ? (
        <span key={a.id} className={`relative overflow-hidden rounded-lg ${big && shown.length === 1 ? "w-full" : ""}`}>
          <Picture url={a.kind === "enlace" ? a.image! : a.url} thumb alt="" className={big && shown.length === 1 ? "block h-32 w-full" : "block h-16 w-16"} />
          {a.kind === "video" ? <span className="absolute bottom-1 left-1 rounded-md p-0.5" style={{ background: "rgb(0 0 0 / 0.65)", color: "#fff" }}><Film size={13} aria-label="Video" /></span> : null}
        </span>
      ) : (
        <span key={a.id} className="tag max-w-full"><span className="flex shrink-0 [&_svg]:h-3.5 [&_svg]:w-3.5">{KIND_ICON[a.kind]}</span><span>{(a.name || a.url.replace(/^https?:\/\/(www\.)?/, "")).slice(0, 28)}</span></span>
      ))}
      {rest > 0 ? <span className="tiny font-bold">y {rest} más</span> : null}
    </span>
  );
}

// ---------- Elegir archivos ----------

/** Guarda lo elegido; lo que falla se dice y no detiene a los demás. */
async function keepAll(files: File[], original: boolean, step?: (n: number) => void): Promise<{ items: NewAttachment[]; errors: string[] }> {
  const items: NewAttachment[] = [], errors: string[] = [];
  for (const [i, f] of files.entries()) {
    step?.(i + 1);
    try {
      items.push(await storeFile(f, f.name || "archivo", original));
    } catch (e) {
      // Sin IndexedDB todavía cabe una foto pequeña dentro de la nota.
      const small = storage.get().noFiles && /^image\//.test(f.type) ? await toJpeg(f, 1280, 0.6) : null;
      const url = small ? await blobToDataUrl(small) : "";
      const { used, limit } = storage.usage();
      if (url && used + url.length < limit) items.push({ url, kind: "imagen", name: f.name, size: small!.size });
      else errors.push(e instanceof Error ? e.message : `«${f.name}» no se pudo guardar.`);
    }
  }
  return { items, errors };
}

function Pickers({ onFiles, id }: { onFiles: (f: File[]) => void; id: string }) {
  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.target.files ?? [])];
    e.target.value = "";
    if (files.length > 0) onFiles(files);
  };
  // Una computadora no tiene cámara trasera que abrir: ahí no se ofrece.
  const camera = can("camara") || (!can("recibir") && window.matchMedia("(pointer: coarse)").matches);
  return (
    <div className={`grid gap-2 ${camera ? "grid-cols-3" : "grid-cols-2"}`}>
      <label htmlFor={id} className="tool cursor-pointer"><ImagePlus size={19} aria-hidden /> Fotos y videos</label>
      <input id={id} type="file" multiple accept="image/*,video/*" className="hidden" onChange={pick} />
      {camera ? (
        <>
          <label htmlFor={`${id}-cam`} className="tool cursor-pointer"><Camera size={19} aria-hidden /> Cámara</label>
          <input id={`${id}-cam`} type="file" accept="image/*" capture="environment" className="hidden" onChange={pick} />
        </>
      ) : null}
      <label htmlFor={`${id}-any`} className="tool cursor-pointer"><Paperclip size={19} aria-hidden /> Otro archivo</label>
      <input id={`${id}-any`} type="file" multiple className="hidden" onChange={pick} />
    </div>
  );
}

function webAddress(raw: string): string | null {
  const full = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`;
  try {
    const u = new URL(full);
    return /^https?:$/.test(u.protocol) && /\./.test(u.hostname) ? full : null;
  } catch {
    return null;
  }
}

/** Título, sitio e imagen de un enlace; solo con la carcasa y si la persona lo activó. */
async function describeLink(url: string): Promise<Partial<NewAttachment>> {
  const info = await linkInfo(url);
  if (!info) return {};
  let image: string | undefined;
  if (/^data:image\//.test(info.image)) {
    const blob = await (await fetch(info.image)).blob().catch(() => null);
    const small = blob ? await toJpeg(blob, 640, 0.8) : null;
    if (small) image = await storeFile(small, "vista.jpg", true).then((s) => s.url, () => undefined);
  }
  return { name: info.title || undefined, text: info.text || undefined, site: info.site || undefined, image };
}
export const wantsPreviews = (state: State) => can("enlaces") && state.settings.linkPreviews === "si";

// ---------- Adjuntos de una nota ----------

/** Lo que se suelta sobre la nota entra por aquí. */
export interface AttachmentDrop { add: (files: File[]) => void }
export function AttachmentSection({ state, note, drop }: { state: State; note: Note; drop?: RefObject<AttachmentDrop | null> }) {
  const addAttachments = useMut(api.addAttachments);
  const deleteAttachment = useMut(api.deleteAttachment);
  const updateAttachment = useMut(api.updateAttachment);
  const say = useSay();
  const [url, setUrl] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const [menuId, setMenuId] = useState<number | null>(null);
  const [renaming, setRenaming] = useState<Attachment | null>(null);

  const add = async (files: File[]) => {
    setErrors([]);
    const r = await keepAll(files, state.settings.photoQuality === "original", (n) => setBusy(`Guardando ${n} de ${files.length}`));
    setBusy("");
    setErrors(r.errors);
    if (r.items.length > 0) addAttachments.mutate({ noteId: note.id, items: r.items }, { onSuccess: () => say(`${plural(r.items.length, "archivo guardado", "archivos guardados")} en la nota.`, { undo: true }) });
  };
  if (drop) drop.current = { add: (f) => void add(f) };
  const remove = (id: number) => deleteAttachment.mutate({ id }, { onSuccess: () => say("Adjunto quitado.", { undo: true }) });
  const visual = note.attachments.filter((a) => a.kind === "imagen" || a.kind === "video");
  const rest = note.attachments.filter((a) => a.kind !== "imagen" && a.kind !== "video");
  const menu = note.attachments.find((a) => a.id === menuId);

  return (
    <section className="card mt-3 p-3.5">
      <h2 className="section flex items-center gap-2"><Paperclip size={18} aria-hidden className="dim" /> Adjuntos{note.attachments.length > 0 ? <span className="tiny dim font-bold">{plural(note.attachments.length, "archivo")}</span> : null}</h2>
      {visual.length > 0 ? (
        <div className={`mt-2.5 grid gap-2 ${visual.length === 1 ? "" : "grid-cols-2 @[34rem]:grid-cols-3"}`}>
          {visual.map((a, i) => (
            <button key={a.id} type="button" onClick={() => setOpen(i)} aria-label={`Ver ${a.name ?? (a.kind === "video" ? "video" : "imagen")}`} className="relative block overflow-hidden rounded-xl border" style={{ borderColor: "var(--border)" }}>
              <Picture url={a.url} thumb={visual.length > 1 || a.kind === "video"} alt={a.name ?? "Imagen adjunta"} contain={visual.length === 1} className={visual.length === 1 ? "block max-h-96 min-h-24 w-full" : "block aspect-square w-full"} />
              {a.kind === "video" ? <span className="absolute bottom-2 left-2 rounded-lg p-1" style={{ background: "rgb(0 0 0 / 0.65)", color: "#fff" }}><Film size={18} aria-hidden /></span> : null}
            </button>
          ))}
        </div>
      ) : null}
      {rest.length > 0 ? (
        <div className="card list mt-2.5">
          {rest.map((a) => (
            <div key={a.id} className="flex items-center">
              {a.kind === "enlace" ? (
                <a href={a.url} target="_blank" rel="noreferrer" className="row min-w-0 flex-1">
                  {a.image ? <Picture url={a.image} thumb alt="" className="h-12 w-16 shrink-0 rounded-lg" /> : <span className="dim">{KIND_ICON.enlace}</span>}
                  <span className="min-w-0 flex-1">
                    {a.name ? <span className="block font-bold leading-snug" style={{ overflowWrap: "anywhere" }}>{a.name}</span> : null}
                    <span className="small block break-all font-semibold underline" style={{ color: "var(--accent-text)" }}>{a.name ? a.site || new URL(a.url).hostname : a.url}</span>
                  </span>
                </a>
              ) : (
                <button type="button" onClick={() => setMenuId(a.id)} className="row min-w-0 flex-1">
                  <span className="dim">{KIND_ICON[a.kind] ?? KIND_ICON.archivo}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-bold leading-snug" style={{ overflowWrap: "anywhere" }}>{a.name || "Archivo"}</span>
                    {a.size ? <span className="tiny dim block">{sizeLabel(a.size)}</span> : null}
                  </span>
                </button>
              )}
              {a.kind === "audio" ? <AudioBar url={a.url} /> : null}
              <button type="button" aria-label={`Quitar ${a.name || "adjunto"}`} onClick={() => remove(a.id)} className="icon-btn"><Trash2 size={18} aria-hidden /></button>
            </div>
          ))}
        </div>
      ) : null}
      <div className="mt-2.5"><Pickers id="attach-file" onFiles={(f) => void add(f)} /></div>
      {busy ? <p className="small dim mt-2 font-semibold" role="status">{busy}</p> : null}
      <form
        className="mt-2 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const raw = url.trim();
          if (!raw) return setErrors(["Pega primero la dirección."]);
          const full = webAddress(raw);
          if (!full) return setErrors(["Eso no es una dirección web. Debe parecerse a https://sitio.com"]);
          setErrors([]);
          const image = /\.(png|jpe?g|gif|webp|avif|svg)(\?|#|$)/i.test(full);
          addAttachments.mutate({ noteId: note.id, items: [{ url: full, kind: image ? "imagen" : "enlace" }] }, {
            onSuccess: ({ ids }) => {
              setUrl("");
              if (!image && wantsPreviews(state)) void describeLink(full).then((patch) => { if (patch.name || patch.image) updateAttachment.mutate({ id: ids[0]!, patch }); });
            },
          });
        }}
      >
        <input aria-label="Dirección de un enlace o imagen" inputMode="url" value={url} onChange={(e) => { setUrl(e.target.value); setErrors([]); }} placeholder="O pega un enlace" className="field min-w-0 flex-1" />
        <button type="submit" className="btn">Añadir</button>
      </form>
      {errors.map((x) => <p key={x} className="error" role="alert">{x}</p>)}

      {open != null && visual[open] ? (
        <Viewer items={visual} at={open} onAt={setOpen} onClose={() => setOpen(null)} onRemove={(id) => { setOpen(null); remove(id); }} onRename={(a) => { setOpen(null); setRenaming(a); }} />
      ) : null}
      {menu ? <FileMenu file={menu} onClose={() => setMenuId(null)} onRename={() => { setRenaming(menu); setMenuId(null); }} onRemove={() => { remove(menu.id); setMenuId(null); }} /> : null}
      {renaming ? <RenameSheet file={renaming} onClose={() => setRenaming(null)} onSave={(name) => { updateAttachment.mutate({ id: renaming.id, patch: { name } }); setRenaming(null); }} /> : null}
    </section>
  );
}

function AudioBar({ url }: { url: string }) {
  const src = useUrl(url);
  return src ? <audio controls src={src} className="h-10 w-36 @[34rem]:w-56" preload="none" /> : null;
}

function RenameSheet({ file, onClose, onSave }: { file: Attachment; onClose: () => void; onSave: (name: string) => void }) {
  const [name, setName] = useState(file.name ?? "");
  return (
    <Sheet title="Cambiar el nombre" icon={<Pencil size={20} aria-hidden />} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); if (name.trim()) onSave(name.trim()); }}>
        <Field label="Nombre del archivo">{(id) => <input id={id} value={name} onChange={(e) => setName(e.target.value)} className="field" />}</Field>
        <button type="submit" disabled={!name.trim()} className="btn btn-main mt-4 w-full">Guardar nombre</button>
      </form>
    </Sheet>
  );
}

const readFile = async (a: Attachment): Promise<File> => {
  const name = a.name || "archivo";
  if (isRef(a.url)) {
    const f = await getFile(refKey(a.url));
    if (!f) throw new Error("Ese archivo ya no está en este dispositivo.");
    return new File([f.blob], name, { type: f.blob.type });
  }
  const blob = await (await fetch(a.url)).blob();
  return new File([blob], name, { type: blob.type });
};

function useFileActions() {
  const say = useSay();
  const run = (f: () => Promise<void>) => void f().catch((e: unknown) => say(e instanceof Error ? e.message : "No se pudo abrir ese archivo."));
  return {
    save: (a: Attachment) => run(async () => { const f = await readFile(a); download(f.name, f, f.type); say(`Descargado: ${f.name}`); }),
    share: (a: Attachment) => run(async () => void (await shareOut("", "", [await readFile(a)]))),
    open: (a: Attachment) => run(async () => { const f = await readFile(a); if (!(await sendFile(f, f.name, "abrir"))) throw new Error("Ninguna app puede abrir ese archivo."); }),
  };
}

function FileMenu({ file, onClose, onRename, onRemove }: { file: Attachment; onClose: () => void; onRename: () => void; onRemove: () => void }) {
  const act = useFileActions();
  return (
    <Sheet title={file.name || "Archivo"} icon={KIND_ICON[file.kind]} onClose={onClose}>
      {can("abrir") ? <MenuRow icon={<ExternalLink size={19} aria-hidden />} label="Abrir con otra app" onClick={() => { act.open(file); onClose(); }} /> : null}
      <MenuRow icon={<Download size={19} aria-hidden />} label="Descargar" onClick={() => { act.save(file); onClose(); }} />
      {canShare() ? <MenuRow icon={<Share2 size={19} aria-hidden />} label="Compartir" onClick={() => { act.share(file); onClose(); }} /> : null}
      <MenuRow icon={<Pencil size={19} aria-hidden />} label="Cambiar el nombre" onClick={onRename} />
      <MenuRow icon={<Trash2 size={19} aria-hidden />} label="Quitar de la nota" danger onClick={onRemove} />
    </Sheet>
  );
}

/** Visor a pantalla completa. */
export function Viewer({ items, at, onAt, onClose, onRemove, onRename }: { items: Attachment[]; at: number; onAt: (i: number) => void; onClose: () => void; onRemove?: (id: number) => void; onRename?: (a: Attachment) => void }) {
  const { ref, onKeyDown } = useDialog(onClose);
  const act = useFileActions();
  const a = items[at]!;
  const src = useUrl(a.url);
  const [zoom, setZoom] = useState(false);
  const from = useRef<number | null>(null);
  const jump = (d: -1 | 1) => { if (items[at + d]) { setZoom(false); onAt(at + d); } };
  return (
    <Over><div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={a.name || "Imagen"} className="viewer" onKeyDown={(e) => { if (e.key === "ArrowLeft") jump(-1); else if (e.key === "ArrowRight") jump(1); else onKeyDown(e); }}>
      <div className="flex items-center gap-1 px-2 pt-1.5">
        <button type="button" aria-label="Cerrar" onClick={onClose} className="icon-btn"><X size={22} aria-hidden /></button>
        <span className="small min-w-0 flex-1 font-bold" style={{ overflowWrap: "anywhere" }}>{a.name}{items.length > 1 ? ` (${at + 1} de ${items.length})` : ""}</span>
      </div>
      <div
        className={`flex min-h-0 flex-1 ${zoom ? "overflow-auto" : "items-center justify-center overflow-hidden"}`}
        onPointerDown={(e) => { from.current = e.clientX; }}
        onPointerUp={(e) => { const d = e.clientX - (from.current ?? e.clientX); from.current = null; if (!zoom && Math.abs(d) > 60) jump(d < 0 ? 1 : -1); }}
      >
        {src === undefined ? null : src === null ? <p className="p-6 text-center">Este archivo ya no se puede abrir.</p> : a.kind === "video" ? (
          <video src={src} controls autoPlay playsInline className="max-h-full max-w-full" />
        ) : (
          <button type="button" aria-label={zoom ? "Ver entera" : "Acercar"} onClick={() => setZoom(!zoom)} className={zoom ? "m-auto" : "contents"}>
            <img src={src} alt={a.name || "Imagen adjunta"} draggable={false} className={zoom ? "max-w-none" : "max-h-full max-w-full object-contain"} style={zoom ? { width: "240vw" } : undefined} />
          </button>
        )}
      </div>
      <div className="flex justify-center gap-1 pb-2">
        <button type="button" aria-label="Anterior" disabled={at === 0} onClick={() => jump(-1)} className="icon-btn"><ChevronLeft size={22} aria-hidden /></button>
        <button type="button" aria-label="Descargar" onClick={() => act.save(a)} className="icon-btn"><Download size={20} aria-hidden /></button>
        {canShare() ? <button type="button" aria-label="Compartir" onClick={() => act.share(a)} className="icon-btn"><Share2 size={20} aria-hidden /></button> : null}
        {onRename ? <button type="button" aria-label="Cambiar el nombre" onClick={() => onRename(a)} className="icon-btn"><Pencil size={19} aria-hidden /></button> : null}
        {onRemove ? <button type="button" aria-label="Quitar de la nota" onClick={() => onRemove(a.id)} className="icon-btn"><Trash2 size={20} aria-hidden /></button> : null}
        <button type="button" aria-label="Siguiente" disabled={at === items.length - 1} onClick={() => jump(1)} className="icon-btn"><ChevronRight size={22} aria-hidden /></button>
      </div>
    </div></Over>
  );
}

// ---------- Guardar en Atlas ----------

/** Lo que llega de otra app o se elige desde un bundle: dónde va y cómo. */
export function SaveSheet({ state, bundle, incoming, onClose }: { state: State; bundle?: Bundle; incoming?: Incoming; onClose: () => void }) {
  const open = state.bundles.filter((b) => !b.archived);
  const last = Number(state.settings.lastSaved ?? "");
  const [target, setTarget] = useState<number | null>(bundle?.id ?? open.find((b) => b.id === last)?.id ?? open[0]?.id ?? null);
  const [files, setFiles] = useState<File[]>(incoming?.files ?? []);
  const [title, setTitle] = useState(incoming?.subject ?? "");
  const [text, setText] = useState(incoming?.text ?? "");
  const [split, setSplit] = useState<"una" | "varias">("una");
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState("");
  const to = open.find((b) => b.id === target) ?? bundle;
  const [tagIds, setTagIds] = useState<number[]>(to?.defaultTagIds ?? []);
  const createNotes = useMut(api.createNotes);
  const saveSetting = useMut(api.saveSetting);
  const say = useSay();
  const tags = to ? tagsFor(state, to) : [];
  const link = webAddress(text.trim());
  const onlyLink = link != null && /^https?:/i.test(text.trim()) && !/\s/.test(text.trim());
  const nothing = files.length === 0 && !text.trim() && !title.trim();

  const save = async () => {
    if (!to) return;
    const r = await keepAll(files, state.settings.photoQuality === "original", (n) => setBusy(`Guardando ${n} de ${files.length}`));
    setBusy("");
    if (r.errors.length > 0 && r.items.length === 0 && !text.trim() && !title.trim()) return setErrors(r.errors);
    const info = onlyLink && wantsPreviews(state) ? await describeLink(link) : {};
    const links: NewAttachment[] = onlyLink ? [{ url: link, kind: "enlace", ...info }] : [];
    const own = { title: title.trim() || info.name || "", body: onlyLink ? "" : text.trim() };
    const notes = split === "varias" && r.items.length > 1
      ? [...(own.title || own.body || links.length ? [{ ...own, attachments: links }] : []), ...r.items.map((a) => ({ title: (a.name ?? "").replace(/\.[^.]+$/, ""), body: "", attachments: [a] }))]
      : [{ ...own, attachments: [...links, ...r.items] }];
    if (!bundle) saveSetting.mutate({ key: "lastSaved", value: String(to.id) });
    createNotes.mutate({ bundleId: to.id, notes, tagIds }, {
      onSuccess: ({ ids }) => {
        const failed = r.errors.length > 0 ? ` ${plural(r.errors.length, "archivo")} no entr${r.errors.length === 1 ? "ó" : "aron"}: ${r.errors[0]}` : "";
        say(`${plural(ids.length, "nota guardada", "notas guardadas")} en «${to.name}».${failed}`, { action: { label: "Abrir", run: () => go(ids.length === 1 ? { name: "note", bundleId: to.id, noteId: ids[0]! } : { name: "bundle", bundleId: to.id }) } });
        onClose();
      },
    });
  };

  return (
    <Sheet title={bundle ? `Subir a ${bundle.name}` : "Guardar en Atlas"} icon={<Upload size={20} aria-hidden />} onClose={onClose}>
      <div className="space-y-4">
        {files.length > 0 ? (
          <div className="card list">
            {files.map((f, i) => (
              <div key={i} className="flex items-center gap-2 pl-3">
                <Preview file={f} />
                <span className="min-w-0 flex-1 py-2"><span className="block font-bold leading-snug" style={{ overflowWrap: "anywhere" }}>{f.name}</span><span className="tiny dim">{sizeLabel(f.size)}</span></span>
                <button type="button" aria-label={`No guardar ${f.name}`} onClick={() => setFiles(files.filter((_, k) => k !== i))} className="icon-btn"><X size={18} aria-hidden /></button>
              </div>
            ))}
          </div>
        ) : null}
        {incoming && !bundle ? null : <Pickers id="save-files" onFiles={(f) => setFiles([...files, ...f])} />}
        <Field label="Título (opcional)">{(id) => <input id={id} value={title} onChange={(e) => setTitle(e.target.value)} className="field" />}</Field>
        <Field label={onlyLink ? "Enlace" : "Texto (opcional)"}>{(id) => <textarea id={id} value={text} onChange={(e) => setText(e.target.value)} rows={text ? 4 : 2} className="field resize-none" />}</Field>
        {files.length > 1 ? (
          <div>
            <span className="label">Los {files.length} archivos van en</span>
            <Segmented label="Cómo se guardan los archivos" value={split} onChange={setSplit} options={[{ value: "una", label: "Una sola nota" }, { value: "varias", label: "Una nota cada uno" }]} />
          </div>
        ) : null}
        {bundle ? null : open.length === 0 ? <p className="error">Crea primero un bundle: Atlas no tiene dónde guardarlo.</p> : (
          <Field label="Bundle">
            {(id) => (
              <select id={id} value={target ?? ""} onChange={(e) => { const next = Number(e.target.value); setTarget(next); setTagIds(state.bundles.find((b) => b.id === next)?.defaultTagIds ?? []); }} className="field">
                {open.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            )}
          </Field>
        )}
        <TagPick tags={tags} value={tagIds} onChange={setTagIds} />
        {errors.map((x) => <p key={x} className="error" role="alert">{x}</p>)}
        <button type="button" disabled={nothing || !to || busy !== ""} onClick={() => void save()} className="btn btn-main w-full">{busy || (split === "varias" && files.length > 1 ? `Guardar ${files.length} notas` : "Guardar nota")}</button>
      </div>
    </Sheet>
  );
}

function Preview({ file }: { file: File }) {
  const url = useMemo(() => (/^image\//.test(file.type) ? URL.createObjectURL(file) : null), [file]);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  if (url) return <img src={url} alt="" className="h-11 w-11 shrink-0 rounded-lg object-cover" />;
  const kind = /^video\//.test(file.type) ? "video" : /^audio\//.test(file.type) ? "audio" : "archivo";
  return <span className="dim flex h-11 w-11 shrink-0 items-center justify-center">{KIND_ICON[kind]}</span>;
}

export function TagPick({ tags, value, onChange, label = "Etiquetas" }: { tags: { id: number; name: string; color: string }[]; value: number[]; onChange: (ids: number[]) => void; label?: string }) {
  if (tags.length === 0) return null;
  return (
    <div role="group" aria-label={label}>
      <span className="label">{label}</span>
      <div className="flex flex-wrap gap-2">
        {tags.map((t) => {
          const on = value.includes(t.id);
          return <button key={t.id} type="button" aria-pressed={on} onClick={() => onChange(on ? value.filter((x) => x !== t.id) : [...value, t.id])} className="chip" style={tagStyle(t.color)}>{on ? null : <span className="dot" aria-hidden />}{t.name}</button>;
        })}
      </div>
    </div>
  );
}

// ---------- Página de archivos ----------

export function FilesPage({ state }: { state: State }) {
  const [filter, setFilter] = useState<"todo" | "fotos" | "otros" | "enlaces">("todo");
  const [open, setOpen] = useState<number | null>(null);
  const deleteAttachment = useMut(api.deleteAttachment);
  const say = useSay();
  const act = useFileActions();
  const all = useMemo(() => state.notes.filter((n) => !n.trashed).flatMap((n) => n.attachments.map((a) => ({ a, n }))).sort((x, y) => y.a.id - x.a.id), [state.notes]);
  const visual = all.filter(({ a }) => a.kind === "imagen" || a.kind === "video");
  const links = all.filter(({ a }) => a.kind === "enlace");
  const others = all.filter(({ a }) => a.kind === "audio" || a.kind === "archivo");
  const total = all.reduce((m, { a }) => m + (a.size ?? 0), 0);
  const list = filter === "enlaces" ? links : filter === "otros" ? others : filter === "todo" ? [...others, ...links] : [];
  const showPics = filter === "todo" || filter === "fotos";
  return (
    <main className="page page-wide">
      <div className="flex items-center gap-1 pt-2">
        <BackButton label="Volver a Ajustes" onClick={up} />
        <h1 className="title flex-1">Archivos</h1>
      </div>
      <p className="small dim mt-1">{all.length > 0 ? `${plural(all.length, "adjunto")} en tus notas, ${sizeLabel(total)} en este dispositivo.` : "Lo que adjuntes a tus notas se junta aquí."}</p>
      {all.length > 0 ? (
        <div className="mt-3"><Segmented label="Qué archivos ver" value={filter} onChange={setFilter} options={[{ value: "todo", label: "Todo" }, { value: "fotos", label: `Fotos (${visual.length})` }, { value: "otros", label: `Otros (${others.length})` }, { value: "enlaces", label: `Enlaces (${links.length})` }]} /></div>
      ) : (
        <div className="empty mt-6"><p className="section">Todavía no hay archivos.</p><p className="small dim mt-1.5">Abre una nota y toca «Fotos y videos», o sube varios desde un bundle.</p></div>
      )}
      {showPics && visual.length > 0 ? (
        <div className="mt-4 grid grid-cols-3 gap-1.5 @[34rem]:grid-cols-5 @[60rem]:grid-cols-7 @[80rem]:grid-cols-9">
          {visual.map(({ a, n }, i) => (
            <button key={a.id} type="button" onClick={() => setOpen(i)} aria-label={`Ver ${a.name ?? "imagen"}, de ${noteName(n)}`} className="relative overflow-hidden rounded-xl">
              <Picture url={a.url} thumb alt="" className="block aspect-square w-full" />
              {a.kind === "video" ? <span className="absolute bottom-1 left-1 rounded-md p-0.5" style={{ background: "rgb(0 0 0 / 0.65)", color: "#fff" }}><Film size={15} aria-hidden /></span> : null}
            </button>
          ))}
        </div>
      ) : null}
      {list.length > 0 ? (
        <div className="card list mt-4 list-cols">
          {list.map(({ a, n }) => (
            <div key={a.id} className="flex items-center">
              <button type="button" onClick={() => go({ name: "note", bundleId: n.bundleId, noteId: n.id })} className="row min-w-0 flex-1">
                <span className="dim">{KIND_ICON[a.kind as Kind] ?? KIND_ICON.archivo}</span>
                <span className="min-w-0 flex-1">
                  <span className="block break-all font-bold leading-snug">{a.name || a.url.replace(/^https?:\/\//, "")}</span>
                  <span className="tiny dim block">{noteName(n)}{a.size ? ` · ${sizeLabel(a.size)}` : ""}</span>
                </span>
              </button>
              {a.kind === "enlace" ? <a href={a.url} target="_blank" rel="noreferrer" aria-label={`Abrir ${a.name || a.url}`} className="icon-btn"><ExternalLink size={18} aria-hidden /></a> : <button type="button" aria-label={`Descargar ${a.name || "archivo"}`} onClick={() => act.save(a)} className="icon-btn"><Download size={18} aria-hidden /></button>}
              <button type="button" aria-label={`Quitar ${a.name || "adjunto"} de su nota`} onClick={() => deleteAttachment.mutate({ id: a.id }, { onSuccess: () => say("Adjunto quitado.", { undo: true }) })} className="icon-btn"><Trash2 size={18} aria-hidden /></button>
            </div>
          ))}
        </div>
      ) : all.length > 0 && !(showPics && visual.length > 0) ? <p className="empty dim mt-6">No hay nada de este tipo.</p> : null}
      {open != null && visual[open] ? (
        <Viewer items={visual.map((v) => v.a)} at={open} onAt={setOpen} onClose={() => setOpen(null)} onRemove={(id) => { setOpen(null); deleteAttachment.mutate({ id }, { onSuccess: () => say("Adjunto quitado.", { undo: true }) }); }} />
      ) : null}
    </main>
  );
}
