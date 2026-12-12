import { ArrowRight, ArrowUpRight, BadgePercent, CircleCheck, Clapperboard, FileBadge2, GraduationCap, LineChart, MessagesSquare, Wallet } from "lucide-react";
import Link from "next/link";
import Reveal, { GrowBars, RevealGroup, RevealItem } from "./Reveal";
import { ButtonLink } from "../ui";

/*
 * Homepage sections around the products: what Yash offers (cards, cashback highlighted), Elefin cashback, and the risk band.
 * Cards use the .mentor-card style (white at rest, navy wash + blue corner glow on hover).
 */

const loginTo = (signedIn: boolean, path: string) => (signedIn ? path : `/login?next=${encodeURIComponent(path)}`);

/* ---------------------------------------------------------------- what Yash offers */

type Offer = {
  href: string;
  icon: typeof GraduationCap;
  pill: string;
  title: string;
  body: string;
  points: string[];
};

function OfferCard({ o }: { o: Offer }) {
  return (
    <Link href={o.href} className="mentor-card group flex h-full flex-col rounded-[22px] p-6 sm:p-7">
      <div className="flex items-start justify-between gap-3">
        <span className="m-icon grid size-11 shrink-0 place-items-center rounded-xl">
          <o.icon className="size-5" strokeWidth={1.7} aria-hidden />
        </span>
        <span className="m-pill rounded-full px-2.5 py-1 text-[11px] font-semibold">{o.pill}</span>
      </div>
      <h3 className="m-title mt-6 text-[1.35rem] font-semibold leading-tight tracking-[-0.03em]">{o.title}</h3>
      <p className="m-body mt-2 max-w-[46ch] text-[0.95rem] leading-relaxed">{o.body}</p>
      <ul className="m-rule mt-5 pt-1">
        {o.points.map((pt) => (
          <li key={pt} className="m-check flex items-start gap-2.5 py-2 text-[0.9rem] leading-snug">
            <CircleCheck className="mt-0.5 size-[1.05rem] shrink-0" strokeWidth={1.8} aria-hidden />
            <span className="m-point">{pt}</span>
          </li>
        ))}
      </ul>
      <span className="m-body mt-auto inline-flex items-center gap-1.5 pt-5 text-sm font-semibold">
        Explore <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden />
      </span>
    </Link>
  );
}

type Highlight = {
  href: string;
  icon: typeof GraduationCap;
  chip: string;
  title: React.ReactNode;
  body: string;
  stats: { k: string; v: string }[];
  cta: string;
  ctaIcon: typeof GraduationCap;
  /** glow colours: [this half's corner glow, unused spare] */
  glow: [string, string];
};

/** One half of the highlighted pair: icon, live chip, title, text, three facts and a button. The whole half is the link. */
function HighlightPanel({ h, side }: { h: Highlight; side: "left" | "right" }) {
  return (
    <Link href={h.href} className="group relative flex h-full flex-col p-6 transition-colors duration-300 hover:bg-white/[0.025] sm:p-7">
      <span
        aria-hidden
        className={`pointer-events-none absolute -top-32 size-[26rem] rounded-full transition-transform duration-700 group-hover:scale-110 ${side === "left" ? "-left-32" : "-right-32"}`}
        style={{ background: `radial-gradient(closest-side, ${h.glow[0]}, transparent 72%)` }}
      />

      <div className="relative flex items-start justify-between gap-3">
        <span className="btn-grad grid size-11 shrink-0 place-items-center rounded-xl">
          <h.icon className="size-5" strokeWidth={1.8} aria-hidden />
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white ring-1 ring-white/15">
          <span className="relative flex size-1.5">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-[#4ade80] opacity-70" />
            <span className="relative inline-flex size-1.5 rounded-full bg-[#4ade80]" />
          </span>
          {h.chip}
        </span>
      </div>

      <h3 className="relative mt-6 text-[1.35rem] font-semibold leading-tight tracking-[-0.03em]">{h.title}</h3>
      <p className="relative mt-2 max-w-[46ch] text-[0.95rem] leading-relaxed text-white/65">{h.body}</p>

      <div className="relative mt-5 grid grid-cols-3 gap-px overflow-hidden rounded-2xl bg-white/10 ring-1 ring-white/10">
        {h.stats.map((s) => (
          <div key={s.k} className="min-w-0 bg-[#0f1a30] px-3 py-3 sm:px-4">
            <div className="truncate text-[11px] text-white/45">{s.k}</div>
            <div className="mt-0.5 truncate text-[15px] font-semibold">{s.v}</div>
          </div>
        ))}
      </div>

      <span className="relative mt-auto pt-6">
        <span className="btn-grad inline-flex h-11 items-center gap-2 rounded-full px-5 text-sm font-semibold">
          <h.ctaIcon className="size-4" aria-hidden /> {h.cta} <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden />
        </span>
      </span>
    </Link>
  );
}

/** Two highlighted products in ONE navy card, split by a hairline (side by side from sm, stacked on phones). */
function HighlightPair({ items }: { items: [Highlight, Highlight] }) {
  return (
    // 1px gradient frame: the outer box paints the gradient, the inner card sits 1px inside it.
    <div className="rounded-[22px] bg-[linear-gradient(115deg,rgba(165,180,252,0.75),rgba(148,163,184,0.18)_30%,rgba(148,163,184,0.18)_70%,rgba(125,211,252,0.75))] p-px shadow-[0_40px_90px_-45px_rgba(37,99,235,0.85)]">
      <div className="relative overflow-hidden rounded-[21px] bg-[linear-gradient(180deg,#0c1426_0%,#0a1120_100%)] text-white">
        {/* texture: dots fading out from the top, and film grain over everything */}
        <span aria-hidden className="dot-texture-light pointer-events-none absolute inset-0 [mask-image:linear-gradient(to_bottom,black,transparent_75%)]" />
        <span aria-hidden className="grain pointer-events-none absolute inset-0 opacity-[0.14] mix-blend-overlay" />
        <span aria-hidden className="pointer-events-none absolute -bottom-48 left-1/2 size-[32rem] -translate-x-1/2 rounded-full bg-[radial-gradient(closest-side,rgba(56,189,248,0.12),transparent)]" />
        {/* the dividing line between the halves: horizontal on phones, vertical side by side */}
        <div className="relative grid grid-cols-1 divide-y divide-white/[0.12] sm:grid-cols-2 sm:divide-x sm:divide-y-0">
          <HighlightPanel h={items[0]} side="left" />
          <HighlightPanel h={items[1]} side="right" />
        </div>
      </div>
    </div>
  );
}

const gradText = (from: string, to: string, text: string) => (
  <span className="bg-clip-text text-transparent" style={{ backgroundImage: `linear-gradient(90deg, ${from}, ${to})` }}>
    {text}
  </span>
);

export function OfferingsSection({ signedIn }: { signedIn: boolean }) {
  const community: Highlight = {
    href: loginTo(signedIn, "/community"),
    icon: MessagesSquare,
    chip: "Members only",
    title: <>5X Traders {gradText("#a5b4fc", "#7dd3fc", "community")}</>,
    body: "A private Discord server and Telegram group with the daily outlook on Bitcoin and Gold and setups as they form.",
    stats: [
      { k: "Discord", v: "Server" },
      { k: "Telegram", v: "Group" },
      { k: "Outlook", v: "Daily" },
    ],
    cta: "Join the community",
    ctaIcon: MessagesSquare,
    glow: ["rgba(99,102,241,0.42)", "rgba(34,158,217,0.22)"],
  };
  const cashback: Highlight = {
    href: loginTo(signedIn, "/cashback"),
    icon: BadgePercent,
    chip: "Credited daily",
    title: <>Cashback on {gradText("#93c5fd", "#38bdf8", "every lot")}</>,
    body: "Trade on Elefin under the partner link and part of your commission comes back to you, credited to your balance every day.",
    stats: [
      { k: "Credited", v: "Daily" },
      { k: "Paid out in", v: "USDT" },
      { k: "Certificate", v: "Anytime" },
    ],
    cta: "Start earning cashback",
    ctaIcon: Wallet,
    glow: ["rgba(37,99,235,0.48)", "rgba(56,189,248,0.18)"],
  };
  const rest: Offer[] = [
    {
      href: "/exclusive",
      icon: Clapperboard,
      pill: "Partner clients",
      title: "Exclusive video series",
      body: "The full video series, delivered privately to your Telegram.",
      points: ["One lesson or the whole series", "Protected delivery"],
    },
    {
      href: "/#indicators",
      icon: LineChart,
      pill: "BTC & Gold",
      title: "MTF indicators",
      body: "The multi-timeframe tools on Yash’s own charts, for TradingView.",
      points: ["Structure across timeframes", "Bitcoin 15m and Gold 1m"],
    },
  ];

  return (
    <section id="offer" className="gutter mx-auto max-w-[90rem] scroll-mt-24 py-24 lg:py-28">
      <Reveal className="mx-auto flex max-w-4xl flex-col items-center text-center">
        <h2 className="font-display text-[clamp(2.1rem,4.4vw,3.4rem)] font-bold leading-[1.06] tracking-[-0.04em]">
          Learn process.
          <br />
          Become a part of <span className="text-gradient-blue">my trading community.</span>
        </h2>
        <ButtonLink href={signedIn ? "/account" : "/login"} variant="outline" className="mt-7">
          {signedIn ? "My account" : "Log in"} <ArrowRight className="size-4" aria-hidden />
        </ButtonLink>
      </Reveal>

      <div className="mt-12 grid gap-4 sm:grid-cols-2">
        <Reveal className="sm:col-span-2">
          <HighlightPair items={[community, cashback]} />
        </Reveal>
        {rest.map((o, i) => (
          <Reveal key={o.title} delay={0.05 + i * 0.1} className="h-full">
            <OfferCard o={o} />
          </Reveal>
        ))}
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- Elefin cashback */

const WEEKS = [38, 52, 44, 61, 57, 72, 66, 84];

export function CashbackSection({ signedIn, signupUrl }: { signedIn: boolean; signupUrl?: string | null }) {
  const ledger = [
    { w: "This week", lots: "12.4 lots", amt: "+ $86.20" },
    { w: "Last week", lots: "9.8 lots", amt: "+ $68.10" },
    { w: "2 weeks ago", lots: "11.1 lots", amt: "+ $77.35" },
  ];
  return (
    <section id="cashback" className="scroll-mt-24">
      <div className="gutter mx-auto grid max-w-[90rem] items-center gap-14 py-24 lg:grid-cols-[1fr_1.05fr] lg:gap-20 lg:py-28">
        <RevealGroup>
          <RevealItem>
          <h2 className="font-display text-[clamp(2.1rem,4.4vw,3.4rem)] font-bold leading-[1.03] tracking-[-0.04em]">
            Trade on Elefin. <span className="text-gradient-blue">Get part of it back.</span>
          </h2>
          </RevealItem>
          <RevealItem>
          <p className="mt-5 max-w-[50ch] text-lg leading-relaxed text-body">
            As a partner client, a share of the commission your Elefin trading generates is credited back to you as cashback. It’s calculated from your account automatically, paid out in USDT, and you can download a certificate of your earnings anytime.
          </p>
          </RevealItem>

          <RevealItem>
          <dl className="mt-9 grid gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-3">
            {[
              { k: "Calculated", v: "From your own lots" },
              { k: "Credited", v: "To your cashback wallet" },
              { k: "Paid out", v: "In USDT, with a certificate" },
            ].map((d) => (
              <div key={d.k} className="bg-white px-5 py-4">
                <dt className="text-[13px] text-muted">{d.k}</dt>
                <dd className="mt-0.5 font-semibold text-ink">{d.v}</dd>
              </div>
            ))}
          </dl>
          </RevealItem>

          <RevealItem className="mt-9 flex flex-wrap items-center gap-3">
            <ButtonLink href={loginTo(signedIn, "/cashback")} size="lg">
              <Wallet className="size-4" aria-hidden /> {signedIn ? "Open my cashback" : "Start earning cashback"}
            </ButtonLink>
            {signupUrl && (
              <ButtonLink href={signupUrl} external variant="outline" size="lg">
                Open an Elefin account <ArrowUpRight className="size-4" aria-hidden />
              </ButtonLink>
            )}
          </RevealItem>
        </RevealGroup>

        <Reveal from="right" delay={0.15}>
          <div className="relative mx-auto w-full max-w-[32rem]">
            <div aria-hidden className="absolute -inset-8 rounded-[3rem] bg-[radial-gradient(closest-side,rgba(37,99,235,0.12),transparent)]" />
            <div className="relative overflow-hidden rounded-[1.75rem] border border-line bg-white shadow-[0_40px_90px_-50px_rgba(15,23,42,0.45)]">
              <div className="flex items-center justify-between border-b border-line px-6 py-4">
                <div className="flex items-center gap-3">
                  <span className="btn-grad grid size-9 place-items-center rounded-xl">
                    <Wallet className="size-4" aria-hidden />
                  </span>
                  <div className="leading-tight">
                    <div className="font-semibold text-ink">Cashback wallet</div>
                    <div className="text-xs text-muted">Elefin · partner account</div>
                  </div>
                </div>
                <span className="rounded-full bg-gain-soft px-2.5 py-1 text-xs font-semibold text-gain">Active</span>
              </div>

              <div className="px-6 pt-6">
                <div className="text-sm text-muted">Available balance</div>
                <div className="mt-1 flex items-end justify-between gap-4">
                  <div className="font-display text-[2.6rem] font-bold leading-none tracking-[-0.04em] tabular-nums">$1,284.50</div>
                  <span className="mb-1 inline-flex items-center gap-1 rounded-full bg-gain-soft px-2.5 py-1 text-xs font-semibold text-gain">+ $86.20 this week</span>
                </div>
                <GrowBars
                  values={WEEKS}
                  className="mt-6 flex h-20 items-end gap-2"
                  barClass="flex-1 rounded-t-md bg-accent-soft"
                  lastClass="flex-1 rounded-t-md bg-gradient-to-t from-[#2563eb] to-[#38bdf8]"
                />
                <div className="mt-1.5 flex justify-between text-[11px] text-muted">
                  <span>8 weeks ago</span>
                  <span>This week</span>
                </div>
              </div>

              <RevealGroup as="ul" delay={0.5} className="mt-5 divide-y divide-line border-t border-line">
                {ledger.map((l) => (
                  <RevealItem as="li" from="right" key={l.w} className="flex items-center justify-between px-6 py-3 text-sm">
                    <span className="text-ink">{l.w}</span>
                    <span className="text-muted">{l.lots}</span>
                    <span className="font-semibold tabular-nums text-gain">{l.amt}</span>
                  </RevealItem>
                ))}
              </RevealGroup>

              <div className="flex items-center justify-between gap-3 border-t border-line bg-soft px-6 py-3.5 text-sm">
                <span className="inline-flex items-center gap-2 text-body">
                  <FileBadge2 className="size-4 text-accent" aria-hidden /> Cashback certificate
                </span>
                <span className="font-semibold text-accent-ink">Download</span>
              </div>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- trade responsibly */

export function RiskSection() {
  const items = [
    { t: "Leverage cuts both ways", d: "Margin trading magnifies losses as much as gains. Size every position for the loss you can accept." },
    { t: "Markets are volatile", d: "Bitcoin and Gold can move sharply on news and liquidity. Past results don’t predict future ones." },
    { t: "No guaranteed returns", d: "Nothing here is a promise of profit. The community, the videos and the tools teach a process, not an outcome." },
    { t: "Education, not advice", d: "Content is for learning. Decisions on your account are yours to make." },
  ];
  return (
    <section className="border-t border-line">
      <div className="gutter mx-auto max-w-[90rem] py-20">
        <div className="grid gap-10 lg:grid-cols-[0.8fr_2fr] lg:gap-16">
          <Reveal>
            <h2 className="font-display text-3xl font-bold tracking-[-0.03em] sm:text-4xl">Trade responsibly.</h2>
            <p className="mt-3 max-w-[34ch] text-body">Trading carries a real risk of loss. Read the full risk disclaimer before you start.</p>
            <Link href="/risk-disclaimer" className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-ink underline decoration-accent decoration-2 underline-offset-4 hover:text-accent-ink">
              Risk disclaimer <ArrowRight className="size-4" aria-hidden />
            </Link>
          </Reveal>
          <Reveal delay={0.12} className="grid gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-2">
            {items.map((it) => (
              <div key={it.t} className="bg-white p-6">
                <h3 className="font-semibold text-ink">{it.t}</h3>
                <p className="mt-1.5 text-[0.95rem] leading-relaxed text-body">{it.d}</p>
              </div>
            ))}
          </Reveal>
        </div>
      </div>
    </section>
  );
}
