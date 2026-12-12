import { ArrowDownLeft, ArrowRight, ArrowUpRight, Award, Check, CheckCircle2, Clock3, ExternalLink, RotateCcw, SlidersHorizontal } from "lucide-react";
import type { Metadata } from "next";
import { CancelPayoutButton, ConnectElefin, JoinCashback, PayoutButton } from "@/components/cashback/CashbackActions";
import CashbackVisual from "@/components/cashback/CashbackVisual";
import StickyJoin from "@/components/community/StickyJoin";
import { ToastHost } from "@/components/member/kit";
import { Badge, ButtonLink, cn } from "@/components/ui";
import { cashbackConfig, type CashbackConfig } from "@/lib/cashback/config";
import { inr, lots, METHODS, PAYOUT_STATUS, TX_LABEL, usd } from "@/lib/cashback/format";
import { cashbackOverview, type CashbackOverview } from "@/lib/cashback/member";
import { ago, niceDate } from "@/lib/format";
import { loginConfig } from "@/lib/member/config";
import { getMember } from "@/lib/member/session";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Cashback",
  description: "Get part of the commission on your Elefin trades back, credited daily and paid out in USDT.",
};

const LOGIN = `/login?next=${encodeURIComponent("/cashback")}`;
const panel = "rounded-[1.5rem] border border-line bg-white";

/* ---------------------------------------------------------------- shared pieces */

const STEPS = [
  { t: "Open Elefin under Yash", d: "Use Yash Gupta’s partner link when you open your Elefin account." },
  { t: "Connect and join", d: "Log in with your email, connect that Elefin account and join once." },
  { t: "Trade as usual", d: "Cashback from your trades is added to your balance every day." },
  { t: "Withdraw in USDT", d: "Request a payout whenever your balance is above the minimum." },
];

function HowItWorks() {
  return (
    <section id="how-it-works" className="scroll-mt-28">
      <h2 className="font-display text-[clamp(1.5rem,3.5vw,2.25rem)] font-bold tracking-[-0.03em]">How it works</h2>
      <ol className="relative mt-8 grid gap-6 md:grid-cols-4 md:gap-8">
        <span aria-hidden className="absolute bottom-6 left-[1.1rem] top-6 w-px bg-line md:bottom-auto md:left-6 md:right-6 md:top-[1.1rem] md:h-px md:w-auto" />
        {STEPS.map((st, i) => (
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
  );
}

function GoodToKnow({ config }: { config: CashbackConfig }) {
  const items = [
    "Only trades placed after you join count, on Elefin accounts opened under Yash Gupta’s partner link.",
    "Payouts are reviewed by hand and usually sent within 1–2 business days.",
    `INR figures use a fixed ₹${config.inrRate} per dollar and are for reference only.`,
    "Cashback is a rebate on trading costs, not investment advice. Trading carries a high risk of loss.",
  ];
  return (
    <section>
      <h2 className="px-1 font-display text-lg font-bold tracking-tight text-ink">Good to know</h2>
      <ul className="mt-3 grid gap-x-10 gap-y-2.5 px-1 text-sm leading-relaxed text-body sm:grid-cols-2">
        {items.map((t) => (
          <li key={t} className="flex gap-2.5">
            <span className="mt-2 size-1.5 shrink-0 rounded-full bg-accent" />
            {t}
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ---------------------------------------------------------------- logged in, not joined */

function Progress({ o }: { o: CashbackOverview }) {
  const items = [
    { label: "Elefin account", sub: o.hasElefin ? "Connected" : "Not connected", ok: o.hasElefin },
    { label: "Cashback", sub: "Join below", ok: false },
  ];
  return (
    <ol className="grid grid-cols-2 gap-px overflow-hidden rounded-[1.5rem] border border-line bg-line">
      {items.map((it) => (
        <li key={it.label} className={cn("relative min-w-0 overflow-hidden px-4 py-3.5 sm:px-5 sm:py-4", it.ok ? "bg-gain-soft/70" : "bg-white")}>
          {it.ok && <CheckCircle2 aria-hidden className="pointer-events-none absolute -bottom-3 -right-3 size-16 text-gain/15 sm:size-20" strokeWidth={1.5} />}
          <span className="relative block truncate text-[13px] font-semibold text-ink sm:text-sm">{it.label}</span>
          <span className={cn("relative block truncate text-[11.5px] sm:text-xs", it.ok ? "text-gain" : "text-muted")}>{it.sub}</span>
        </li>
      ))}
    </ol>
  );
}

function NextStep({ o, options }: { o: CashbackOverview; options: Awaited<ReturnType<typeof loginConfig>> | null }) {
  if (!o.config.enabled) {
    return (
      <div className={cn(panel, "flex items-start gap-3.5 p-5 sm:p-6")}>
        <Clock3 className="mt-0.5 size-5 shrink-0 text-muted" aria-hidden />
        <div>
          <div className="font-display text-lg font-bold tracking-tight text-ink">Closed for now</div>
          <p className="mt-1 text-sm text-body">Cashback isn’t open to new members at the moment. Check back soon.</p>
        </div>
      </div>
    );
  }
  if (!o.hasElefin) return <div className={cn(panel, "p-5 sm:p-6")}>{options && <ConnectElefin options={options} />}</div>;
  return (
    <div className={cn(panel, "p-5 sm:p-6")}>
      <div className="font-display text-lg font-bold tracking-tight text-ink">Join cashback</div>
      <p className="mb-5 mt-1 max-w-[60ch] text-sm leading-relaxed text-body">We’ll confirm your account with Elefin. Trades from then on earn cashback, credited to your balance every day.</p>
      <JoinCashback accounts={o.unjoined} signupUrl={o.signupUrl} />
    </div>
  );
}

/* ---------------------------------------------------------------- joined */

const TX_ICON: Record<string, React.ComponentType<{ className?: string }>> = {
  add: ArrowDownLeft,
  refer: ArrowDownLeft,
  withdraw: ArrowUpRight,
  refund: RotateCcw,
  audit: SlidersHorizontal,
};

function Wallet({ o }: { o: CashbackOverview }) {
  const pending = o.pending[0];
  const counted = o.participants.reduce((a, p) => a + Number(p.eligible_lots || 0), 0);
  const stats = [
    { k: "Total earned", v: usd(o.wallet.earned) },
    { k: "Paid out", v: usd(o.wallet.withdrawn) },
    { k: "Lots counted", v: lots(counted) },
  ];
  return (
    <div className="relative overflow-hidden rounded-[1.5rem] bg-[#0b1220] text-white">
      <div aria-hidden className="pointer-events-none absolute -right-24 -top-28 size-80 rounded-full bg-[radial-gradient(closest-side,rgba(37,99,235,0.45),transparent)]" />
      <div className="relative p-5 sm:p-7">
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm text-white/60">Available balance</span>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-xs font-medium text-white/80 ring-1 ring-white/10">
            <span className="size-1.5 rounded-full bg-[#4ade80]" /> Earning
          </span>
        </div>
        <div className="mt-3 flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="font-display text-[clamp(2.5rem,7vw,3.5rem)] font-bold leading-none tracking-[-0.04em] tabular-nums">{usd(o.wallet.balance)}</p>
            <p className="mt-2 text-sm tabular-nums text-white/45">
              {inr(o.wallet.balance * o.config.inrRate)} · minimum payout {usd(o.config.minWithdrawal, 0)}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2.5 sm:flex sm:items-center">
            <PayoutButton
              balance={o.wallet.balance}
              min={o.config.minWithdrawal}
              inrRate={o.config.inrRate}
              methods={o.config.methods}
              disabledReason={pending ? "You have a payout in review." : null}
              className="h-11 w-full justify-center whitespace-nowrap px-3! text-[13px]! sm:w-auto sm:px-5! sm:text-sm!"
            />
            <a
              href="/api/cashback/certificate"
              target="_blank"
              rel="noopener"
              className="inline-flex h-11 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-white/10 px-3 text-[13px] font-semibold text-white ring-1 ring-white/15 transition-colors hover:bg-white/15 sm:px-5 sm:text-sm"
            >
              <Award className="size-4" aria-hidden /> Certificate
            </a>
          </div>
        </div>
        {pending && (
          <div className="mt-5 flex items-center gap-3 rounded-2xl bg-white/[0.07] px-4 py-3 text-sm ring-1 ring-white/10">
            <Clock3 className="size-4 shrink-0 text-[#fbbf24]" aria-hidden />
            <span className="min-w-0 flex-1">
              {usd(pending.amount)} payout in review
              <span className="block text-xs text-white/50">Requested {ago(pending.created_at)}</span>
            </span>
            <CancelPayoutButton id={pending.id} />
          </div>
        )}
      </div>
      <dl className="relative grid grid-cols-3 border-t border-white/10">
        {stats.map((s, i) => (
          <div key={s.k} className={cn("min-w-0 px-4 py-3.5 sm:px-7 sm:py-4", i > 0 && "border-l border-white/10")}>
            <dt className="truncate text-[11.5px] text-white/50 sm:text-xs">{s.k}</dt>
            <dd className={cn("mt-0.5 truncate font-display text-base font-bold tabular-nums sm:text-xl", i === 0 && "text-[#4ade80]")}>{s.v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function Accounts({ o }: { o: CashbackOverview }) {
  return (
    <section>
      <h2 className="mb-3 px-1 font-display text-lg font-bold tracking-tight text-ink">Elefin accounts</h2>
      <div className={cn(panel, "overflow-hidden")}>
        <ul className="divide-y divide-line">
          {o.participants.map((p) => (
            <li key={p.id} className="flex items-center gap-3 px-4 py-3.5 sm:px-6">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                  <span className="truncate">{p.email}</span>
                  {p.status === "paused" && <Badge tone="warn">Paused</Badge>}
                </div>
                <div className="truncate text-xs text-muted">
                  {lots(p.eligible_lots)} lots · {p.last_trade_check_at ? `updated ${ago(p.last_trade_check_at)}` : "first update within a day"}
                </div>
              </div>
              <span className="shrink-0 text-sm font-semibold tabular-nums text-gain">{usd(p.cashback_total)}</span>
            </li>
          ))}
        </ul>
        {o.unjoined.length > 0 && o.config.enabled && (
          <div className="border-t border-line px-4 py-4 sm:px-6">
            <p className="mb-3 text-sm text-body">
              {o.unjoined.length} more linked account{o.unjoined.length === 1 ? "" : "s"} can join.
            </p>
            <JoinCashback accounts={o.unjoined} signupUrl={o.signupUrl} />
          </div>
        )}
      </div>
    </section>
  );
}

function History({ o }: { o: CashbackOverview }) {
  const payoutStatus = new Map(o.payouts.map((p) => [String(p.id), p]));
  return (
    <section>
      <h2 className="mb-3 px-1 font-display text-lg font-bold tracking-tight text-ink">History</h2>
      <div className={cn(panel, "overflow-hidden")}>
        {o.ledger.length === 0 ? (
          <p className="px-6 py-10 text-center text-sm text-body">Nothing yet. Your first cashback appears within a day of your next trade.</p>
        ) : (
          <ul className="divide-y divide-line">
            {o.ledger.map((t) => {
              const Icon = TX_ICON[t.type] ?? SlidersHorizontal;
              const payout = t.withdrawal_id ? payoutStatus.get(String(t.withdrawal_id)) : undefined;
              const positive = Number(t.amount) >= 0;
              const detail =
                t.type === "add"
                  ? `${lots(t.lots)} lots${o.participants.length > 1 && t.email ? ` · ${t.email}` : ""}`
                  : t.type === "withdraw" && payout
                    ? `${METHODS[payout.method]?.label ?? payout.method}${payout.status === "reject" && payout.reject_message ? ` · ${payout.reject_message}` : ""}`
                    : t.note;
              return (
                <li key={t.id} className="flex items-center gap-3 px-4 py-3 text-sm sm:px-6">
                  <span className={cn("grid size-8 shrink-0 place-items-center rounded-full", positive ? "bg-gain-soft text-gain" : "bg-soft text-body")}>
                    <Icon className="size-3.5" aria-hidden />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 font-medium text-ink">
                      <span className="truncate">{TX_LABEL[t.type] ?? t.type}</span>
                      {t.type === "withdraw" && payout && (
                        <Badge tone={payout.status === "success" ? "gain" : payout.status === "pending" ? "warn" : "neutral"}>{PAYOUT_STATUS[payout.status] ?? payout.status}</Badge>
                      )}
                    </div>
                    <div className="truncate text-xs text-muted">
                      {niceDate(t.created_at)}
                      {detail ? ` · ${detail}` : ""}
                    </div>
                  </div>
                  <span className={cn("shrink-0 font-semibold tabular-nums", positive ? "text-gain" : "text-ink")}>
                    {positive ? "+" : ""}
                    {usd(t.amount)}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- page */

export default async function CashbackPage() {
  const m = await getMember();
  const o = m ? await cashbackOverview(m.person.id) : null;
  const config = o?.config ?? cashbackConfig(await getSettings("cashback."));
  const joined = !!o?.participants.length;

  /* ================================================================ logged in */
  if (m && o) {
    const options = !o.hasElefin ? await loginConfig() : null;
    return (
      <section className="relative min-h-screen overflow-clip bg-soft">
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[26rem] bg-[radial-gradient(55%_70%_at_80%_0%,rgba(37,99,235,0.09),transparent)]" />
        <div className="gutter relative mx-auto grid max-w-[72rem] grid-cols-1 gap-6 pb-24 pt-24 sm:pt-28 [&>*]:min-w-0">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="min-w-0">
              <h1 className="font-display text-[clamp(1.9rem,3.4vw,2.6rem)] font-bold leading-none tracking-[-0.04em] text-ink">{joined ? "Your cashback" : "Cashback"}</h1>
              <p className="mt-2.5 max-w-[60ch] text-[15px] text-body">Part of the commission on your Elefin trades, credited daily and withdrawn in USDT.</p>
            </div>
            {joined && o.signupUrl && (
              <a href={o.signupUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink underline decoration-accent decoration-2 underline-offset-4 hover:text-accent-ink">
                Open another Elefin account <ExternalLink className="size-3.5" aria-hidden />
              </a>
            )}
          </div>

          {joined ? (
            <>
              <Wallet o={o} />
              <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] [&>*]:min-w-0">
                <Accounts o={o} />
                <History o={o} />
              </div>
            </>
          ) : (
            <>
              <div className="grid gap-4">
                <Progress o={o} />
                <NextStep o={o} options={options} />
              </div>
              <div className={cn(panel, "p-5 sm:p-7")}>
                <HowItWorks />
              </div>
            </>
          )}
          <GoodToKnow config={config} />
        </div>
        <ToastHost />
      </section>
    );
  }

  /* ================================================================ logged out */
  const chips = ["Credited daily", "Withdraw in USDT", `Payouts from ${usd(config.minWithdrawal, 0)}`];
  return (
    <section className="relative overflow-clip pb-24 lg:pb-0">
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[34rem] bg-[radial-gradient(60%_80%_at_80%_0%,rgba(37,99,235,0.08),transparent)]" />

      <div className="gutter relative mx-auto grid max-w-[90rem] grid-cols-1 items-center gap-10 pb-14 pt-24 sm:pt-32 lg:grid-cols-2 lg:gap-16 lg:pb-20">
        <div className="min-w-0">
          <h1 className="max-w-[15ch] font-display text-[clamp(2.4rem,8vw,4rem)] font-bold leading-[1.02] tracking-[-0.04em]">
            Trade as usual. <span className="text-gradient-blue">Get part of your fees back.</span>
          </h1>
          <p className="mt-5 max-w-[52ch] text-base leading-relaxed text-body sm:mt-6 sm:text-lg">
            Every trade on your Elefin account earns cashback from the commission it generates. It’s credited to your balance daily, and you can withdraw it in USDT anytime.
          </p>
          <ul className="mt-6 flex flex-wrap gap-2">
            {chips.map((t) => (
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
        </div>
        <CashbackVisual />
      </div>

      <div className="gutter relative mx-auto grid max-w-[90rem] gap-16 pb-24">
        <HowItWorks />
        <GoodToKnow config={config} />
      </div>

      <StickyJoin href={LOGIN} label="Log in to get cashback" />
      <ToastHost />
    </section>
  );
}
