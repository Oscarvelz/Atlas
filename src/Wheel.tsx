import { useState } from "react";
import { X } from "lucide-react";
import { WHEEL_OPTIONS, downloadAs, type Convertible } from "./convert";
import { Over } from "./Over";
import { useDialog, useSay } from "./ui";

function polar(r: number, deg: number) {
  const rad = ((deg - 90) * Math.PI) / 180;
  return { x: 170 + r * Math.cos(rad), y: 170 + r * Math.sin(rad) };
}
function wedge(r1: number, r0: number, a0: number, a1: number) {
  const g = 0.9, h = (0.9 * r1) / r0;
  const p = [polar(r1, a0 + g), polar(r1, a1 - g), polar(r0, a1 - h), polar(r0, a0 + h)];
  return `M${p[0]!.x} ${p[0]!.y}A${r1} ${r1} 0 0 1 ${p[1]!.x} ${p[1]!.y}L${p[2]!.x} ${p[2]!.y}A${r0} ${r0} 0 0 0 ${p[3]!.x} ${p[3]!.y}Z`;
}

/** La rueda de formatos: señalar enseña qué es cada uno; tocar lo descarga. */
export function Wheel({ title, source, onClose }: { title: string; source: () => Convertible | Promise<Convertible>; onClose: () => void }) {
  const { ref, onKeyDown } = useDialog(onClose);
  const say = useSay();
  const [at, setAt] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const step = 360 / WHEEL_OPTIONS.length;
  const current = WHEEL_OPTIONS.find((o) => o.key === at);

  const run = async (key: string) => {
    if (busy) return;
    setBusy(true);
    setAt(key);
    try {
      const name = await downloadAs(await source(), key);
      say(`Listo: ${name}`);
      onClose();
    } catch {
      say("No se pudo convertir a ese formato.");
      setBusy(false);
    }
  };

  return (
    <Over><div className="veil" style={{ alignItems: "center", padding: "1rem" }} role="dialog" aria-modal="true" aria-label={`Rueda de formatos para ${title}`} onClick={onClose}>
      <div ref={ref} tabIndex={-1} onKeyDown={onKeyDown} className="sheet items-center p-4 pt-2" style={{ maxWidth: "24rem", borderRadius: 24 }} onClick={(e) => e.stopPropagation()}>
        <div className="flex w-full items-center gap-2">
          <div className="min-w-0 flex-1">
            <p className="tiny dim">Convertir y descargar</p>
            <h2 className="section leading-tight" style={{ overflowWrap: "anywhere" }}>{title}</h2>
          </div>
          <button type="button" aria-label="Cerrar la rueda" onClick={onClose} className="icon-btn -mr-1.5 self-start"><X size={20} aria-hidden /></button>
        </div>
        <svg viewBox="0 0 340 340" className="wheel-in mt-2 h-auto w-full max-w-80 select-none" role="menu" aria-label="Formatos" aria-busy={busy}>
          {WHEEL_OPTIONS.map((o, i) => {
            const mid = (i + 0.5) * step;
            const c = polar(127, mid);
            const on = at === o.key;
            return (
              <g
                key={o.key}
                role="menuitem"
                tabIndex={0}
                aria-label={`${o.label}: ${o.hint}`}
                className="cursor-pointer outline-none"
                onClick={() => void run(o.key)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    void run(o.key);
                  }
                }}
                onPointerEnter={() => setAt(o.key)}
                onFocus={() => setAt(o.key)}
              >
                <path d={wedge(168, 86, i * step, (i + 1) * step)} style={{ fill: on ? "var(--accent)" : "var(--surface-alt)", transition: "fill 120ms" }} />
                <text x={c.x} y={c.y} textAnchor="middle" dominantBaseline="central" fontSize="17" fontWeight="800" style={{ fill: on ? "var(--on-accent)" : "var(--text)" }} className="pointer-events-none">
                  {o.label}
                </text>
              </g>
            );
          })}
          <foreignObject x="92" y="112" width="156" height="116" className="pointer-events-none">
            <div className="flex h-full flex-col items-center justify-center text-center" style={{ color: "var(--text)" }}>
              <span className="tiny font-bold leading-snug" aria-live="polite">{busy ? "Convirtiendo" : (current?.hint ?? "Toca un formato y se descarga")}</span>
            </div>
          </foreignObject>
        </svg>
      </div>
    </div></Over>
  );
}
