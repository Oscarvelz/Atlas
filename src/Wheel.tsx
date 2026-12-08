import { X } from "lucide-react";

export interface WheelOption {
  key: string;
  label: string;
}

function polar(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function wedgePath(cx: number, cy: number, rOuter: number, rInner: number, a0: number, a1: number) {
  const p0 = polar(cx, cy, rOuter, a0);
  const p1 = polar(cx, cy, rOuter, a1);
  const p2 = polar(cx, cy, rInner, a1);
  const p3 = polar(cx, cy, rInner, a0);
  const large = a1 - a0 > 180 ? 1 : 0;
  return `M ${p0.x} ${p0.y} A ${rOuter} ${rOuter} 0 ${large} 1 ${p1.x} ${p1.y} L ${p2.x} ${p2.y} A ${rInner} ${rInner} 0 ${large} 0 ${p3.x} ${p3.y} Z`;
}

export function Wheel({
  title,
  subtitle,
  options,
  onSelect,
  onClose,
}: {
  title: string;
  subtitle?: string;
  options: WheelOption[];
  onSelect: (key: string) => void;
  onClose: () => void;
}) {
  const size = 340;
  const cx = size / 2;
  const cy = size / 2;
  const rOuter = 168;
  const rInner = 92;
  const step = 360 / Math.max(options.length, 1);
  const gap = options.length > 1 ? 1.6 : 0;
  // El título del centro va completo: si es largo se parte en dos líneas
  // por una palabra y se achica la letra; nunca se corta con puntos.
  const titleWords = title.split(/\s+/).filter(Boolean);
  let titleLines = [title];
  if (title.length > 18 && titleWords.length > 1) {
    let best = 1;
    let bestDiff = Infinity;
    for (let i = 1; i < titleWords.length; i++) {
      const a = titleWords.slice(0, i).join(" ").length;
      const b = titleWords.slice(i).join(" ").length;
      if (Math.abs(a - b) < bestDiff) {
        bestDiff = Math.abs(a - b);
        best = i;
      }
    }
    titleLines = [titleWords.slice(0, best).join(" "), titleWords.slice(best).join(" ")];
  }
  const titleSize = titleLines.length > 1 ? 11.5 : title.length > 18 ? 10 : 12.5;

  return (
    <div
      className="fixed inset-0 z-40 flex flex-col items-center justify-center gap-4 bg-black/65 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Rueda de formatos para ${title}`}
      onClick={onClose}
    >
      <div className="wheel-in relative" onClick={(e) => e.stopPropagation()}>
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          className="max-w-[92vw]"
          role="menu"
          aria-label="Opciones de formato"
        >
          {options.map((opt, i) => {
            const a0 = i * step + gap;
            const a1 = (i + 1) * step - gap;
            const mid = (a0 + a1) / 2;
            const labelPos = polar(cx, cy, (rOuter + rInner) / 2, mid);
            return (
              <g key={opt.key}>
                <path
                  d={wedgePath(cx, cy, rOuter, rInner, a0, a1)}
                  fill={i % 2 === 0 ? "var(--surface)" : "var(--surface-alt)"}
                  stroke="var(--border)"
                  strokeWidth="1.5"
                  className="cursor-pointer"
                  onClick={() => onSelect(opt.key)}
                  role="menuitem"
                  aria-label={opt.label}
                >
                  <title>{opt.label}</title>
                </path>
                <text
                  x={labelPos.x}
                  y={labelPos.y}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fontSize="13"
                  fontWeight="800"
                  fill="var(--text)"
                  className="pointer-events-none select-none"
                  transform={`rotate(${mid} ${labelPos.x} ${labelPos.y})`}
                >
                  {opt.label}
                </text>
              </g>
            );
          })}
          <circle cx={cx} cy={cy} r={rInner - 4} fill="var(--surface)" stroke="var(--border)" strokeWidth="1.5" />
          <text x={cx} y={cy - (titleLines.length > 1 ? 24 : 14)} textAnchor="middle" fontSize="11" fontWeight="700" fill="var(--accent)">
            RUEDA
          </text>
          {titleLines.map((line, i) => (
            <text
              key={i}
              x={cx}
              y={cy + (titleLines.length > 1 ? -4 + i * 15 : 6)}
              textAnchor="middle"
              fontSize={titleSize}
              fontWeight="800"
              fill="var(--text)"
            >
              {line}
            </text>
          ))}
          {subtitle ? (
            <text x={cx} y={cy + (titleLines.length > 1 ? 30 : 24)} textAnchor="middle" fontSize="10.5" fill="var(--dim)">
              {subtitle}
            </text>
          ) : null}
        </svg>
        <button
          type="button"
          aria-label="Cerrar la rueda"
          onClick={onClose}
          className="absolute -top-2 -right-2 flex items-center justify-center rounded-full p-2 shadow"
          style={{ background: "var(--surface)", color: "var(--text)", border: "1px solid var(--border)" }}
        >
          <X size={20} aria-hidden />
        </button>
      </div>
      <p
        className="max-w-xs rounded-3xl px-4 py-2 text-center text-sm font-semibold shadow"
        style={{ background: "var(--surface)", color: "var(--text)", border: "1px solid var(--border)" }}
        onClick={(e) => e.stopPropagation()}
      >
        Toca un formato para convertir y descargar. Toca fuera para cerrar.
      </p>
    </div>
  );
}
