import { ArrowRight, BadgeCheck, Check, Lock, MessagesSquare, ShieldCheck, TrendingUp } from "lucide-react";
import CommunityVisual from "@/components/community/CommunityVisual";
import JoinPanel from "@/components/community/JoinPanel";
import StickyJoin from "@/components/community/StickyJoin";
import { DiscordIcon } from "@/components/member/CommunityJoin";
import { TelegramIcon } from "@/components/member/kit";
import { ButtonLink, cn } from "@/components/ui";
import { getCommunityStatus, type CommunityStatus } from "@/lib/community/status";
import { loginConfig } from "@/lib/member/config";
import { getMember } from "@/lib/member/session";
import { BROKERS } from "@/lib/people";
import { getSettings } from "@/lib/settings";
import { getPartners } from "@/lib/site";

export const metadata = {
  title: "5X Traders community",
  description: "Join Yash Gupta’s private 5X Traders community: the Discord server and the private Telegram group, verified automatically with your broker account.",
};
export const dynamic = "force-dynamic";

const FEATURES = [
  { icon: TrendingUp, t: "Daily market outlook", d: "Bitcoin and Gold, mapped across timeframes before the session opens." },
  { icon: MessagesSquare, t: "Setups as they form", d: "Structure, entry zone and invalidation shared in real time, with the reasoning." },
  { icon: Lock, t: "Members only", d: "Personal, single-use join links. A forwarded link doesn’t work for anyone else." },
];

const PLACES = [
  { brand: "discord" as const, bg: "bg-[#5865F2]", t: "Discord server", d: "The outlooks, the setups and the conversation, organised in channels. Log in with Discord and you’re added automatically." },
  { brand: "telegram" as const, bg: "bg-[#229ED9]", t: "Private Telegram group", d: "Updates on the go. Request to join with your personal link and the community bot approves you in seconds." },
];

const RULES = [
  "An account opened through Yash’s partner link with a supported broker.",
  "Active trading on that account. My account shows the exact requirements and your own numbers.",
  "One broker account, one Discord account and one Telegram account per person.",
  "Members who stay inactive for a long time may be removed, and can rejoin by verifying again.",
];

const listOr = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}` : names[0] || "your broker");
const linkCls = "font-semibold text-ink underline decoration-accent decoration-2 underline-offset-4 hover:text-accent-ink";
const LOGIN = `/login?next=${encodeURIComponent("/community")}`;

export default async function CommunityPage() {
  const [member, s, partners] = await Promise.all([getMember(), getSettings(), getPartners()]);
  const botUsername = (s["community.bot_username"] || s["site.vip_bot_username"] || "").replace(/^@/, "") || null;

  /* ================================================================ logged in: straight to joining */
  if (member) {
    const initial: CommunityStatus | null = await getCommunityStatus(member.person).catch(() => null);
    return (
      <section className="relative min-h-screen overflow-clip bg-soft">
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[26rem] bg-[radial-gradient(55%_70%_at_80%_0%,rgba(37,99,235,0.09),transparent)]" />
        <div className="gutter relative mx-auto max-w-[72rem] pb-24 pt-24 sm:pt-28">
          <h1 className="font-display text-[clamp(1.9rem,3.4vw,2.6rem)] font-bold leading-none tracking-[-0.04em] text-ink">5X Traders community</h1>
          <p className="mt-2.5 max-w-[60ch] text-[15px] text-body">The private Discord server and Telegram group. Join both from here once your account is verified.</p>

          <div className="mt-6">
            <JoinPanel signedIn initial={initial} botUsername={botUsername} returnTo="/community" />
          </div>

          <h2 className="mb-3 mt-10 px-1 font-display text-lg font-bold tracking-tight text-ink">What you get</h2>
          <ul className="grid gap-px overflow-hidden rounded-[1.5rem] border border-line bg-line md:grid-cols-3">
            {FEATURES.map((f) => (
              <li key={f.t} className="flex gap-3 bg-white p-5">
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent-ink">
                  <f.icon className="size-4" aria-hidden />
                </span>
                <div className="min-w-0 text-sm">
                  <div className="font-semibold text-ink">{f.t}</div>
                  <div className="mt-0.5 leading-relaxed text-body">{f.d}</div>
                </div>
              </li>
            ))}
          </ul>
          <p className="mt-4 px-1 text-sm text-muted">
            Requirements and your own numbers are in{" "}
            <a href="/account" className={linkCls}>
              My account
            </a>
            .
          </p>
        </div>
      </section>
    );
  }

  /* ================================================================ logged out */
  const options = await loginConfig(s);
  const brokerNames = options.brokers.map((b) => BROKERS[b]);
  const brokers = partners.filter((p) => p.kind === "broker" && ["elefin", "xm"].includes(p.name.toLowerCase()));
  const steps = [
    { t: "Log in and connect your broker", d: `Log in with your email, then connect your ${listOr(brokerNames)} account opened under Yash’s partner link.` },
    { t: "Join the Discord server", d: "Log in with Discord once and you’re added to the server automatically." },
    { t: "Join the Telegram group", d: "Connect Telegram, tap your personal link and the community bot approves you in seconds." },
  ];

  return (
    <section className="relative overflow-clip pb-24 lg:pb-0">
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[34rem] bg-[radial-gradient(60%_80%_at_85%_0%,rgba(37,99,235,0.08),transparent)]" />

      {/* ---------- hero ---------- */}
      <div className="gutter relative mx-auto grid max-w-[90rem] grid-cols-1 items-center gap-10 pb-14 pt-24 sm:pt-32 lg:grid-cols-2 lg:gap-16 lg:pb-20">
        <div className="min-w-0">
          <h1 className="max-w-[14ch] font-display text-[clamp(2.4rem,8vw,4rem)] font-bold leading-[1.02] tracking-[-0.04em] text-ink">
            Join my exclusive <span className="text-gradient-blue">trading community.</span>
          </h1>
          <p className="mt-5 max-w-[52ch] text-base leading-relaxed text-body sm:mt-6 sm:text-lg">
            5X Traders is my exclusive community where I share my setups and the thought process behind my decisions. A space to learn, connect, and grow alongside like-minded traders.
          </p>
          <ul className="mt-6 flex flex-wrap gap-2">
            {["Discord + Telegram", "Verified in a minute"].map((t) => (
              <li key={t} className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-[13px] font-medium text-ink ring-1 ring-line">
                <Check className="size-3.5 text-gain" strokeWidth={3} aria-hidden /> {t}
              </li>
            ))}
          </ul>
          <div className="mt-8 grid gap-3 sm:flex sm:flex-wrap">
            <ButtonLink href={LOGIN} size="lg" className="h-12 w-full sm:w-auto">
              Log in to join <ArrowRight className="size-4" aria-hidden />
            </ButtonLink>
            <ButtonLink href="#how-it-works" size="lg" variant="outline" className="h-12 w-full sm:w-auto">
              How it works
            </ButtonLink>
          </div>
          {botUsername && (
            <p className="mt-5 text-sm text-muted">
              Rather do it all in Telegram?{" "}
              <a href={`https://t.me/${botUsername}`} target="_blank" rel="noopener noreferrer" className={linkCls}>
                Start @{botUsername}
              </a>
            </p>
          )}
        </div>
        <CommunityVisual />
      </div>

      {/* ---------- inside: dark band ---------- */}
      <div className="px-3 sm:px-5">
        <div className="relative mx-auto max-w-[90rem] overflow-hidden rounded-[2rem] bg-[#0b1220] px-5 py-12 text-white sm:px-10 sm:py-16 lg:rounded-[2.5rem] lg:px-14 lg:py-20">
          <div aria-hidden className="pointer-events-none absolute -right-40 -top-48 size-[34rem] rounded-full bg-[radial-gradient(closest-side,rgba(37,99,235,0.3),transparent)]" />
          <div className="relative grid gap-10 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-16">
            <div>
              <h2 className="font-display text-[clamp(1.8rem,4.5vw,2.75rem)] font-bold leading-[1.05] tracking-[-0.035em]">Inside 5X Traders</h2>
              <p className="mt-3 max-w-[44ch] text-white/65">One membership, two places to be. Everything Yash shares lands in both.</p>
              <ul className="mt-8 grid gap-5">
                {FEATURES.map((f) => (
                  <li key={f.t} className="flex gap-3.5">
                    <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-white/10 text-[#7dd3fc] ring-1 ring-white/10">
                      <f.icon className="size-4" aria-hidden />
                    </span>
                    <div className="min-w-0">
                      <div className="font-semibold">{f.t}</div>
                      <div className="mt-0.5 text-sm leading-relaxed text-white/60">{f.d}</div>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:self-center">
              {PLACES.map((p) => (
                <div key={p.t} className="rounded-[1.5rem] bg-white/[0.06] p-5 ring-1 ring-white/10 sm:p-6">
                  <span className={cn("grid size-11 place-items-center rounded-xl text-white", p.bg)}>
                    {p.brand === "discord" ? <DiscordIcon className="size-5" /> : <TelegramIcon className="size-5" />}
                  </span>
                  <h3 className="mt-4 font-display text-lg font-bold tracking-tight">{p.t}</h3>
                  <p className="mt-1 text-sm leading-relaxed text-white/60">{p.d}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="gutter relative mx-auto max-w-[90rem] pb-24">
        {/* ---------- how it works: a timeline ---------- */}
        <section id="how-it-works" className="scroll-mt-28 pt-16 sm:pt-20">
          <h2 className="font-display text-[clamp(1.6rem,3.5vw,2.25rem)] font-bold tracking-[-0.03em]">How it works</h2>
          <ol className="relative mt-8 grid gap-6 md:grid-cols-3 md:gap-8">
            <span aria-hidden className="absolute bottom-6 left-[1.1rem] top-6 w-px bg-line md:bottom-auto md:left-6 md:right-6 md:top-[1.1rem] md:h-px md:w-auto" />
            {steps.map((st, i) => (
              <li key={st.t} className="relative flex gap-4 md:block">
                <span className="btn-grad relative grid size-9 shrink-0 place-items-center rounded-full font-display text-sm font-bold ring-4 ring-white">{i + 1}</span>
                <div className="min-w-0 md:mt-5">
                  <h3 className="font-semibold text-ink">{st.t}</h3>
                  <p className="mt-1 text-sm leading-relaxed text-body">{st.d}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        {/* ---------- who can join ---------- */}
        <section className="mt-16 grid gap-4 sm:mt-20 lg:grid-cols-[1.3fr_1fr] lg:gap-6">
          <div className="rounded-[1.75rem] border border-line bg-white p-6 sm:p-8">
            <h2 className="font-display text-xl font-bold tracking-[-0.03em] sm:text-2xl">Who can join</h2>
            <ul className="mt-5 grid gap-3 text-[15px] leading-relaxed text-body">
              {RULES.map((r) => (
                <li key={r} className="flex gap-3">
                  <ShieldCheck className="mt-0.5 size-[18px] shrink-0 text-gain" aria-hidden /> {r}
                </li>
              ))}
            </ul>
          </div>
          <div className="relative overflow-hidden rounded-[1.75rem] bg-[#0b1220] p-6 text-white sm:p-8">
            <div aria-hidden className="pointer-events-none absolute -right-24 -top-28 size-72 rounded-full bg-[radial-gradient(closest-side,rgba(37,99,235,0.45),transparent)]" />
            <div className="relative">
              <BadgeCheck className="size-7 text-[#7dd3fc]" aria-hidden />
              <h2 className="mt-4 font-display text-xl font-bold tracking-[-0.03em] sm:text-2xl">No account yet?</h2>
              <p className="mt-2 text-white/65">Open one with a partner broker first, then come back and log in.</p>
              <div className="mt-6 grid gap-2.5 sm:flex sm:flex-wrap">
                {brokers.map((b) => (
                  <a key={b.id} href={`/go/${b.id}`} target="_blank" rel="noopener noreferrer" className="inline-flex h-11 items-center justify-center gap-1.5 rounded-full bg-white px-5 text-sm font-semibold text-ink transition-colors hover:bg-white/90">
                    Open {b.name} account <ArrowRight className="size-4" aria-hidden />
                  </a>
                ))}
                <a href="/partners" className="inline-flex h-11 items-center justify-center rounded-full px-5 text-sm font-semibold text-white ring-1 ring-white/20 transition-colors hover:bg-white/10">
                  All partners
                </a>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* ---------- phones: the join button stays in reach ---------- */}
      <StickyJoin href={LOGIN} />
    </section>
  );
}
