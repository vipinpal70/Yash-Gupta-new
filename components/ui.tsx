import Link from "next/link";

export function cn(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

type BtnProps = { href?: string; children: React.ReactNode; variant?: "primary" | "dark" | "outline" | "ghost"; size?: "md" | "lg"; className?: string; external?: boolean };
const variants = {
  primary: "btn-grad",
  dark: "btn-grad",
  outline: "btn-grad-outline text-ink",
  ghost: "text-ink hover:bg-soft",
};
const sizes = { md: "px-4 py-2.5 text-sm", lg: "px-6 py-3.5 text-base" };

export function ButtonLink({ href = "#", children, variant = "primary", size = "md", className, external }: BtnProps) {
  const cls = cn("inline-flex items-center justify-center gap-2 rounded-full font-semibold transition-colors", variants[variant], sizes[size], className);
  if (external)
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" className={cls}>
        {children}
      </a>
    );
  return (
    <Link href={href} className={cls}>
      {children}
    </Link>
  );
}

export const btnClass = (variant: keyof typeof variants = "primary", size: keyof typeof sizes = "md") =>
  cn("inline-flex items-center justify-center gap-2 rounded-full font-semibold transition-colors disabled:opacity-50", variants[variant], sizes[size]);

export function Card({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("rounded-3xl border border-line bg-white", className)}>{children}</div>;
}

export function Badge({ children, tone = "neutral", className }: { children: React.ReactNode; tone?: "neutral" | "accent" | "gain" | "loss" | "warn" | "dark" | "exness"; className?: string }) {
  const tones = {
    neutral: "bg-soft text-muted",
    accent: "bg-accent-soft text-accent-ink",
    gain: "bg-gain-soft text-gain",
    loss: "bg-loss-soft text-loss",
    warn: "bg-warn-soft text-warn",
    dark: "bg-ink text-white",
    exness: "bg-[#ffde02] text-[#141d22]",
  };
  return <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold", tones[tone], className)}>{children}</span>;
}

export function Eyebrow({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("font-mono text-xs font-medium uppercase tracking-[0.18em] text-accent-ink", className)}>{children}</div>;
}

export function Stat({ label, value, hint, tone }: { label: string; value: React.ReactNode; hint?: React.ReactNode; tone?: "gain" | "loss" | "accent" }) {
  return (
    <div className="min-w-0 rounded-2xl bg-soft px-5 py-4">
      <div className="text-xs font-medium text-muted">{label}</div>
      <div className={cn("mt-1 font-display text-3xl font-bold tabular-nums tracking-tight", tone === "gain" && "text-gain", tone === "loss" && "text-loss", tone === "accent" && "text-accent-ink")}>{value}</div>
      {hint && <div className="mt-0.5 text-xs text-muted">{hint}</div>}
    </div>
  );
}

export function PageHeader({ eyebrow, title, children }: { eyebrow?: string; title: React.ReactNode; children?: React.ReactNode }) {
  return (
    <header className="gutter mx-auto max-w-[90rem] pb-10 pt-32 sm:pt-40">
      {eyebrow && <Eyebrow>{eyebrow}</Eyebrow>}
      <h1 className="mt-4 max-w-[18ch] font-display text-5xl font-bold leading-[0.95] tracking-[-0.04em] sm:text-7xl">{title}</h1>
      {children && <div className="mt-6 max-w-[58ch] text-lg leading-relaxed text-body sm:text-xl">{children}</div>}
    </header>
  );
}

export function Notice({ tone = "warn", children }: { tone?: "warn" | "loss" | "gain" | "neutral"; children: React.ReactNode }) {
  const t = { warn: "bg-warn-soft text-warn", loss: "bg-loss-soft text-loss", gain: "bg-gain-soft text-gain", neutral: "bg-soft text-body" }[tone];
  return <div className={cn("rounded-2xl px-4 py-3 text-sm", t)}>{children}</div>;
}
