// Zip sin comprimir (las fotos ya vienen comprimidas) y su lector.
// Trabaja con trozos de Blob, para no cargar el respaldo entero en memoria.

const TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

async function crcOf(blob: Blob): Promise<number> {
  let crc = 0xffffffff;
  for (let at = 0; at < blob.size; at += 4_000_000) {
    const part = new Uint8Array(await blob.slice(at, at + 4_000_000).arrayBuffer());
    for (let i = 0; i < part.length; i++) crc = TABLE[(crc ^ part[i]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export async function makeZip(entries: { name: string; blob: Blob }[]): Promise<Blob> {
  const parts: BlobPart[] = [], central: BlobPart[] = [];
  let offset = 0, size = 0;
  for (const e of entries) {
    const name = new TextEncoder().encode(e.name);
    const crc = await crcOf(e.blob);
    const fields = (v: DataView, at: number) => {
      v.setUint16(at, 20, true); v.setUint16(at + 2, 0x0800, true); v.setUint32(at + 6, 0x5a210000, true);
      v.setUint32(at + 10, crc, true); v.setUint32(at + 14, e.blob.size, true); v.setUint32(at + 18, e.blob.size, true);
      v.setUint16(at + 22, name.length, true);
    };
    const head = new DataView(new ArrayBuffer(30));
    head.setUint32(0, 0x04034b50, true);
    fields(head, 4);
    parts.push(head.buffer, name, e.blob);
    const dir = new DataView(new ArrayBuffer(46));
    dir.setUint32(0, 0x02014b50, true);
    dir.setUint16(4, 20, true);
    fields(dir, 6);
    dir.setUint32(42, offset, true);
    central.push(dir.buffer, name);
    offset += 30 + name.length + e.blob.size;
    size += 46 + name.length;
  }
  if (offset + size > 0xfffffff0 || entries.length > 65_000) throw new Error("El respaldo pasa de 4 GB y no cabe en un solo archivo.");
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, size, true);
  end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end.buffer], { type: "application/zip" });
}

export async function isZip(blob: Blob): Promise<boolean> {
  const b = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
  return b[0] === 0x50 && b[1] === 0x4b && b[2] === 3 && b[3] === 4;
}

/** Lee el índice del zip; cada archivo se saca solo cuando se pide. */
export async function readZip(blob: Blob): Promise<Map<string, () => Promise<Blob>>> {
  const bad = () => new Error("El archivo zip está dañado o incompleto.");
  const tailAt = Math.max(0, blob.size - 66_000);
  const tail = new DataView(await blob.slice(tailAt).arrayBuffer());
  let e = tail.byteLength - 22;
  while (e >= 0 && tail.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw bad();
  const count = tail.getUint16(e + 10, true), size = tail.getUint32(e + 12, true), at = tail.getUint32(e + 16, true);
  const dir = new DataView(await blob.slice(at, at + size).arrayBuffer());
  const out = new Map<string, () => Promise<Blob>>();
  let p = 0;
  for (let i = 0; i < count; i++) {
    if (p + 46 > dir.byteLength || dir.getUint32(p, true) !== 0x02014b50) throw bad();
    const method = dir.getUint16(p + 10, true), crc = dir.getUint32(p + 16, true), packed = dir.getUint32(p + 20, true);
    const n = dir.getUint16(p + 28, true), start = dir.getUint32(p + 42, true);
    const name = new TextDecoder().decode(new Uint8Array(dir.buffer, p + 46, n));
    p += 46 + n + dir.getUint16(p + 30, true) + dir.getUint16(p + 32, true);
    out.set(name, async () => {
      const head = new DataView(await blob.slice(start, start + 30).arrayBuffer());
      if (head.byteLength < 30 || head.getUint32(0, true) !== 0x04034b50) throw bad();
      const from = start + 30 + head.getUint16(26, true) + head.getUint16(28, true);
      let data = blob.slice(from, from + packed);
      if (method === 8) data = await new Response(data.stream().pipeThrough(new DecompressionStream("deflate-raw"))).blob();
      else if (method !== 0) throw bad();
      if ((await crcOf(data)) !== crc) throw bad();
      return data;
    });
  }
  return out;
}
