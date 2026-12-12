import { CheckCircle2, Circle, CircleHelp, ExternalLink } from "lucide-react";
import Link from "next/link";
import { AdminPage, Panel, StatusPill, Tile } from "@/components/spaceship/kit";
import { cn } from "@/components/ui";
import { ago, compact, niceDateTime } from "@/lib/format";
import { flag, getSettings } from "@/lib/settings";
import { overviewStats } from "@/lib/videos/admin";
import { tokenState } from "@/lib/brokers/coinswitch";

export const dynamic = "force-dynamic";

export default async function VideosOverview() {
  const [st, s] = await Promise.all([overviewStats(), getSettings()]);
  const m = st.members;

  const setup = [
    { ok: !!(s["telegram.bot_token"] && s["telegram.bot_username"]), label: "Connect the Telegram bot", href: "/spaceship/videos/settings" },
    { ok: !!(s["broker.elefin.api_base"] && s["broker.elefin.api_token"]), label: "Connect the Elefin API", href: "/spaceship/integrations/brokers" },
    { ok: st.videos.active > 0, label: "Add your first video", href: "/spaceship/videos/list" },
    {
      ok: !flag(s["email.otp_enabled"]) || !!(s["email.resend_api_key"] && s["email.from_email"]),
      label: flag(s["email.otp_enabled"]) ? "Finish email verification setup" : "Email verification (optional)",
      href: "/spaceship/videos/settings",
    },
    { ok: flag(s["videos.enabled"]), label: "Open the page to visitors", href: "/spaceship/videos/settings" },
  ];

  // 14 days of checks, oldest first, with empty days filled in.
  const days: { day: string; checks: number; passed: number }[] = [];
  for (let i = 13; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10);
    days.push(st.daily.find((x) => x.day === d) ?? { day: d, checks: 0, passed: 0 });
  }
  const max = Math.max(1, ...days.map((d) => d.checks));

  const funnel = [
    { label: "Verified an account", v: m.total, help: "People who verified a broker account on the page that is under the partner link (whether or not it met the rules)." },
    { label: "Eligible", v: m.eligible, help: "Members who met the eligibility rules at their last check and aren’t blocked." },
    { label: "Telegram connected", v: m.ready, help: "Eligible members with a Telegram account linked, so the bot can send to them." },
    { label: "Got videos", v: m.delivered, help: "Members who received at least one video (website, bot, bulk send or admin). Each member counts once." },
  ];
  const cs = tokenState(s);

  return (
    <AdminPage
      title="Exclusive videos"
      sub="Broker clients verify on the website and get the mentorship series on Telegram."
      actions={
        <a href="/exclusive" target="_blank" rel="noopener noreferrer" className="inline-flex h-10 items-center gap-2 rounded-full border border-line bg-white px-4 text-sm font-semibold hover:border-ink">
          <ExternalLink className="size-4" aria-hidden /> Open the page
        </a>
      }
    >
      {setup.some((x) => !x.ok) && (
        <Panel title="Setup" sub="Finish these so visitors can get their videos.">
          <ul className="grid gap-1 sm:grid-cols-2">
            {setup.map((x) => (
              <li key={x.label}>
                <Link href={x.href} className="flex h-10 items-center gap-2.5 rounded-xl px-3 text-sm transition-colors hover:bg-soft">
                  {x.ok ? <CheckCircle2 className="size-4 text-gain" aria-hidden /> : <Circle className="size-4 text-muted" aria-hidden />}
                  <span className={x.ok ? "text-muted line-through" : "font-medium"}>{x.label}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {flag(s["broker.coinswitch.enabled"]) && cs.connected && cs.expired && (
        <div className="rounded-2xl bg-warn-soft px-4 py-3 text-sm text-warn">
          The CoinSwitch partner login has expired. Bulk block / unblock can only use the saved lead list until you{" "}
          <Link href="/spaceship/videos/settings" className="font-semibold underline">
            log in again
          </Link>
          .
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile label="Members" value={compact(m.total)} hint={`${m.eligible} eligible · ${m.banned} blocked`} href="/spaceship/videos/members" />
        <Tile label="Telegram connected" value={compact(m.linked)} hint={m.pending ? `${m.pending} waiting for bot start` : "ready for delivery"} href="/spaceship/videos/members?f=linked" />
        <Tile label="Videos sent" value={compact(st.deliveries.sent)} hint={`${st.deliveries.sent24h} in 24 h · ${st.deliveries.failed} failed`} href="/spaceship/videos/logs" />
        <Tile
          label="Active videos"
          value={st.videos.active}
          hint={st.videos.errors ? `${st.videos.errors} need attention` : `${st.videos.total} in total`}
          href="/spaceship/videos/list"
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Eligibility checks" sub={`Last 14 days · ${st.checks7d.total} in 7 days, ${st.checks7d.passed} passed, ${st.checks7d.notFound} not under the link`}>
          <div className="flex h-40 items-end gap-1.5">
            {days.map((d) => (
              <div key={d.day} className="group relative flex h-full flex-1 flex-col justify-end" title={`${d.day}: ${d.checks} checks, ${d.passed} passed`}>
                <div className="relative w-full overflow-hidden rounded-t-md bg-soft" style={{ height: `${(d.checks / max) * 100}%`, minHeight: d.checks ? 4 : 2 }}>
                  <div className="absolute inset-x-0 bottom-0 bg-accent" style={{ height: d.checks ? `${(d.passed / d.checks) * 100}%` : 0 }} />
                </div>
              </div>
            ))}
          </div>
          <div className="mt-2 flex justify-between text-xs text-muted">
            <span>{days[0].day.slice(5)}</span>
            <span className="flex items-center gap-3">
              <span className="flex items-center gap-1.5">
                <span className="size-2.5 rounded-sm bg-accent" /> passed
              </span>
              <span className="flex items-center gap-1.5">
                <span className="size-2.5 rounded-sm bg-soft ring-1 ring-line" /> other
              </span>
            </span>
            <span>today</span>
          </div>
        </Panel>

        <Panel title="Funnel" sub="Where members drop off, compared with everyone who verified.">
          <div className="grid gap-4">
            {funnel.map((f) => (
              <div key={f.label}>
                <div className="mb-1.5 flex items-baseline justify-between text-sm">
                  <span className="flex items-center gap-1.5 font-medium">
                    {f.label}
                    <span title={f.help} className="text-muted">
                      <CircleHelp className="size-3.5" aria-label={f.help} />
                    </span>
                  </span>
                  <span className="tabular-nums text-muted">
                    <span className="font-semibold text-ink">{f.v.toLocaleString("en-US")}</span> {m.total ? `· ${Math.round((f.v / m.total) * 100)}%` : ""}
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-soft">
                  <div className="h-full rounded-full bg-accent" style={{ width: `${m.total ? (f.v / m.total) * 100 : 0}%` }} />
                </div>
              </div>
            ))}
          </div>
          <details className="mt-5 text-sm">
            <summary className="font-medium text-muted hover:text-ink">What do these stages mean?</summary>
            <dl className="mt-3 grid gap-2.5">
              {funnel.map((f) => (
                <div key={f.label}>
                  <dt className="font-semibold">{f.label}</dt>
                  <dd className="text-muted">{f.help}</dd>
                </div>
              ))}
            </dl>
          </details>
        </Panel>
      </div>

      <Panel
        title="Recent deliveries"
        right={
          <Link href="/spaceship/videos/logs" className="text-sm font-semibold text-accent-ink hover:underline">
            All deliveries
          </Link>
        }
        className="[&>div:last-child]:p-0"
      >
        {st.recent.length === 0 ? (
          <p className="px-6 py-8 text-center text-sm text-muted">No videos have been sent yet.</p>
        ) : (
          <ul className="divide-y divide-line">
            {st.recent.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-3 px-6 py-3 text-sm">
                <StatusPill status={r.status} />
                <span className="min-w-0 flex-1 truncate font-medium">{r.title ?? "Deleted video"}</span>
                <Link href={`/spaceship/videos/members/${r.person_id}`} className="truncate text-body hover:text-ink hover:underline">
                  {r.broker === "xm" ? `XM ${r.account_ref}` : r.broker === "coinswitch" ? `CoinSwitch ${r.account_ref}` : (r.account_ref ?? `Person #${r.person_id}`)}
                </Link>
                <span className={cn("rounded-full bg-soft px-2 py-0.5 text-xs font-medium capitalize text-muted")}>{r.channel}</span>
                <span className="w-28 text-right text-xs text-muted" title={niceDateTime(r.created_at)}>
                  {ago(r.created_at)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {st.lastBroadcast && (
        <p className="text-sm text-muted">
          Last bulk send: #{st.lastBroadcast.id} · {st.lastBroadcast.status} · {st.lastBroadcast.sent} sent to {st.lastBroadcast.recipients} member(s) · {niceDateTime(st.lastBroadcast.started_at)}.{" "}
          <Link href="/spaceship/videos/logs?tab=broadcasts" className="font-semibold text-ink hover:underline">
            History
          </Link>
        </p>
      )}
    </AdminPage>
  );
}
