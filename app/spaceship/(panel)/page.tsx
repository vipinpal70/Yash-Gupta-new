import { ArrowRight, BadgeCheck, Building2, Clapperboard, LogIn, ShieldCheck, TrendingUp, TriangleAlert, Users } from "lucide-react";
import IndicatorRemovalNotice from "@/components/spaceship/IndicatorRemovalNotice";
import Link from "next/link";
import { TrendArea, TrendBars, type Point } from "@/components/spaceship/Charts";
import { AdminPage, Panel, StatTile, StatusPill } from "@/components/spaceship/kit";
import { requireAdminPage } from "@/lib/auth/admin";
import { one, rows } from "@/lib/db";
import { ago, fmt, usd } from "@/lib/format";
import { INCIDENT_TYPES, SOURCES, type Source } from "@/lib/incidentTypes";

export const dynamic = "force-dynamic";

type Act = { id: string; source: Source; action: string; actor_type: string; actor_id: string | null; person_id: string | null; summary: string | null; created_at: string };
type Inc = { id: string; source: Source; type: string; severity: string; reason: string | null; occurrences: number; last_seen_at: string };
type Day = { d: string; k: string; n: number };

const RANGES = [14, 30, 90] as const;
const n = (v: unknown) => Number(v ?? 0) || 0;
const num = (v: number) => v.toLocaleString("en-US");
const pct = (part: number, whole: number, what: string) => (whole ? `${((part / whole) * 100).toFixed(1)}% of ${what}` : undefined);

/** The last `days` UTC days as chart points, filled from (day, key, count) rows. */
function series(list: Day[], keys: string[], days: number): Point[] {
  const out: Point[] = [];
  const fmtDay = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  for (let i = days - 1; i >= 0; i--) {
    const date = new Date(Date.now() - i * 86_400_000);
    const iso = date.toISOString().slice(0, 10);
    const p: Point = { label: fmtDay.format(date) };
    for (const k of keys) p[k] = list.filter((r) => String(r.d).slice(0, 10) === iso && r.k === k).reduce((s, r) => s + n(r.n), 0);
    out.push(p);
  }
  return out;
}

const dayExpr = (col: string) => `DATE_FORMAT(${col}, '%Y-%m-%d')`;

export default async function Overview({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  await requireAdminPage();
  const sp = await searchParams;
  const days = RANGES.find((r) => String(r) === sp.range) ?? 30;
  const since = `UTC_DATE() - INTERVAL ${days - 1} DAY`;

  const [ppl, vip, vid, brk, activity, incidents, dPeople, dVip, dVideos, dChecks] = await Promise.all([
    one<Record<string, unknown>>(`
      SELECT
        (SELECT COUNT(*) FROM people) AS total,
        (SELECT COUNT(*) FROM people WHERE created_at > UTC_TIMESTAMP() - INTERVAL 7 DAY) AS new7,
        (SELECT COUNT(*) FROM people WHERE telegram_id IS NOT NULL) AS telegram,
        (SELECT COUNT(*) FROM people WHERE discord_user_id IS NOT NULL) AS discord,
        (SELECT COUNT(DISTINCT person_id) FROM member_sessions) AS members,
        (SELECT COUNT(*) FROM member_sessions WHERE created_at > UTC_TIMESTAMP() - INTERVAL 7 DAY) AS logins7,
        (SELECT COUNT(*) FROM member_sessions WHERE revoked_at IS NULL AND expires_at > UTC_TIMESTAMP()) AS live_sessions,
        (SELECT COUNT(*) FROM people WHERE is_blocked = 1) AS blocked`),
    one<Record<string, unknown>>(`
      SELECT
        (SELECT COUNT(*) FROM product_access WHERE product = 'vip' AND eligible = 1 AND status = 'active') AS verified,
        (SELECT COUNT(*) FROM product_access WHERE product = 'vip' AND verified_at > UTC_TIMESTAMP() - INTERVAL 7 DAY) AS verified7,
        (SELECT COUNT(*) FROM product_access WHERE product = 'vip' AND status = 'ineligible') AS pending,
        (SELECT COUNT(*) FROM channel_members WHERE status = 'member') AS in_telegram,
        (SELECT COUNT(*) FROM discord_members WHERE status = 'member') AS in_discord,
        (SELECT COUNT(*) FROM people WHERE community_bot_started_at > UTC_TIMESTAMP() - INTERVAL 7 DAY) AS started7,
        (SELECT COUNT(*) FROM channel_members WHERE status IN ('kicked','banned') AND action_at > UTC_TIMESTAMP() - INTERVAL 7 DAY)
          + (SELECT COUNT(*) FROM discord_members WHERE status IN ('kicked','banned') AND action_at > UTC_TIMESTAMP() - INTERVAL 7 DAY) AS kicks7,
        (SELECT COUNT(*) FROM channel_members WHERE status IN ('kicked','banned'))
          + (SELECT COUNT(*) FROM discord_members WHERE status IN ('kicked','banned')) AS kicked,
        (SELECT COUNT(*) FROM incidents WHERE status = 'open' AND source = 'vip_bot') AS incidents`),
    one<Record<string, unknown>>(`
      SELECT
        (SELECT COUNT(*) FROM product_access WHERE product = 'videos' AND eligible = 1 AND status = 'active') AS eligible,
        (SELECT COUNT(*) FROM videos WHERE is_active = 1) AS videos,
        (SELECT COUNT(*) FROM video_deliveries WHERE status = 'sent') AS sent,
        (SELECT COUNT(*) FROM video_deliveries WHERE status = 'sent' AND created_at > UTC_TIMESTAMP() - INTERVAL 7 DAY) AS sent7,
        (SELECT COUNT(*) FROM video_deliveries WHERE status = 'failed' AND created_at > UTC_TIMESTAMP() - INTERVAL 7 DAY) AS failed7,
        (SELECT COUNT(*) FROM people WHERE video_bot_started_at IS NOT NULL) AS bot_started,
        (SELECT COUNT(*) FROM incidents WHERE status = 'open' AND source = 'videos') AS incidents`),
    one<Record<string, unknown>>(`
      SELECT
        COUNT(*) AS accounts,
        SUM(broker = 'elefin') AS elefin, SUM(broker = 'elefin' AND affiliated = 1) AS elefin_aff,
        SUM(broker = 'xm') AS xm, SUM(broker = 'xm' AND affiliated = 1) AS xm_aff,
        SUM(broker = 'coinswitch') AS coinswitch, SUM(broker = 'coinswitch' AND affiliated = 1) AS coinswitch_aff,
        SUM(affiliated = 1) AS affiliated,
        COALESCE(SUM(lots), 0) AS lots, COALESCE(SUM(net_deposit), 0) AS net_deposit, COALESCE(SUM(balance), 0) AS balance,
        COALESCE(SUM(trades), 0) AS trades,
        (SELECT COUNT(*) FROM verification_checks WHERE created_at > UTC_TIMESTAMP() - INTERVAL 1 DAY) AS checks24
      FROM broker_accounts`),
    rows<Act>("SELECT id, source, action, actor_type, actor_id, person_id, summary, created_at FROM activity_log ORDER BY id DESC LIMIT 10"),
    rows<Inc>("SELECT id, source, type, severity, reason, occurrences, last_seen_at FROM incidents WHERE status = 'open' ORDER BY last_seen_at DESC LIMIT 6"),
    rows<Day>(`
      SELECT ${dayExpr("created_at")} AS d, 'new' AS k, COUNT(*) AS n FROM people WHERE created_at > ${since} GROUP BY d
      UNION ALL
      SELECT ${dayExpr("created_at")} AS d, 'logins' AS k, COUNT(*) AS n FROM member_sessions WHERE created_at > ${since} GROUP BY d`),
    rows<Day>(`
      SELECT ${dayExpr("community_bot_started_at")} AS d, 'started' AS k, COUNT(*) AS n FROM people WHERE community_bot_started_at > ${since} GROUP BY d
      UNION ALL
      SELECT ${dayExpr("verified_at")} AS d, 'verified' AS k, COUNT(*) AS n FROM product_access WHERE product = 'vip' AND verified_at > ${since} GROUP BY d`),
    rows<Day>(`SELECT ${dayExpr("created_at")} AS d, status AS k, COUNT(*) AS n FROM video_deliveries WHERE created_at > ${since} GROUP BY d, status`),
    rows<Day>(`
      SELECT ${dayExpr("created_at")} AS d, CASE WHEN result = 'passed' THEN 'passed' WHEN result = 'error' THEN 'error' ELSE 'failed' END AS k, COUNT(*) AS n
      FROM verification_checks WHERE created_at > ${since} GROUP BY d, k`),
  ]);

  const P = ppl ?? {};
  const V = vip ?? {};
  const X = vid ?? {};
  const B = brk ?? {};
  const people = n(P.total);
  const accounts = n(B.accounts);

  return (
    <AdminPage title="Dashboard">
      <div className="space-y-6">
        <IndicatorRemovalNotice />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile label="People" value={num(people)} hint={`+${num(n(P.new7))} this week · ${num(n(P.members))} website members`} icon={Users} href="/spaceship/people" />
          <StatTile label="5X Traders members" value={num(n(V.verified))} hint={`${num(n(V.in_telegram))} in Telegram · ${num(n(V.in_discord))} in Discord`} icon={ShieldCheck} tone="good" href="/spaceship/vip/members" />
          <StatTile label="Video members" value={num(n(X.eligible))} hint={`${num(n(X.sent7))} videos sent this week`} icon={Clapperboard} tone="accent" href="/spaceship/videos/members" />
          <StatTile
            label="Open incidents"
            value={num(n(V.incidents) + n(X.incidents))}
            hint={n(V.incidents) + n(X.incidents) ? "Need review" : "All clear"}
            icon={TriangleAlert}
            tone={n(V.incidents) + n(X.incidents) ? "warn" : "default"}
            href="/spaceship/incidents"
          />
          <StatTile
            label="Broker accounts"
            value={num(accounts)}
            hint={`Elefin ${num(n(B.elefin))} · XM ${num(n(B.xm))} · CoinSwitch ${num(n(B.coinswitch))}`}
            icon={Building2}
            tone="info"
            href="/spaceship/integrations/brokers"
          />
          <StatTile label="Under your link" value={num(n(B.affiliated))} hint={pct(n(B.affiliated), accounts, "connected accounts")} icon={BadgeCheck} tone="teal" />
          <StatTile label="Combined lots" value={fmt(n(B.lots))} hint={`Net deposit ${usd(n(B.net_deposit))}`} icon={TrendingUp} />
          <StatTile label="Website logins (7 days)" value={num(n(P.logins7))} hint={`${num(n(P.live_sessions))} active sessions`} icon={LogIn} tone="teal" href="/spaceship/activity?q=member.login" />
        </div>

        <section>
          <div className="mb-2.5 flex items-center justify-between gap-3">
            <h2 className="text-[11px] font-semibold uppercase tracking-wider text-muted">Trends</h2>
            <div className="flex rounded-md border border-line bg-white p-0.5">
              {RANGES.map((r) => (
                <Link
                  key={r}
                  href={r === 30 ? "/spaceship" : `/spaceship?range=${r}`}
                  scroll={false}
                  className={`rounded px-2.5 py-1 text-[12px] font-medium ${r === days ? "bg-[#f97316] text-white" : "text-muted hover:text-ink"}`}
                >
                  {r} days
                </Link>
              ))}
            </div>
          </div>
        <div className="grid gap-3 xl:grid-cols-2">
          <Panel title={`New people & logins · last ${days} days`}>
            <div className="h-60">
              <TrendArea
                data={series(dPeople, ["new", "logins"], days)}
                series={[
                  { key: "new", name: "New people", color: "#f97316" },
                  { key: "logins", name: "Website logins", color: "#38bdf8" },
                ]}
                emptyText={`No new people or logins in the last ${days} days.`}
              />
            </div>
          </Panel>
          <Panel title={`5X Traders · last ${days} days`}>
            <div className="h-60">
              <TrendBars
                data={series(dVip, ["started", "verified"], days)}
                series={[
                  { key: "started", name: "Started bot", color: "#64748b" },
                  { key: "verified", name: "Verified", color: "#f97316" },
                ]}
                emptyText={`No 5X Traders activity in the last ${days} days.`}
              />
            </div>
          </Panel>
          <Panel title={`Video deliveries · last ${days} days`}>
            <div className="h-60">
              <TrendBars
                data={series(dVideos, ["sent", "failed"], days)}
                series={[
                  { key: "sent", name: "Sent", color: "#38bdf8" },
                  { key: "failed", name: "Failed", color: "#ef4444" },
                ]}
                emptyText={`No videos sent in the last ${days} days.`}
              />
            </div>
          </Panel>
          <Panel title={`Broker checks · last ${days} days`}>
            <div className="h-60">
              <TrendBars
                stacked
                data={series(dChecks, ["passed", "failed", "error"], days)}
                series={[
                  { key: "passed", name: "Passed", color: "#22c55e" },
                  { key: "failed", name: "Not eligible / not found", color: "#f59e0b" },
                  { key: "error", name: "Error", color: "#ef4444" },
                ]}
                emptyText={`No broker checks in the last ${days} days.`}
              />
            </div>
          </Panel>
        </div>

        </section>

        <div className="grid gap-3 xl:grid-cols-[1.2fr_0.8fr]">
          <Panel title="Recent activity" right={<Link href="/spaceship/activity" className="inline-flex items-center gap-1 text-[12px] font-medium text-[#f97316]">All <ArrowRight className="size-3.5" /></Link>}>
            <ul className="-my-2 divide-y divide-line">
              {activity.map((a) => (
                <li key={a.id} className="flex items-start justify-between gap-4 py-2.5 text-sm">
                  <div className="min-w-0">
                    <div className="truncate font-medium">{a.summary || a.action}</div>
                    <div className="text-xs text-muted">
                      {SOURCES[a.source] ?? a.source} · {a.actor_type === "admin" ? `by ${a.actor_id}` : a.actor_type}
                      {a.person_id && (
                        <>
                          {" · "}
                          <Link href={`/spaceship/people/${a.person_id}`} className="underline">person #{a.person_id}</Link>
                        </>
                      )}
                    </div>
                  </div>
                  <span className="shrink-0 text-xs text-muted">{ago(a.created_at)}</span>
                </li>
              ))}
              {activity.length === 0 && <li className="py-4 text-sm text-muted">Nothing yet.</li>}
            </ul>
          </Panel>
          <Panel title="Open incidents" right={<Link href="/spaceship/incidents" className="inline-flex items-center gap-1 text-[12px] font-medium text-[#f97316]">All <ArrowRight className="size-3.5" /></Link>}>
            <ul className="-my-2 divide-y divide-line">
              {incidents.map((i) => (
                <li key={i.id} className="py-2.5 text-sm">
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-medium">{INCIDENT_TYPES[i.type as keyof typeof INCIDENT_TYPES]?.label ?? i.type}</span>
                    <StatusPill status={i.severity} />
                  </div>
                  <div className="truncate text-xs text-muted">
                    {SOURCES[i.source]} · {i.reason || "–"} · ×{i.occurrences} · {ago(i.last_seen_at)}
                  </div>
                </li>
              ))}
              {incidents.length === 0 && <li className="py-4 text-sm text-muted">No open incidents. All clear.</li>}
            </ul>
          </Panel>
        </div>
      </div>
    </AdminPage>
  );
}
