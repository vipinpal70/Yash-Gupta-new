import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { AdminPage, Panel, StatusPill, Tile } from "@/components/spaceship/kit";
import { DailyBars, HBars, SERIES } from "@/components/spaceship/vip/Charts";
import { Badge, cn } from "@/components/ui";
import { requireAdminPage } from "@/lib/auth/admin";
import { ago } from "@/lib/format";
import { getVipConfig } from "@/lib/vip/config";
import { gatewayLabel, getHeartbeat } from "@/lib/vip/heartbeat";
import { getBrokerStats, getVipActivity, getVipStats, recentChecks, RESULT_LABELS, type BrokerStats } from "@/lib/vip/stats";

export const metadata = { title: "5X Traders · Spaceship" };

const RANGES = [7, 14, 30, 90];
const sum = (a: number[]) => a.reduce((t, v) => t + v, 0);
const fmt = (v: number) => v.toLocaleString("en-US");

function Metric({ label, value, href }: { label: string; value: string; href?: string }) {
  const body = (
    <>
      <div className="text-xs text-muted">{label}</div>
      <div className="mt-0.5 font-display text-xl font-bold tabular-nums">{value}</div>
    </>
  );
  return href ? (
    <Link href={href} className="block px-5 py-3 transition-colors hover:bg-soft">
      {body}
    </Link>
  ) : (
    <div className="px-5 py-3">{body}</div>
  );
}

function BrokerCard({ id, label, enabled, s, days, color }: { id: string; label: string; enabled: boolean; s: BrokerStats; days: number; color: string }) {
  return (
    <section className="overflow-hidden rounded-3xl border border-line bg-white">
      <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
        <h2 className="flex items-center gap-2 font-display text-lg font-bold">
          <span className="inline-block size-2.5 rounded-sm" style={{ background: color }} aria-hidden />
          {label}
          <Badge tone={enabled ? "gain" : "neutral"}>{enabled ? "On" : "Off"}</Badge>
        </h2>
        <Link href="/spaceship/integrations/brokers" className="text-sm font-semibold text-accent-ink hover:underline">
          Manage
        </Link>
      </div>
      <div className="grid grid-cols-3 divide-x divide-line">
        <Metric label="Verified now" value={fmt(s.verified)} href={`/spaceship/vip/members?broker=${id}&status=verified`} />
        <Metric label="In Discord" value={fmt(s.inDiscord)} />
        <Metric label="In channel" value={fmt(s.inChannel)} />
      </div>
      <div className="grid grid-cols-3 divide-x divide-line border-t border-line">
        <Metric label={`Checks (${days}d)`} value={fmt(s.checks)} />
        <Metric label={`Pass rate (${days}d)`} value={s.passRate === null ? "–" : `${s.passRate}%`} />
        <Metric label={`Not affiliated (${days}d)`} value={fmt(s.notAffiliated)} />
      </div>
    </section>
  );
}

export default async function VipOverviewPage({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  await requireAdminPage();
  const { days: raw } = await searchParams;
  const days = RANGES.includes(Number(raw)) ? Number(raw) : 14;
  const config = await getVipConfig();
  const ch = config.channel.channelId;
  const [stats, activity, brokers, recent, hb] = await Promise.all([getVipStats(ch), getVipActivity(days, ch), getBrokerStats(days, ch), recentChecks(8), getHeartbeat()]);
  const channelOn = config.channel.enabled && !!ch;

  return (
    <AdminPage
      title="5X Traders community"
      sub="Your Discord server, Telegram group, brokers and verifications at a glance."
      actions={
        <div className="flex gap-1 rounded-xl bg-white p-1 text-sm ring-1 ring-line" role="tablist" aria-label="Time range">
          {RANGES.map((d) => (
            <Link key={d} href={`/spaceship/vip?days=${d}`} role="tab" aria-selected={d === days} className={cn("rounded-lg px-3 py-1.5 font-medium", d === days ? "bg-ink text-white" : "text-muted hover:text-ink")}>
              {d}d
            </Link>
          ))}
        </div>
      }
    >
      <Link
        href="/spaceship/vip/setup"
        className={cn(
          "flex flex-wrap items-center gap-3 rounded-2xl px-4 py-3 text-sm font-medium transition-opacity hover:opacity-90",
          hb.online && hb.bot.state === "running" ? "bg-gain-soft text-gain" : "bg-loss-soft text-loss",
        )}
      >
        <span className={cn("size-2.5 rounded-full", hb.online && hb.bot.state === "running" ? "bg-gain" : "bg-loss")} aria-hidden />
        {!hb.at
          ? "The 5X Traders community bot hasn’t reported in yet: it isn’t running (5x-traders-community-bot/)."
          : hb.online
            ? `Community bot ${hb.bot.state === "running" ? "online" : hb.bot.state}${hb.bot.username ? ` · @${hb.bot.username}` : ""} · ${gatewayLabel(hb.gateway)} · last seen ${ago(hb.at)}`
            : `Community bot offline · last seen ${ago(hb.at)}`}
        <span className="ml-auto inline-flex items-center gap-1 font-semibold">
          Setup & status <ArrowUpRight className="size-4" aria-hidden />
        </span>
      </Link>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Tile
          label="Discord members"
          value={config.discord.enabled ? fmt(stats.discord.active) : "Off"}
          hint={`${fmt(stats.discord.linked)} through the bot · ${fmt(stats.discord.kicked)} kicked · ${fmt(stats.discord.banned)} banned`}
          href="/spaceship/vip/members?status=in_discord"
        />
        <Tile
          label="Telegram group"
          value={channelOn ? fmt(stats.channel.active) : "Off"}
          hint={`${fmt(stats.channel.kicked)} kicked · ${fmt(stats.channel.banned)} banned`}
          href="/spaceship/vip/members?status=in_channel"
        />
        <Tile label="Verified people" value={fmt(stats.people.verified)} hint={`${fmt(stats.people.started)} started the bot`} href="/spaceship/vip/members?status=verified" />
        <Tile label={`Verified (${days} days)`} value={fmt(sum(activity.verified))} hint={`${fmt(sum(activity.started))} new users in the same period`} />
        <Tile label="Open incidents" value={fmt(stats.openIncidents)} hint={stats.openIncidents ? "Needs a look" : "All clear"} href="/spaceship/incidents?source=vip_bot" />
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <Panel title="New users vs verified" sub={`Per day, last ${days} days (UTC)`}>
          <DailyBars
            labels={activity.labels}
            series={[
              { label: "Started the bot", values: activity.started, color: SERIES[0] },
              { label: "Verified", values: activity.verified, color: SERIES[1] },
            ]}
            ariaLabel={`New users and verified users per day, last ${days} days`}
          />
        </Panel>
        <Panel title="Joins" sub={`New members per day, last ${days} days (UTC)`}>
          <DailyBars
            labels={activity.labels}
            series={[
              { label: "Discord", values: activity.discordJoins, color: SERIES[0] },
              { label: "Telegram group", values: activity.channelJoins, color: SERIES[1] },
            ]}
            ariaLabel={`Discord and Telegram group joins per day, last ${days} days`}
          />
        </Panel>
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <BrokerCard id="elefin" label="Elefin" enabled={config.brokers.elefin} s={brokers.brokers.elefin} days={days} color={SERIES[0]} />
        <BrokerCard id="xm" label="XM" enabled={config.brokers.xm} s={brokers.brokers.xm} days={days} color={SERIES[1]} />
        <Panel title="Verified by broker" sub={`Per day, last ${days} days (UTC)`}>
          <DailyBars
            labels={brokers.labels}
            series={[
              { label: "Elefin", values: brokers.brokers.elefin.verifiedPerDay, color: SERIES[0] },
              { label: "XM", values: brokers.brokers.xm.verifiedPerDay, color: SERIES[1] },
            ]}
            ariaLabel={`Verified people per day by broker, last ${days} days`}
          />
        </Panel>
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <Panel title="Join funnel" sub={`Last ${days} days · % of people who started the bot`}>
          <HBars items={activity.funnel} share />
        </Panel>
        <Panel title="Verification results" sub={`Every account check (Elefin and XM), last ${days} days`}>
          <HBars items={activity.results} color={SERIES[1]} />
        </Panel>
        <Panel
          title="Recent checks"
          right={
            <Link href="/spaceship/vip/members" className="text-sm font-semibold text-accent-ink hover:underline">
              Members
            </Link>
          }
          className="[&>div:last-child]:p-0"
        >
          {recent.length === 0 ? (
            <p className="px-6 py-10 text-center text-sm text-muted">No account checks yet.</p>
          ) : (
            <ul className="divide-y divide-line">
              {recent.map((v) => {
                const who = v.full_name || (v.telegram_username ? `@${v.telegram_username}` : v.telegram_id ? `TG ${v.telegram_id}` : "Unknown");
                return (
                  <li key={v.id} className="flex items-center justify-between gap-3 px-6 py-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{v.broker === "xm" ? `XM · MT5 ${v.account_ref}` : v.account_ref}</p>
                      <p className="truncate text-xs text-muted">
                        {v.person_id ? (
                          <Link href={`/spaceship/people/${v.person_id}`} className="hover:underline">
                            {who}
                          </Link>
                        ) : (
                          who
                        )}{" "}
                        · {ago(v.created_at)}
                      </p>
                    </div>
                    <span title={RESULT_LABELS[v.result] ?? v.result}>
                      <StatusPill status={v.result} />
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      </div>
    </AdminPage>
  );
}
