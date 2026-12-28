import { ArrowRight, BadgeCheck, CheckCircle2, Clapperboard, LineChart, Lock, MonitorSmartphone, PiggyBank, ShieldCheck, Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ConnectBroker, Flash, RefreshButton, RevokeSessionButton, SignOutButton, SignOutOthersButton } from "@/components/member/AccountActions";
import EditProfile from "@/components/member/EditProfile";
import { ToastHost } from "@/components/member/kit";
import TelegramButton from "@/components/member/TelegramButton";
import { IndicatorAccessButton, IndicatorAccessHost } from "@/components/site/IndicatorAccess";
import { Badge, btnClass, cn } from "@/components/ui";
import { getCashbackConfig } from "@/lib/cashback/config";
import { inr, usd } from "@/lib/cashback/format";
import { one } from "@/lib/db";
import { ago } from "@/lib/format";
import { getIndicatorRequest } from "@/lib/indicators";
import { loginConfig, telegramLoginReady, videoBotUsername } from "@/lib/member/config";
import { memberOverview, type ProductView } from "@/lib/member/overview";
import { getMember, memberSessions } from "@/lib/member/session";
import { profilePhone, type Person } from "@/lib/people";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "My account", robots: { index: false } };

const METHOD: Record<string, string> = { email: "Email", elefin: "Elefin", xm: "XM", coinswitch: "CoinSwitch", telegram: "Telegram" };

function device(ua: string | null) {
  if (!ua) return "Unknown device";
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\/|Opera/.test(ua) ? "Opera" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /iPhone|iPad|iPod/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac OS X|Macintosh/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "";
  return os ? `${browser} on ${os}` : browser;
}

const isFuture = (v: string) => new Date(v.replace(" ", "T") + "Z").getTime() > Date.now();

const panel = "rounded-[1.5rem] border border-line bg-white";

async function cashbackSummary(personId: string) {
  const [cfg, joined, wallet, pending] = await Promise.all([
    getCashbackConfig(),
    one<{ n: number }>("SELECT COUNT(*) AS n FROM cashback_participants WHERE person_id = ? AND status <> 'left'", [personId]),
    one<{ balance: number; earned_total: number }>("SELECT balance, earned_total FROM cashback_wallets WHERE person_id = ?", [personId]),
    one<{ amount: number }>("SELECT amount FROM cashback_withdrawals WHERE person_id = ? AND status = 'pending' ORDER BY id DESC LIMIT 1", [personId]),
  ]);
  const joinedIn = Number(joined?.n ?? 0) > 0;
  return {
    show: joinedIn || cfg.enabled,
    joined: joinedIn,
    balance: Number(wallet?.balance ?? 0),
    earned: Number(wallet?.earned_total ?? 0),
    pending: pending ? Number(pending.amount) : 0,
    inrRate: cfg.inrRate,
  };
}

export default async function AccountPage() {
  const m = await getMember();
  if (!m) redirect("/login?next=%2Faccount");
  const person = m.person as Person & { video_bot_started_at?: string | null };
  const s = await getSettings();
  const [overview, options, allSessions, indicator, cashback] = await Promise.all([
    memberOverview(person, s),
    loginConfig(s),
    memberSessions(person.id, 30),
    getIndicatorRequest(person.id),
    cashbackSummary(String(person.id)),
  ]);
  const sessions = allSessions.filter((x) => !x.revoked_at && isFuture(x.expires_at));
  const others = sessions.filter((x) => String(x.id) !== String(m.session.id));

  const tgReady = telegramLoginReady(s);
  const botUser = videoBotUsername(s);
  const first = (person.full_name || person.telegram_first_name || "").split(" ")[0] || null;
  const { vip, videos } = overview.products;

  const unlocked = [vip.eligible, videos.eligible, indicator?.status === "granted", ...(cashback.show ? [cashback.joined] : [])];
  const unlockedCount = unlocked.filter(Boolean).length;

  return (
    <section className="relative min-h-screen overflow-clip bg-soft">
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[26rem] bg-[radial-gradient(55%_70%_at_80%_0%,rgba(37,99,235,0.09),transparent)]" />
      <div className="gutter relative mx-auto max-w-[72rem] pb-24 pt-24 sm:pt-28">
        {/* ================================================= main */}
        <div className="grid min-w-0 grid-cols-1 content-start gap-6">
          {/* ---------- overview ---------- */}
          <section id="overview" className="scroll-mt-32">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="min-w-0">
                <h1 className="font-display text-[clamp(1.9rem,3.4vw,2.6rem)] font-bold leading-none tracking-[-0.04em] text-ink">{first ? `Welcome back, ${first}` : "Welcome back"}</h1>
                <p className="mt-2.5 text-[15px] text-body">Everything on your membership, in one place.</p>
              </div>
              <SignOutButton />
            </div>

            <dl className="mt-6 grid grid-cols-2 gap-px overflow-hidden rounded-[1.5rem] border border-line bg-line xl:grid-cols-4">
              <Kpi label="Products unlocked" value={`${unlockedCount} of ${unlocked.length}`} hint={unlockedCount ? "See them below" : overview.accounts.length ? "Check your eligibility below" : "Connect a broker account to start"} />
              <Kpi
                label="Cashback balance"
                value={cashback.joined ? usd(cashback.balance) : "–"}
                hint={cashback.joined ? `${inr(cashback.balance * cashback.inrRate)} · ${usd(cashback.earned)} earned` : cashback.show ? "Not joined yet" : "Not available"}
                tone={cashback.joined && cashback.balance > 0 ? "gain" : undefined}
              />
              <Kpi
                label="Broker accounts"
                value={String(overview.accounts.length)}
                hint={overview.accounts.length ? overview.accounts.map((a) => a.brokerName).filter((v, i, arr) => arr.indexOf(v) === i).join(", ") : "None connected"}
              />
              <Kpi label="Telegram" value={person.telegram_id ? "Connected" : "Not linked"} hint={person.telegram_username ? `@${person.telegram_username}` : "Needed for videos and the group"} tone={person.telegram_id ? "gain" : undefined} />
            </dl>
          </section>

          {/* ---------- products ---------- */}
          <section id="products" className="scroll-mt-32">
            <SectionHead title="Products" />
            <ul className={cn(panel, "divide-y divide-line")}>
              <ProductRow icon={Users} title="5X Traders" badge={statusBadge(vip)} done={vip.eligible} href="/community" label={vip.eligible ? "Open" : "View"} primary={vip.eligible} />
              <ProductRow icon={Clapperboard} title="Exclusive videos" badge={statusBadge(videos)} done={videos.eligible} href="/exclusive" label={videos.eligible ? "Open" : "View"} primary={videos.eligible} />
              <ProductRow
                icon={LineChart}
                title="MTF indicators"
                done={indicator?.status === "granted"}
                badge={indicator?.status === "granted" ? <Badge tone="gain"><BadgeCheck className="size-3" aria-hidden /> Granted</Badge> : indicator?.status === "pending" ? <Badge tone="warn">Pending</Badge> : vip.eligible ? <Badge tone="accent">Available</Badge> : <Badge tone="neutral"><Lock className="size-3" aria-hidden /> Locked</Badge>}
                action={
                  <IndicatorAccessButton className={cn(btnClass(vip.eligible && !indicator?.status ? "primary" : "outline"), "h-8 min-w-[5.5rem] gap-1.5! px-3! py-0! text-[13px]! [&_svg]:size-3.5 sm:h-10 sm:w-36 sm:gap-2! sm:px-4! sm:text-sm! sm:[&_svg]:size-4")}>
                    {indicator?.status === "granted" || indicator?.status === "pending" ? "View" : "Request"} <ArrowRight className="size-4" aria-hidden />
                  </IndicatorAccessButton>
                }
              />
              {cashback.show && (
                <ProductRow
                  icon={PiggyBank}
                  title="Cashback"
                  done={cashback.joined}
                  badge={cashback.joined ? <Badge tone="gain">Earning</Badge> : <Badge tone="accent">Open to join</Badge>}
                  href="/cashback"
                  label={cashback.joined ? "Open" : "Join"}
                  primary={!cashback.joined}
                />
              )}
            </ul>
          </section>

          {/* ---------- broker accounts ---------- */}
          <section id="brokers" className="scroll-mt-32">
            <SectionHead
              title="Broker accounts"
              sub="A product unlocks when any one of your connected accounts meets its requirements."
              right={
                <div className="flex items-center gap-2 [&_button]:h-8 [&_button]:px-3 [&_button]:text-[13px] sm:[&_button]:h-9 sm:[&_button]:px-4 sm:[&_button]:text-sm">
                  {overview.accounts.length > 0 && <RefreshButton label="Refresh" />}
                  <ConnectBroker options={options} label="Connect broker" />
                </div>
              }
            />
            <div className={cn(panel, "overflow-hidden")}>
              <div className="divide-y divide-line">
                {overview.accounts.length === 0 ? (
                  <p className="px-5 py-5 text-sm text-body sm:px-6">No broker accounts yet. Connect the account you opened under Yash Gupta’s partner link.</p>
                ) : (
                  overview.accounts.map((a) => (
                    <Line key={a.id} label={a.brokerName} strong>
                      <span className="block truncate text-ink">{a.ref}</span>
                      {a.name && <span className="block truncate text-xs text-muted">{a.name}</span>}
                    </Line>
                  ))
                )}
              </div>
            </div>
          </section>

          {/* ---------- profile ---------- */}
          <section id="profile" className="scroll-mt-32">
            <SectionHead title="Profile" right={<EditProfile name={person.full_name} phone={profilePhone(person)} />} />
            <div className={cn(panel, "overflow-hidden")}>
              <div className="divide-y divide-line">
                <Line label="Name">{person.full_name || <span className="text-muted">Not set</span>}</Line>
                <Line label="Phone number">{profilePhone(person) || <span className="text-muted">Not set</span>}</Line>
                <Line label="Email">
                  {person.email ? (
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="truncate">{person.email}</span>
                      {person.email_verified_at && <Badge tone="gain">Verified</Badge>}
                    </span>
                  ) : (
                    <span className="text-muted">Added when you connect Elefin</span>
                  )}
                </Line>
                <Line label="Telegram">
                  {person.telegram_id ? (
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="truncate">
                        {person.telegram_username ? `@${person.telegram_username}` : [person.telegram_first_name, person.telegram_last_name].filter(Boolean).join(" ") || `ID ${person.telegram_id}`}
                      </span>
                      <Badge tone="gain">Connected</Badge>
                    </span>
                  ) : tgReady ? (
                    <TelegramButton purpose="connect" next="/account" label="Connect Telegram" className={cn(btnClass("primary"), "h-9 px-4 py-0 text-sm")} iconClassName="size-4" />
                  ) : (
                    <span className="text-muted">Not connected</span>
                  )}
                </Line>
              </div>
              <p className="flex gap-2 border-t border-line px-5 py-3.5 text-xs leading-relaxed text-muted sm:px-6">
                <ShieldCheck className="mt-px size-3.5 shrink-0 text-gain" aria-hidden />
                Your name might show up on public leaderboards. Your email and contact details are kept private.
              </p>
            </div>
          </section>

          {/* ---------- devices ---------- */}
          <section id="devices" className="scroll-mt-32">
            <SectionHead title="Devices" right={<span className="text-xs text-muted">{sessions.length} logged in</span>} />
            <div className={cn(panel, "overflow-hidden")}>
              <div className="divide-y divide-line">
                {sessions.slice(0, 6).map((x) => {
                  const current = String(x.id) === String(m.session.id);
                  return (
                    <div key={x.id} className="flex items-center gap-3 px-5 py-3.5 text-sm sm:px-6">
                      <MonitorSmartphone className={cn("size-4 shrink-0", current ? "text-accent" : "text-muted")} aria-hidden />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 font-medium text-ink">
                          <span className="truncate">{device(x.user_agent)}</span>
                          {current && <Badge tone="accent">This device</Badge>}
                        </div>
                        <div className="text-xs text-muted">
                          {METHOD[x.method] ?? x.method} · {current ? "active now" : `active ${ago(x.last_seen_at ?? x.created_at)}`}
                        </div>
                      </div>
                      {!current && <RevokeSessionButton id={String(x.id)} />}
                    </div>
                  );
                })}
                {sessions.length > 6 && <p className="px-5 py-3 text-xs text-muted sm:px-6">and {sessions.length - 6} more</p>}
              </div>
              {others.length > 0 && (
                <div className="border-t border-line px-5 py-4 sm:px-6">
                  <SignOutOthersButton count={others.length} />
                </div>
              )}
            </div>
          </section>
        </div>
      </div>
      <IndicatorAccessHost />
      <Flash botUsername={botUser || null} />
      <ToastHost />
    </section>
  );
}

/* ---------------------------------------------------------------- pieces */

function SectionHead({ title, sub, right }: { title: string; sub?: string; right?: React.ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-end justify-between gap-3 px-1">
      <div className="min-w-0">
        <h2 className="font-display text-lg font-bold tracking-tight text-ink">{title}</h2>
        {sub && <p className="mt-0.5 text-sm text-body">{sub}</p>}
      </div>
      {right}
    </div>
  );
}

function Kpi({ label, value, hint, tone }: { label: string; value: string; hint: string; tone?: "gain" }) {
  return (
    <div className="min-w-0 bg-white px-4 py-4 sm:px-5 sm:py-5">
      <dt className="text-[12.5px] font-medium text-muted">{label}</dt>
      <dd className={cn("mt-1.5 truncate font-display text-[1.35rem] font-bold tabular-nums tracking-tight sm:text-2xl", tone === "gain" ? "text-gain" : "text-ink")}>{value}</dd>
      <dd className="mt-0.5 truncate text-xs text-muted">{hint}</dd>
    </div>
  );
}

/** One label / value row (brokers, profile): side by side from `sm`, stacked on phones. */
function Line({ label, strong, children }: { label: string; strong?: boolean; children: React.ReactNode }) {
  return (
    <div className="grid gap-0.5 px-5 py-3.5 text-sm sm:grid-cols-[10rem_minmax(0,1fr)] sm:items-center sm:gap-6 sm:px-6">
      <div className={strong ? "font-semibold text-ink" : "text-muted"}>{label}</div>
      <div className="min-w-0 text-ink">{children}</div>
    </div>
  );
}

function statusBadge(view: ProductView) {
  if (view.status === "banned")
    return (
      <Badge tone="loss">
        <Lock className="size-3" aria-hidden /> Disabled
      </Badge>
    );
  if (view.eligible)
    return (
      <Badge tone="gain">
        <BadgeCheck className="size-3" aria-hidden /> Unlocked
      </Badge>
    );
  return (
    <Badge tone="neutral">
      <Lock className="size-3" aria-hidden /> Locked
    </Badge>
  );
}

/** One product: icon, name and status, and one button that goes to it. */
function ProductRow({
  icon: Icon,
  title,
  badge,
  done,
  href,
  label,
  primary,
  action,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  badge: React.ReactNode;
  /** Active for this member (unlocked, granted, earning): the phone check mark. */
  done?: boolean;
  href?: string;
  label?: string;
  primary?: boolean;
  action?: React.ReactNode;
}) {
  return (
    <li className="flex items-center gap-3 px-4 py-3 sm:gap-4 sm:px-6 sm:py-4">
      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent-ink sm:size-11 sm:rounded-xl">
        <Icon className="size-4 sm:size-5" />
      </span>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-1 sm:gap-x-2.5">
        <h3 className="truncate font-display text-[0.95rem] font-bold tracking-tight text-ink sm:text-[1.05rem]">{title}</h3>
        {/* phones: a check mark when it's active; from sm up the full status badge */}
        {done && <CheckCircle2 className="size-4 shrink-0 text-gain sm:hidden" aria-label="Active" />}
        <span className="hidden sm:inline-flex">{badge}</span>
      </div>
      <div className="shrink-0">
        {action ?? (
          <Link href={href!} className={cn(btnClass(primary ? "primary" : "outline"), "h-8 min-w-[5.5rem] gap-1.5! px-3! py-0! text-[13px]! [&_svg]:size-3.5 sm:h-10 sm:w-36 sm:gap-2! sm:px-4! sm:text-sm! sm:[&_svg]:size-4")}>
            {label} <ArrowRight className="size-4" aria-hidden />
          </Link>
        )}
      </div>
    </li>
  );
}


