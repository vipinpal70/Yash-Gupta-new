import { ArrowRight, Bitcoin, Check, Coins, Hash, LineChart, Lock, LogIn, Play, Send, ShieldCheck } from "lucide-react";
import ChromePlay from "./ChromePlay";
import Reveal, { DrawSpark, RevealGroup, RevealItem } from "./Reveal";
import { btnClass, ButtonLink } from "../ui";
import { IndicatorAccessButton, IndicatorAccessHost } from "./IndicatorAccess";

/*
 * Homepage product sections. Every call to action is login-aware: signed-out visitors go to
 * /login?next=<product> (and come straight back after logging in); members go to the product itself.
 */

type Auth = { signedIn: boolean };
const loginTo = (signedIn: boolean, path: string) => (signedIn ? path : `/login?next=${encodeURIComponent(path)}`);

function Feature({ children }: { children: React.ReactNode }) {
  return (
    <RevealItem as="li" className="flex items-start gap-3 text-body">
      <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-accent-soft text-accent">
        <Check className="size-3" strokeWidth={3} aria-hidden />
      </span>
      <span>{children}</span>
    </RevealItem>
  );
}

/* ---------------------------------------------------------------- 5X Traders community */

export function CommunitySection({ signedIn, botUsername }: Auth & { botUsername?: string | null }) {
  const bot = botUsername?.replace(/^@/, "");
  const rows = [
    { icon: ShieldCheck, k: "Broker account", v: "Verified" },
    { icon: Hash, k: "Discord server", v: "Joined" },
    { icon: Send, k: "Telegram group", v: "Joined" },
  ];
  return (
    <section className="bg-soft">
      <div className="gutter mx-auto grid max-w-[90rem] items-center gap-14 py-24 lg:grid-cols-2 lg:py-32">
        <RevealGroup>
          <RevealItem>
          <h2 className="font-display text-4xl font-bold leading-[1.02] tracking-[-0.03em] sm:text-5xl">Trade alongside the community.</h2>
          </RevealItem>
          <RevealItem>
          <p className="mt-5 max-w-[48ch] text-lg leading-relaxed text-body">
            A private Discord server and Telegram group for partner clients: the daily outlook on Bitcoin and Gold, setups shared as they form, and traders who take the craft seriously.
          </p>
          </RevealItem>
          <RevealGroup as="ul" delay={0.25} className="mt-6 grid gap-3">
            <Feature>Daily market outlook, mapped across timeframes</Feature>
            <Feature>Setups with structure, entry zone and invalidation</Feature>
            <Feature>Join straight from your account, in one click</Feature>
          </RevealGroup>
          <RevealItem className="mt-8 flex flex-wrap items-center gap-3">
            <ButtonLink href={loginTo(signedIn, "/community")} size="lg">
              {signedIn ? "Join the community" : "Log in to join"} <ArrowRight className="size-4" aria-hidden />
            </ButtonLink>
            {bot && (
              <ButtonLink href={`https://t.me/${bot}`} external variant="outline" size="lg">
                <Send className="size-4" aria-hidden /> Use the community bot
              </ButtonLink>
            )}
          </RevealItem>
        </RevealGroup>
        <Reveal from="right" delay={0.15}>
          <div className="relative mx-auto w-full max-w-md">
            <div aria-hidden className="absolute -inset-6 rounded-[2.5rem] bg-[radial-gradient(closest-side,rgba(37,99,235,0.14),transparent)]" />
            <div className="relative rounded-3xl border border-line bg-white p-6 shadow-[0_30px_80px_-45px_rgba(15,23,42,0.35)]">
              <div className="flex items-center justify-between">
                <div>
                  <div className="font-display text-lg font-bold">Your access</div>
                  <div className="text-sm text-muted">5X Traders community</div>
                </div>
                <span className="rounded-full bg-gain-soft px-2.5 py-1 text-xs font-semibold text-gain">Eligible</span>
              </div>
              <RevealGroup delay={0.45} stagger={0.12} className="mt-5 grid gap-2.5">
                {rows.map((r) => (
                  <RevealItem from="right" key={r.k} className="flex items-center gap-3 rounded-2xl border border-line px-4 py-3">
                    <span className="grid size-9 place-items-center rounded-xl bg-accent-soft text-accent">
                      <r.icon className="size-4" aria-hidden />
                    </span>
                    <span className="flex-1 font-medium">{r.k}</span>
                    <span className="inline-flex items-center gap-1 text-sm font-semibold text-gain">
                      <Check className="size-4" aria-hidden /> {r.v}
                    </span>
                  </RevealItem>
                ))}
              </RevealGroup>
              <div className="mt-5 rounded-2xl bg-soft p-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-muted">
                  <span className="size-1.5 rounded-full bg-gain" /> Today’s outlook · BTC &amp; XAU
                </div>
                <p className="mt-1.5 text-sm text-body">Higher-timeframe structure intact. Waiting for a 15m reclaim before any entry.</p>
              </div>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- exclusive videos */

const VIDEOS_BG = "#0b1220";
// The 3D backdrop goes through ACES tone mapping (exposure 1.05) + sRGB: #1c2331 comes out as exactly #0b1220.
const VIDEOS_CANVAS_BG = "#1c2331";

export function VideosSection({ signedIn, titles, videoBot }: Auth & { titles: string[]; videoBot?: string | null }) {
  const list = titles.length ? titles : ["Market structure, the way Yash reads it", "Multi-timeframe confluence"];
  const bot = (videoBot || "").replace(/^@/, "");
  const steps = [
    { icon: LogIn, t: "Log in", d: "With the broker account you opened under Yash’s link." },
    { icon: Send, t: "Connect Telegram", d: "Tap Start in our bot and confirm. Takes seconds." },
    { icon: Play, t: "Watch", d: "Every lesson arrives privately in your chat." },
  ];
  const glass =
    "bg-[#101a2e]/70 ring-1 ring-white/[0.08] backdrop-blur-xl shadow-[0_30px_60px_-30px_rgba(0,0,0,0.85),inset_0_1px_0_rgba(255,255,255,0.07)]";
  return (
    <section className="bg-soft px-3 py-3 sm:px-5 sm:py-5">
      <div className="relative mx-auto max-w-[90rem] overflow-hidden rounded-[2rem] text-white lg:rounded-[2.5rem]" style={{ backgroundColor: VIDEOS_BG }}>
        {/* light only on the copy side: the 3D area keeps the exact slab colour so the canvas has no edge */}
        <div aria-hidden className="pointer-events-none absolute -right-48 -top-56 size-[46rem] rounded-full bg-[radial-gradient(closest-side,rgba(37,99,235,0.26),transparent)]" />
        <div aria-hidden className="pointer-events-none absolute -bottom-72 right-1/4 size-[36rem] rounded-full bg-[radial-gradient(closest-side,rgba(56,189,248,0.08),transparent)]" />
        <div aria-hidden className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-white/25 to-transparent" />

        <div className="relative grid items-center gap-12 px-6 py-20 sm:px-10 lg:grid-cols-[1.05fr_1fr] lg:gap-16 lg:px-14 lg:py-28 xl:px-20">
          {/* ---------- visual (under the text on phones) ---------- */}
          <Reveal from="scale" delay={0.1} className="order-2 lg:order-1">
            <div className="relative mx-auto aspect-[4/5] w-full max-w-[36rem] sm:aspect-[6/5]">
              <ChromePlay
                background={VIDEOS_CANVAS_BG}
                className="absolute inset-0 [mask-image:radial-gradient(closest-side,#000_62%,transparent)] [-webkit-mask-image:radial-gradient(closest-side,#000_62%,transparent)]"
              />

              {/* now playing */}
              <div className={`yg-float-slow pointer-events-none absolute left-0 top-[7%] hidden w-[15rem] rounded-2xl p-3.5 sm:block ${glass}`}>
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-white/50">
                  <span className="relative flex size-1.5">
                    <span className="absolute inline-flex size-full animate-ping rounded-full bg-[#38bdf8] opacity-60" />
                    <span className="relative inline-flex size-1.5 rounded-full bg-[#38bdf8]" />
                  </span>
                  Now playing
                </div>
                <div className="mt-1 truncate text-[15px] font-semibold tracking-tight">{list[0]}</div>
                <div className="mt-3 h-[3px] overflow-hidden rounded-full bg-white/10">
                  <div className="h-full w-[38%] rounded-full bg-gradient-to-r from-[#2563eb] to-[#38bdf8]" />
                </div>
                <div className="mt-1.5 flex justify-between text-[10.5px] tabular-nums text-white/40">
                  <span>4:51</span>
                  <span>12:40</span>
                </div>
              </div>

              {/* the lesson list */}
              <div className={`yg-float pointer-events-none absolute right-0 top-[4%] inline-flex items-center gap-2 rounded-full py-1.5 pl-1.5 pr-4 text-[13px] font-medium sm:top-[15%] ${glass}`}>
                <span className="btn-grad grid size-7 place-items-center rounded-full">
                  <Play className="size-3 translate-x-px" fill="currentColor" aria-hidden />
                </span>
                {list.length} lesson{list.length === 1 ? "" : "s"}
                <span className="text-white/30">·</span>
                <span className="text-white/70">Get all</span>
              </div>

              {/* the delivery, as it lands in Telegram */}
              <div className={`yg-float pointer-events-none absolute bottom-[3%] left-0 w-[15.5rem] rounded-2xl p-3.5 sm:left-[6%] sm:w-[17rem] ${glass}`}>
                <div className="flex items-center gap-2.5">
                  <span className="grid size-8 shrink-0 place-items-center rounded-full bg-[#229ED9] text-white shadow-[0_6px_16px_-6px_rgba(34,158,217,0.8)]">
                    <Send className="size-3.5 -translate-x-px translate-y-px" aria-hidden />
                  </span>
                  <div className="min-w-0 flex-1 leading-tight">
                    <div className="truncate text-[13px] font-semibold">{bot ? `@${bot}` : "Video bot"}</div>
                    <div className="text-[11px] text-white/45">now</div>
                  </div>
                </div>
                <div className="mt-2.5 rounded-xl rounded-tl-sm bg-white/[0.06] px-3 py-2 text-[13px] ring-1 ring-white/[0.06]">
                  <span className="font-semibold">{list[Math.min(1, list.length - 1)]}</span>
                  <div className="mt-1 flex items-center justify-between text-[10.5px]">
                    <span className="inline-flex items-center gap-1 text-white/45">
                      <Lock className="size-2.5" aria-hidden /> Protected
                    </span>
                    <span className="text-[#7dd3fc]">Delivered ✓✓</span>
                  </div>
                </div>
              </div>
            </div>
          </Reveal>

          {/* ---------- copy ---------- */}
          <RevealGroup className="order-1 lg:order-2">
            <RevealItem>
            <h2 className="font-display text-[2.5rem] font-bold leading-[1.02] tracking-[-0.035em] sm:text-[3.25rem]">
              The full video series,{" "}
              <span className="bg-gradient-to-r from-[#7cb2ff] via-[#60a5fa] to-[#38bdf8] bg-clip-text text-transparent">free for partner clients.</span>
            </h2>
            </RevealItem>
            <RevealItem>
            <p className="mt-6 max-w-[46ch] text-[1.0625rem] leading-relaxed text-white/65">
              Log in, connect the account you opened under Yash’s partner link, connect Telegram, and every lesson is sent to you privately. New lessons appear in your list as they’re added.
            </p>
            </RevealItem>

            <RevealGroup as="ul" delay={0.3} stagger={0.12} className="mt-10 grid border-y border-white/[0.08] sm:grid-cols-3">
              {steps.map((st, i) => (
                <RevealItem as="li" key={st.t} className={`flex gap-3.5 py-5 sm:block sm:py-6 ${i ? "border-t border-white/[0.08] sm:border-l sm:border-t-0 sm:pl-6" : "sm:pr-6"} ${i === 1 ? "sm:pr-6" : ""}`}>
                  <span className="grid size-9 shrink-0 place-items-center rounded-full bg-white/[0.05] text-[#93c5fd] ring-1 ring-white/10">
                    <st.icon className="size-4" aria-hidden />
                  </span>
                  <div className="sm:mt-4">
                    <div className="text-[15px] font-semibold tracking-tight">{st.t}</div>
                    <div className="mt-1 text-[13px] leading-relaxed text-white/50">{st.d}</div>
                  </div>
                </RevealItem>
              ))}
            </RevealGroup>

            <RevealItem className="mt-10 flex flex-wrap items-center gap-x-6 gap-y-4">
              <ButtonLink href={loginTo(signedIn, "/exclusive")} size="lg">
                <Play className="size-4" aria-hidden /> {signedIn ? "Get my videos" : "Log in to get the videos"}
              </ButtonLink>
              <span className="inline-flex items-center gap-2 text-[13px] text-white/45">
                <ShieldCheck className="size-4 text-white/35" aria-hidden /> Free with an eligible Elefin, XM or CoinSwitch account
              </span>
            </RevealItem>
          </RevealGroup>
        </div>
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- MTF indicators */

function Spark({ up = true, color }: { up?: boolean; color: string }) {
  const pts = up ? "0,46 18,40 36,43 54,30 72,34 90,22 108,26 126,14 144,18 162,6 180,9" : "0,30 18,26 36,34 54,22 72,28 90,16 108,24 126,12 144,20 162,8 180,12";
  return <DrawSpark points={pts} color={color} className="h-14 w-full" />;
}

/** Points each indicator captured over six months (shown on the indicator cards). */
const POINTS = { btc: "55,000+", gold: "20,000+" };

export function IndicatorsSection() {
  const { btc, gold } = POINTS;
  const cards = [
    { icon: Bitcoin, pair: "BTC / USD", tf: "15-minute chart", name: "BTC MTF", stat: btc, color: "#2563eb", tint: "bg-accent-soft text-accent" },
    { icon: Coins, pair: "XAU / USD", tf: "1-minute chart", name: "Gold MTF", stat: gold, color: "#b8901b", tint: "bg-gold-soft text-[#8a6d12]" },
  ];
  return (
    <section id="indicators" className="scroll-mt-24 bg-soft">
      <div className="gutter mx-auto max-w-[90rem] py-24 lg:py-32">
        <Reveal className="mx-auto max-w-3xl text-center">
          <h2 className="font-display text-4xl font-bold tracking-[-0.03em] sm:text-5xl">The tools on Yash’s own charts.</h2>
          <p className="mt-4 text-lg text-body">Proprietary multi-timeframe indicators for Bitcoin and Gold. They read structure across timeframes so you trade the same picture Yash does.</p>
        </Reveal>
        <div className="mt-14 grid grid-cols-1 gap-4 md:grid-cols-2 [&>*]:min-w-0">
          {cards.map((c, i) => (
            <Reveal key={c.name} from={i === 0 ? "left" : "right"} delay={0.1 + i * 0.08} className="h-full">
              <div className="flex h-full flex-col rounded-3xl border border-line bg-white p-7 transition-[transform,box-shadow] duration-300 hover:-translate-y-1 hover:shadow-[0_30px_60px_-34px_rgba(15,23,42,0.35)] sm:p-8">
                <div className="flex items-center justify-between gap-3">
                  <span className={`grid size-11 place-items-center rounded-2xl ${c.tint}`}>
                    <c.icon className="size-5" aria-hidden />
                  </span>
                  <span className="min-w-0 truncate rounded-full border border-line px-3 py-1 font-mono text-xs text-muted">
                    {c.pair}<span className="hidden sm:inline"> · {c.tf}</span>
                  </span>
                </div>
                <h3 className="mt-6 font-display text-2xl font-bold tracking-tight">{c.name} indicator</h3>
                <div className="mt-4 flex items-end justify-between gap-4">
                  <div>
                    <div className="font-display text-5xl font-bold tracking-tight" style={{ color: c.color }}>
                      {c.stat}
                    </div>
                    <div className="mt-1 text-sm text-muted">points captured in six months</div>
                  </div>
                  <div className="w-40 shrink-0">
                    <Spark color={c.color} up={i === 0} />
                  </div>
                </div>
                <div className="mt-auto pt-7">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-5">
                    <span className="inline-flex items-center gap-1.5 text-sm text-muted">
                      <LineChart className="size-4" aria-hidden /> TradingView indicator
                    </span>
                    <IndicatorAccessButton className={btnClass("outline")}>
                      Request access <ArrowRight className="size-4" aria-hidden />
                    </IndicatorAccessButton>
                  </div>
                </div>
              </div>
            </Reveal>
          ))}
        </div>
        <p className="mt-4 text-center text-xs text-muted">Past performance does not guarantee future results. Trading involves substantial risk of loss.</p>
      </div>
      <IndicatorAccessHost />
    </section>
  );
}
