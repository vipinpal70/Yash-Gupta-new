import { ArrowRight, ArrowUpRight, Check, CheckCircle2, CircleX, ExternalLink, Lock, ShieldCheck, ShieldX } from "lucide-react";
import type { Metadata } from "next";
import StickyJoin from "@/components/community/StickyJoin";
import SupportButton from "@/components/support/SupportButton";
import { Flash, RefreshButton } from "@/components/member/AccountActions";
import { ToastHost } from "@/components/member/kit";
import TelegramButton from "@/components/member/TelegramButton";
import { btnClass, ButtonLink, cn } from "@/components/ui";
import ExclusiveVisual from "@/components/videos/ExclusiveVisual";
import VideoList from "@/components/videos/VideoList";
import { rows } from "@/lib/db";
import { telegramLoginReady, videoBotStartUrl, videoBotUsername } from "@/lib/member/config";
import { memberOverview, type ProductView } from "@/lib/member/overview";
import { getMember } from "@/lib/member/session";
import { BROKERS, type Person } from "@/lib/people";
import { getSettings, type Settings } from "@/lib/settings";
import { publicConfig } from "@/lib/videos/config";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Exclusive mentorship videos",
  description: "Log in, connect the trading account you opened under Yash Gupta and get the full mentorship video series privately on Telegram.",
};

type VideoPerson = Person & { video_bot_started_at?: string | null };

const listOr = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}` : names[0] || "your broker");
const listAnd = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0] || "partner");
const panel = "rounded-[1.5rem] border border-line bg-white";
const LOGIN = `/login?next=${encodeURIComponent("/exclusive")}`;

/* ---------------------------------------------------------------- logged in */

/** Three compact steps: broker account → Telegram → video bot. */
function Progress({ person, v, s }: { person: VideoPerson; v: ProductView; s: Settings }) {
  const bot = videoBotUsername(s);
  const botStart = videoBotStartUrl(s);
  const items = [
    { label: "Broker account", short: "Broker", sub: v.eligible ? "Qualifies" : "Not yet", ok: v.eligible, href: null as string | null },
    { label: "Telegram", sub: person.telegram_id ? (person.telegram_username ? `@${person.telegram_username}` : "Connected") : "Not connected", ok: !!person.telegram_id, href: null },
    ...(bot ? [{ label: "Video bot", sub: person.video_bot_started_at ? "Started" : "Tap to start", ok: !!person.video_bot_started_at, href: person.video_bot_started_at ? null : botStart }] : []),
  ];
  return (
    <ol className={cn("grid gap-px overflow-hidden rounded-[1.5rem] border border-line bg-line", items.length === 3 ? "grid-cols-3" : "grid-cols-2")}>
      {items.map((it) => {
        const body = (
          <>
            {it.ok && <CheckCircle2 aria-hidden className="pointer-events-none absolute -bottom-3 -right-3 size-16 text-gain/15 sm:size-20" strokeWidth={1.5} />}
            <span className="relative block truncate text-[13px] font-semibold text-ink sm:text-sm">
              {"short" in it && it.short ? (
                <>
                  <span className="sm:hidden">{it.short}</span>
                  <span className="hidden sm:inline">{it.label}</span>
                </>
              ) : (
                it.label
              )}
            </span>
            <span className={cn("relative block truncate text-[11.5px] sm:text-xs", it.ok ? "text-gain" : it.href ? "font-semibold text-accent-ink" : "text-muted")}>{it.sub}</span>
          </>
        );
        const cls = cn("relative flex h-full min-w-0 flex-col justify-center overflow-hidden px-3 py-3.5 sm:px-5 sm:py-4", it.ok ? "bg-gain-soft/70" : "bg-white");
        return (
          <li key={it.label} className="min-w-0">
            {it.href ? (
              <a href={it.href} target="_blank" rel="noopener noreferrer" className={cn(cls, "hover:bg-soft")}>
                {body}
              </a>
            ) : (
              <div className={cls}>{body}</div>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** Whatever this member needs right now: why not yet, Connect Telegram, or the lessons. */
function Main({ person, v, s }: { person: VideoPerson; v: ProductView; s: Settings }) {
  if (v.status === "banned") {
    return (
      <div className={cn(panel, "flex items-start gap-3.5 p-5 sm:p-6")}>
        <Lock className="mt-0.5 size-5 shrink-0 text-loss" aria-hidden />
        <div>
          <div className="font-display text-lg font-bold tracking-tight text-ink">Access unavailable</div>
          <p className="mt-1 text-sm text-body">Access to the videos has been disabled for your account. Please contact support.</p>
        </div>
      </div>
    );
  }

  if (!v.eligible) {
    const h = v.hint;
    return (
      <div className={cn(panel, "overflow-hidden")}>
        <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-start sm:p-6">
          <span className="hidden size-10 shrink-0 place-items-center rounded-full bg-[#fff4dc] text-[#9a6700] sm:grid">
            <ShieldX className="size-5" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <div className="font-display text-lg font-bold tracking-tight text-ink">Not unlocked yet</div>
            <p className="mt-1 text-sm leading-relaxed text-body">{h?.text ?? "None of your connected broker accounts meets the requirements for the videos yet."}</p>
          </div>
        </div>
        {!!v.results.length && h?.kind !== "connect" && (
          <ul className="divide-y divide-line border-t border-line">
            {v.results.map((x) => (
              <li key={x.key} className="flex items-center gap-3 px-5 py-3 text-sm sm:px-6">
                {x.passed ? <CheckCircle2 className="size-4 shrink-0 text-gain" aria-hidden /> : <CircleX className="size-4 shrink-0 text-loss" aria-hidden />}
                <span className="min-w-0 flex-1 text-ink">{x.label}</span>
                <span className={cn("shrink-0 font-medium tabular-nums", x.passed ? "text-muted" : "text-loss")}>{x.actual}</span>
              </li>
            ))}
          </ul>
        )}
        <div className="grid gap-2.5 border-t border-line p-5 sm:flex sm:flex-wrap sm:px-6">
          {h?.kind === "signup" && h.url && (
            <ButtonLink href={h.url} external className="h-11 w-full sm:w-auto">
              Open {h.broker ? BROKERS[h.broker] : "an"} account <ExternalLink className="size-4" aria-hidden />
            </ButtonLink>
          )}
          {h?.kind === "connect" ? (
            <ButtonLink href="/account#brokers" className="h-11 w-full sm:w-auto">
              Connect a broker account <ArrowRight className="size-4" aria-hidden />
            </ButtonLink>
          ) : (
            <>
              <RefreshButton primary={h?.kind !== "signup"} label="Check my eligibility" className="h-11 w-full justify-center px-5 sm:w-auto" />
              <ButtonLink href="/account#brokers" variant="outline" className="h-11 w-full sm:w-auto">
                My broker accounts <ArrowUpRight className="size-4" aria-hidden />
              </ButtonLink>
            </>
          )}
        </div>
      </div>
    );
  }

  if (!person.telegram_id) {
    const ready = telegramLoginReady(s);
    return (
      <div className={cn(panel, "p-5 sm:p-6")}>
        <div className="font-display text-lg font-bold tracking-tight text-ink">Connect Telegram</div>
        <p className="mt-1 max-w-[60ch] text-sm leading-relaxed text-body">
          Your account qualifies{v.grantedBy ? ` (${BROKERS[v.grantedBy.broker]} ${v.grantedBy.ref})` : ""}. Connect Telegram so the lessons can be sent privately to your chat. We never see your password or your chats.
        </p>
        <div className="mt-5">
          {ready ? (
            <TelegramButton purpose="connect" next="/exclusive" label="Connect Telegram" className={cn(btnClass("primary"), "h-11 w-full sm:w-auto sm:px-6")} iconClassName="size-4" />
          ) : (
            <p className="rounded-2xl bg-soft px-4 py-3 text-sm text-body">Telegram login isn’t available right now. Please try again a little later.</p>
          )}
        </div>
      </div>
    );
  }

  return <VideoList botUsername={videoBotUsername(s)} botStarted={!!person.video_bot_started_at} />;
}

/* ---------------------------------------------------------------- page */

export default async function ExclusivePage() {
  const settings = await publicConfig();

  if (!settings.enabled) {
    return (
      <section className="gutter mx-auto max-w-3xl pb-24 pt-32 text-center sm:pt-40">
        <span className="btn-grad mx-auto grid size-14 place-items-center rounded-2xl">
          <Lock className="size-6" aria-hidden />
        </span>
        <h1 className="mt-6 font-display text-4xl font-bold tracking-[-0.04em] sm:text-5xl">Exclusive videos are closed for now</h1>
        <p className="mx-auto mt-4 max-w-[48ch] text-lg leading-relaxed text-body">The mentorship series isn’t open to new requests at the moment. Follow along on Telegram to hear when it reopens.</p>
        <div className="mt-8 flex justify-center">
          <ButtonLink href="/" variant="outline">
            Back to home
          </ButtonLink>
        </div>
      </section>
    );
  }

  const m = await getMember();

  /* ================================================================ logged in */
  if (m) {
    const person = m.person as VideoPerson;
    const s = await getSettings();
    const { products } = await memberOverview(person, s);
    const v = products.videos;
    return (
      <section className="relative min-h-screen overflow-clip bg-soft">
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[26rem] bg-[radial-gradient(55%_70%_at_80%_0%,rgba(37,99,235,0.09),transparent)]" />
        <div className="gutter relative mx-auto grid max-w-[72rem] grid-cols-1 gap-5 pb-24 pt-24 sm:pt-28">
          <div>
            <h1 className="font-display text-[clamp(1.9rem,3.4vw,2.6rem)] font-bold leading-none tracking-[-0.04em] text-ink">{settings.title}</h1>
            <p className="mt-2.5 max-w-[60ch] text-[15px] text-body">The mentorship series, delivered privately to your Telegram{settings.videoCount ? ` · ${settings.videoCount} lesson${settings.videoCount === 1 ? "" : "s"}` : ""}.</p>
          </div>
          {v.status !== "banned" && <Progress person={person} v={v} s={s} />}
          <Main person={person} v={v} s={s} />
          <p className="flex items-start gap-2 px-1 text-xs leading-relaxed text-muted">
            <ShieldCheck className="mt-px size-3.5 shrink-0 text-gain" aria-hidden />
            Your broker login is never stored, and delivered videos are protected inside Telegram.
          </p>
        </div>
        <Flash botUsername={settings.botUsername || null} />
        <ToastHost />
      </section>
    );
  }

  /* ================================================================ logged out */
  const brokerNames = (["elefin", "xm", "coinswitch"] as const).filter((b) => settings.brokers[b].enabled).map((b) => BROKERS[b]);
  const first = await rows<{ title: string }>("SELECT title FROM videos WHERE is_active = 1 ORDER BY sort_order, id LIMIT 1").catch(() => []);
  const chips = [
    settings.videoCount > 0 ? `${settings.videoCount} lesson${settings.videoCount === 1 ? "" : "s"}` : "The full series",
    "Private on Telegram",
    `For ${listAnd(brokerNames)} clients`,
  ];
  const steps = [
    { t: "Log in and connect your broker", d: `Log in with your email, then connect your ${listOr(brokerNames)} account opened under Yash Gupta’s partner link.` },
    { t: "Connect Telegram", d: "Tap Connect, press Start in the bot and confirm. No passwords, no chats shared." },
    { t: "Watch the series", d: "Pick a lesson or get them all. Each one lands privately in your Telegram chat." },
  ];

  return (
    <section className="relative overflow-clip pb-24 lg:pb-0">
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[34rem] bg-[radial-gradient(60%_80%_at_85%_0%,rgba(37,99,235,0.08),transparent)]" />

      {/* ---------- hero ---------- */}
      <div className="gutter relative mx-auto grid max-w-[90rem] grid-cols-1 items-center gap-10 pb-14 pt-24 sm:pt-32 lg:grid-cols-2 lg:gap-16 lg:pb-20">
        <div className="min-w-0">
          <h1 className="max-w-[16ch] font-display text-[clamp(2.4rem,8vw,4rem)] font-bold leading-[1.02] tracking-[-0.04em] text-ink">{settings.title}</h1>
          {settings.subtitle && <p className="mt-5 max-w-[52ch] text-base leading-relaxed text-body sm:mt-6 sm:text-lg">{settings.subtitle}</p>}
          <ul className="mt-6 flex flex-wrap gap-2">
            {chips.map((t) => (
              <li key={t} className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-[13px] font-medium text-ink ring-1 ring-line">
                <Check className="size-3.5 text-gain" strokeWidth={3} aria-hidden /> {t}
              </li>
            ))}
          </ul>
          <div className="mt-8 grid gap-3 sm:flex sm:flex-wrap">
            <ButtonLink href={LOGIN} size="lg" className="h-12 w-full sm:w-auto">
              Log in to watch <ArrowRight className="size-4" aria-hidden />
            </ButtonLink>
            <ButtonLink href="#how-it-works" size="lg" variant="outline" className="h-12 w-full sm:w-auto">
              How it works
            </ButtonLink>
          </div>
        </div>
        <ExclusiveVisual count={settings.videoCount} firstTitle={first[0]?.title || "Lesson 01"} bot={settings.botUsername} />
      </div>

      {/* ---------- how it works ---------- */}
      <div className="gutter relative mx-auto max-w-[90rem] pb-24">
        <section id="how-it-works" className="scroll-mt-28">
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
          <p className="mt-10 flex items-start gap-2 text-sm text-muted">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-gain" aria-hidden />
            <span>
              Your broker login is never stored, and delivered videos are protected inside Telegram.
              {" "}
              <SupportButton subject="Exclusive videos" className="font-semibold text-ink underline decoration-accent decoration-2 underline-offset-4 hover:text-accent-ink">
                Need help?
              </SupportButton>
            </span>
          </p>
        </section>
      </div>

      <StickyJoin href={LOGIN} label="Log in to watch" />
      <Flash botUsername={settings.botUsername || null} />
      <ToastHost />
    </section>
  );
}
