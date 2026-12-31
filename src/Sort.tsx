import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ArrowDown, ArrowUp, GripVertical } from "lucide-react";

export interface SortItem { id: number; name: string; lead?: ReactNode; note?: string; style?: CSSProperties }

/** Lista que se ordena arrastrando el asa o con las flechas. */
export function SortList({ items, what, onChange }: { items: SortItem[]; what: string; onChange: (ids: number[]) => void }) {
  const [order, setOrder] = useState<number[] | null>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const live = useRef<number[]>([]);
  const key = items.map((i) => i.id).join();
  useEffect(() => setOrder(null), [key]);
  const ids = order ?? items.map((i) => i.id);
  live.current = ids;
  const shown = ids.map((id) => items.find((i) => i.id === id)).filter((i) => i != null);

  const step = (i: number, dir: -1 | 1) => {
    const next = [...ids];
    [next[i], next[i + dir]] = [next[i + dir]!, next[i]!];
    setOrder(next);
    onChange(next);
  };
  const over = (y: number, id: number) => {
    const rows = [...(box.current?.children ?? [])] as HTMLElement[];
    const from = live.current.indexOf(id);
    let to = from;
    rows.forEach((r, i) => {
      const b = r.getBoundingClientRect();
      const mid = b.top + b.height / 2;
      if (i < from && y < mid) to = Math.min(to, i);
      if (i > from && y > mid) to = Math.max(to, i);
    });
    if (to === from) return;
    const next = [...live.current];
    next.splice(to, 0, ...next.splice(from, 1));
    setOrder(next);
  };

  return (
    <div ref={box} className="card list">
      {shown.map((it, i) => (
        <div key={it.id} className="flex items-center gap-2 pr-1" style={{ ...it.style, background: drag === it.id ? "var(--accent-soft)" : undefined }}>
          <span
            role="img"
            aria-label={`Arrastrar ${it.name}`}
            className="icon-btn cursor-grab"
            style={{ touchAction: "none" }}
            onPointerDown={(e) => {
              e.preventDefault();
              e.currentTarget.setPointerCapture(e.pointerId);
              setDrag(it.id);
            }}
            onPointerMove={(e) => {
              if (drag !== it.id) return;
              over(e.clientY, it.id);
              const pane = e.currentTarget.closest(".sheet-body") ?? document.scrollingElement;
              if (e.clientY < 90) pane?.scrollBy(0, -10);
              else if (e.clientY > window.innerHeight - 110) pane?.scrollBy(0, 10);
            }}
            onPointerUp={() => {
              setDrag(null);
              if (order) onChange(live.current);
            }}
            onPointerCancel={() => { setDrag(null); setOrder(null); }}
          >
            <GripVertical size={19} aria-hidden />
          </span>
          {it.lead}
          <span className="min-w-0 flex-1 py-2">
            <span className="block font-bold leading-snug" style={{ overflowWrap: "anywhere" }}>{it.name}</span>
            {it.note ? <span className="tiny dim block">{it.note}</span> : null}
          </span>
          <button type="button" aria-label={`Subir ${what} ${it.name}`} disabled={i === 0} onClick={() => step(i, -1)} className="icon-btn"><ArrowUp size={18} aria-hidden /></button>
          <button type="button" aria-label={`Bajar ${what} ${it.name}`} disabled={i === shown.length - 1} onClick={() => step(i, 1)} className="icon-btn"><ArrowDown size={18} aria-hidden /></button>
        </div>
      ))}
    </div>
  );
}
