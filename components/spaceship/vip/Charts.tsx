/*
 * Small dependency-free charts for the 5X Traders community overview (server-rendered SVG / HTML).
 * Two fixed categorical slots (blue, orange) with a legend; text stays in ink tokens;
 * every bar has a hover tooltip (<title>) and a hit area taller than the mark.
 */

export const SERIES = ["#2a78d6", "#eb6834"] as const;

const fmtDay = (key: string) => new Date(`${key}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const niceMax = (max: number) => {
  if (max <= 4) return 4;
  const step = 10 ** Math.floor(Math.log10(max));
  return Math.ceil(max / step) * step;
};
const sum = (a: number[]) => a.reduce((t, v) => t + v, 0);

export function Legend({ items }: { items: { label: string; color: string; total?: number }[] }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-body">
      {items.map((it) => (
        <span key={it.label} className="inline-flex items-center gap-1.5">
          <span className="inline-block size-2.5 rounded-sm" style={{ background: it.color }} aria-hidden />
          {it.label}
          {it.total !== undefined && <span className="font-semibold tabular-nums text-ink">{it.total.toLocaleString("en-US")}</span>}
        </span>
      ))}
    </div>
  );
}

/** Grouped daily bars for one or two series. */
export function DailyBars({ labels, series, ariaLabel }: { labels: string[]; series: { label: string; values: number[]; color: string }[]; ariaLabel: string }) {
  const W = 640;
  const H = 200;
  const pad = { top: 10, right: 8, bottom: 24, left: 30 };
  const innerW = W - pad.left - pad.right;
  const innerH = H - pad.top - pad.bottom;
  const max = niceMax(Math.max(0, ...series.flatMap((s) => s.values)));
  const y = (v: number) => pad.top + innerH - (v / max) * innerH;
  const slot = innerW / Math.max(1, labels.length);
  const gap = 2;
  const barW = Math.max(2, Math.min(18, (slot * 0.72 - gap * (series.length - 1)) / series.length));
  const every = Math.max(1, Math.ceil(labels.length / 7));
  const ticks = [0, max / 2, max];

  return (
    <div className="grid gap-3">
      <Legend items={series.map((s) => ({ label: s.label, color: s.color, total: sum(s.values) }))} />
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={ariaLabel} className="h-auto w-full">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.left} x2={W - pad.right} y1={y(t)} y2={y(t)} stroke="var(--color-line)" strokeWidth="1" />
            <text x={pad.left - 6} y={y(t)} textAnchor="end" dominantBaseline="middle" fontSize="11" fill="var(--color-muted)">
              {Number.isInteger(t) ? t : t.toFixed(1)}
            </text>
          </g>
        ))}
        {labels.map((d, i) => {
          const x0 = pad.left + i * slot + (slot - (barW * series.length + gap * (series.length - 1))) / 2;
          const tip = `${fmtDay(d)}: ${series.map((s) => `${s.label} ${s.values[i]}`).join(", ")}`;
          return (
            <g key={d}>
              <title>{tip}</title>
              <rect x={pad.left + i * slot} y={pad.top} width={slot} height={innerH} fill="transparent" className="hover:fill-[var(--color-soft)]" />
              {series.map((s, j) => {
                const v = s.values[i] ?? 0;
                const h = Math.max(0, pad.top + innerH - y(v));
                const x = x0 + j * (barW + gap);
                const r = Math.min(4, barW / 2, h);
                return v > 0 ? (
                  <path
                    key={s.label}
                    d={`M${x},${pad.top + innerH} V${pad.top + innerH - h + r} Q${x},${pad.top + innerH - h} ${x + r},${pad.top + innerH - h} H${x + barW - r} Q${x + barW},${pad.top + innerH - h} ${x + barW},${pad.top + innerH - h + r} V${pad.top + innerH} Z`}
                    fill={s.color}
                  />
                ) : null;
              })}
              {i % every === 0 && (
                <text x={pad.left + i * slot + slot / 2} y={H - 6} textAnchor="middle" fontSize="11" fill="var(--color-muted)">
                  {fmtDay(d)}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/** Horizontal bars (funnel, results). With `share`, each bar also shows its % of the first value. */
export function HBars({ items, color = SERIES[0], share }: { items: { label: string; value: number }[]; color?: string; share?: boolean }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  const base = items[0]?.value || 0;
  return (
    <ul className="grid gap-3">
      {items.map((it) => (
        <li key={it.label} title={`${it.label}: ${it.value.toLocaleString("en-US")}`}>
          <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
            <span className="text-body">{it.label}</span>
            <span className="font-semibold tabular-nums">
              {it.value.toLocaleString("en-US")}
              {share && base > 0 && <span className="ml-1.5 text-xs font-normal text-muted">{Math.round((it.value / base) * 100)}%</span>}
            </span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-soft">
            <div className="h-full rounded-full" style={{ width: `${(it.value / max) * 100}%`, background: color }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
