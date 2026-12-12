import { CheckCircle2, CircleX } from "lucide-react";
import { cn } from "../ui";
import PageBar from "./PageBar";
import HintTip from "./HintTip";

/*
 * Compact, dark building blocks for Spaceship pages, in the style of the DWP Spaceship:
 * 13px text, 32px controls, small radii, one-line headers. Colours come from the theme tokens,
 * which app/globals.css points at the dark palette inside the admin (html:has(.spaceship-theme)).
 */

/**
 * A page: a sticky one-line bar ("Section / Title" + actions) and the content below.
 * `sub` is kept as a hover hint on the title, never as a second line.
 */
export function AdminPage({ title, sub, children, actions }: { title: string; sub?: string; children: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <>
      <PageBar title={title} hint={sub} actions={actions} />
      <div className="grid gap-4 p-5 pb-12">{children}</div>
    </>
  );
}

export function Flash({ ok, err }: { ok?: string; err?: string }) {
  if (!ok && !err) return null;
  return (
    <div
      role="status"
      className={cn(
        "flex items-center gap-2 rounded-md border px-3 py-2 text-[13px] font-medium",
        ok ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300" : "border-red-500/30 bg-red-500/10 text-red-300",
      )}
    >
      {ok ? <CheckCircle2 className="size-4 shrink-0" aria-hidden /> : <CircleX className="size-4 shrink-0" aria-hidden />} {ok || err}
    </div>
  );
}

/** Bordered section. Title and `sub` share one header line (sub is muted, truncated). */
export function Panel({ title, sub, children, className, right }: { title?: React.ReactNode; sub?: string; children: React.ReactNode; className?: string; right?: React.ReactNode }) {
  return (
    <section className={cn("overflow-hidden rounded-lg border border-line bg-white", className)}>
      {(title || right) && (
        <header className="flex min-h-10 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-line px-3.5 py-1.5">
          <div className="flex min-w-0 items-baseline gap-2">
            {title && <h2 className="flex shrink-0 items-center gap-1.5 text-[13px] font-semibold text-ink">{title}</h2>}
            {sub && <span className="truncate text-[12px] text-muted" title={sub}>{sub}</span>}
          </div>
          {right && <div className="flex items-center gap-2">{right}</div>}
        </header>
      )}
      <div className="p-3.5">{children}</div>
    </section>
  );
}

/** Inline control (filter bars): same look, natural width. */
export const inlineCls =
  "h-8 rounded-md border border-line bg-[#0a0a0a] px-2.5 text-[13px] text-ink outline-none transition-colors placeholder:text-zinc-600 focus:border-accent disabled:opacity-60";

export const inputCls =
  "h-8 w-full rounded-md border border-line bg-[#0a0a0a] px-2.5 text-[13px] text-ink outline-none transition-colors placeholder:text-zinc-600 focus:border-accent disabled:opacity-60";

/** Help next to a field label: "Saved (••ab)…" shows as a short status, anything else as an ⓘ tooltip. */
function FieldHint({ hint }: { hint?: string }) {
  if (!hint) return null;
  const saved = hint.match(/^saved\s*\(([^)]+)\)/i);
  if (saved) return <span className="shrink-0 font-normal text-zinc-500">saved {saved[1]}</span>;
  if (/^not set/i.test(hint)) return <span className="shrink-0 font-normal text-zinc-500">not set</span>;
  return <HintTip text={hint} />;
}

export function Field({ label, hint, children, className, title }: { label: React.ReactNode; hint?: string; children: React.ReactNode; className?: string; title?: string }) {
  return (
    <label title={title} className={cn("grid content-start gap-1 text-[12px] font-medium text-muted [&>input]:w-full [&>select]:w-full [&>textarea]:w-full", className)}>
      <span className="flex min-w-0 items-center gap-1.5">
        <span className="min-w-0 flex-1 truncate">{label}</span>
        <FieldHint hint={hint} />
      </span>
      {children}
    </label>
  );
}

const BTN = "inline-flex h-8 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-3 text-[13px] font-medium transition-colors disabled:opacity-50";
export const btnCls = {
  primary: `${BTN} bg-[#f97316] text-white hover:bg-[#ea580c]`,
  outline: `${BTN} border border-line text-ink hover:border-zinc-600 hover:bg-white/5`,
  danger: `${BTN} border border-red-500/40 text-red-300 hover:bg-red-500/10`,
};

export function Submit({ children, variant = "dark" }: { children: React.ReactNode; variant?: "dark" | "primary" | "outline" | "danger" }) {
  const cls = variant === "outline" ? btnCls.outline : variant === "danger" ? btnCls.danger : btnCls.primary;
  return (
    <button type="submit" className={cls}>
      {children}
    </button>
  );
}

export function Table({ head, children, empty }: { head: string[]; children: React.ReactNode; empty?: string | false }) {
  return (
    <div className="-m-3.5 overflow-x-auto">
      <table className="w-full min-w-[40rem] text-left text-[13px]">
        <thead>
          <tr className="border-b border-line text-[11px] uppercase tracking-wide text-muted">
            {head.map((h, i) => (
              <th key={i} className="whitespace-nowrap px-3 py-2 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line text-ink [&_td]:px-3 [&_td]:py-2 [&_td]:align-top">{children}</tbody>
      </table>
      {empty && <p className="px-3 py-8 text-center text-[13px] text-muted">{empty}</p>}
    </div>
  );
}

export type Search = Promise<{ ok?: string; err?: string; q?: string }>;

/* Menu item style for RowMenu children (kept here so server pages can use it). */
export const menuItemCls = "flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[13px] text-ink transition-colors hover:bg-white/5";

/** Compact list: one row per item, hairline separators. */
export function List({ head, children, empty, cols }: { head: string[]; children: React.ReactNode; empty?: string | false; cols: string }) {
  return (
    <div className="overflow-x-auto">
      <div className="min-w-[40rem]">
        <div className="grid items-center gap-3 border-b border-line px-3 py-2 text-[11px] font-medium uppercase tracking-wide text-muted" style={{ gridTemplateColumns: cols }}>
          {head.map((h, i) => (
            <span key={i}>{h}</span>
          ))}
        </div>
        <div className="divide-y divide-line">{children}</div>
        {empty && <p className="px-3 py-8 text-center text-[13px] text-muted">{empty}</p>}
      </div>
    </div>
  );
}

export function Row({ cols, children }: { cols: string; children: React.ReactNode }) {
  return (
    <div className="grid items-center gap-3 px-3 py-2 text-[13px] transition-colors hover:bg-white/[0.03]" style={{ gridTemplateColumns: cols }}>
      {children}
    </div>
  );
}

/** Prev / Next links that keep the current query string. */
export function Pager({ page, pages, base, query }: { page: number; pages: number; base: string; query: Record<string, string | undefined> }) {
  if (pages <= 1) return null;
  const href = (p: number) => {
    const q = new URLSearchParams(Object.entries({ ...query, page: String(p) }).filter(([, v]) => v != null && v !== "") as [string, string][]);
    return `${base}?${q}`;
  };
  const btn = "h-7 rounded-md border border-line px-2.5 text-[12px] leading-[26px] text-ink hover:border-accent";
  return (
    <div className="flex items-center justify-between gap-2 border-t border-line px-3 py-2 text-[12px] text-muted">
      <span>
        Page {page} of {pages}
      </span>
      <div className="flex gap-1.5">
        {page > 1 ? <a className={btn} href={href(page - 1)}>Prev</a> : <span className={`${btn} opacity-40`}>Prev</span>}
        {page < pages ? <a className={btn} href={href(page + 1)}>Next</a> : <span className={`${btn} opacity-40`}>Next</span>}
      </div>
    </div>
  );
}

const PILL = {
  good: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
  warn: "border-amber-500/30 bg-amber-500/10 text-amber-300",
  bad: "border-red-500/30 bg-red-500/10 text-red-300",
  info: "border-sky-500/30 bg-sky-500/10 text-sky-300",
  accent: "border-orange-500/30 bg-orange-500/10 text-orange-300",
  muted: "border-line text-muted",
};
const PILL_TONE: Record<string, keyof typeof PILL> = {
  active: "good", member: "good", passed: "good", sent: "good", ok: "good", resolved: "good", converted: "good", ongoing: "good", verified: "good", eligible: "good",
  open: "warn", new: "accent", coming_soon: "warn", warning: "warn", ineligible: "warn", not_found: "warn", taken: "warn", kicked: "warn", pending: "warn",
  failed: "bad", error: "bad", banned: "bad", blocked: "bad", spam: "bad",
  contacted: "info", info: "info", running: "info",
  left: "muted", ignored: "muted", closed: "muted", revoked: "muted", unverified: "muted", hidden: "muted",
};

export type PillTone = keyof typeof PILL;

/** Pill with free text and an explicit tone (e.g. an incident type coloured by severity). */
export function Pill({ text, tone = "muted" }: { text: string; tone?: PillTone }) {
  return <span className={cn("inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded border px-1.5 text-[11px] font-medium", PILL[tone])}>{text}</span>;
}

/** Small status pill (DWP style). */
export function StatusPill({ status }: { status: string | null | undefined }) {
  if (!status) return <span className="text-muted">—</span>;
  return (
    <span className={cn("inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded border px-1.5 text-[11px] font-medium capitalize", PILL[PILL_TONE[status] ?? "muted"])}>
      {status.replace(/_/g, " ")}
    </span>
  );
}

/** Stat tile: uppercase label, coloured value, optional hint. */
export function Tile({ label, value, hint, href, tone = "default" }: { label: string; value: React.ReactNode; hint?: React.ReactNode; href?: string; tone?: "default" | "good" | "warn" | "bad" | "accent" }) {
  const color = { default: "#38bdf8", good: "#22c55e", warn: "#f59e0b", bad: "#ef4444", accent: "#f97316" }[tone];
  const inner = (
    <>
      <div className="truncate text-[11px] font-semibold uppercase tracking-wider text-muted">{label}</div>
      <div className="mt-1 text-xl font-extrabold tabular-nums tracking-tight" style={{ color }}>
        {value}
      </div>
      {hint && <div className="mt-0.5 truncate text-[11px] text-muted">{hint}</div>}
    </>
  );
  const cls = "block min-w-0 rounded-lg border border-line bg-white px-3.5 py-3";
  return href ? (
    <a href={href} className={cn(cls, "transition-colors hover:border-zinc-600")}>
      {inner}
    </a>
  ) : (
    <div className={cls}>{inner}</div>
  );
}

/** Small uppercase section heading with an optional link on the right (DWP dashboard). */
export function SectionTitle({ title, href, linkText = "View all" }: { title: string; href?: string; linkText?: string }) {
  return (
    <div className="mb-2.5 flex items-center justify-between">
      <h2 className="text-[11px] font-semibold uppercase tracking-wider text-muted">{title}</h2>
      {href && (
        <a href={href} className="text-[12px] font-medium text-[#f97316] hover:underline">
          {linkText} →
        </a>
      )}
    </div>
  );
}

export type StatTone = "default" | "good" | "warn" | "bad" | "info" | "accent" | "teal";

/** DWP stat card: tone-coloured value and icon, cut corners, a coloured glow on hover. */
export function StatTile({
  label,
  value,
  hint,
  icon: Icon,
  tone = "default",
  href,
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  icon?: React.ComponentType<{ className?: string; style?: React.CSSProperties }>;
  tone?: StatTone;
  href?: string;
}) {
  const color = { default: "#38bdf8", good: "#22c55e", warn: "#f59e0b", bad: "#ef4444", info: "#38bdf8", accent: "#a855f7", teal: "#10b981" }[tone];
  const body = (
    <div className="relative z-10">
      <div className="flex items-center justify-between gap-2">
        <span className="ss-stat-label truncate text-[11px] font-semibold uppercase tracking-wider text-ink">{label}</span>
        {Icon && (
          <span className="ss-stat-icon grid size-7 shrink-0 place-items-center rounded-lg">
            <Icon className="size-3.5" style={{ color }} />
          </span>
        )}
      </div>
      <div className="mt-1 text-xl font-extrabold tabular-nums tracking-tight" style={{ color }}>
        {value}
      </div>
      {hint && <div className="mt-0.5 truncate text-[11px] text-muted">{hint}</div>}
    </div>
  );
  const style = { "--card-color": color } as React.CSSProperties;
  return href ? (
    <a href={href} className="ss-stat block px-3.5 py-3" style={style}>
      {body}
    </a>
  ) : (
    <div className="ss-stat px-3.5 py-3" style={style}>
      {body}
    </div>
  );
}

/** Shown instead of an action when the admin lacks the permission. */
export function ViewOnly({ children = "View only" }: { children?: React.ReactNode }) {
  return <span className="inline-flex h-6 items-center rounded border border-line px-2 text-[11px] font-medium text-muted">{children}</span>;
}
