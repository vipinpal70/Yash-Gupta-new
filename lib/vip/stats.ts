import "server-only";
import { one, rows, scalar } from "../db";

/*
 * VIP bot overview numbers, ported from the old dashboardRepo / adminRepo.getStats onto the new tables:
 *   started the bot   vip_bot_sessions (one row per Telegram user who used the bot)
 *   checks            verification_checks WHERE product = 'vip'
 *   verified now      product_access WHERE product = 'vip' AND status = 'active'
 *   joins             discord_members / channel_members rows with a person attached (joined through the bot)
 */

const DAY_MS = 86_400_000;

export function dayKeys(days: number) {
  const now = new Date();
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Array.from({ length: days }, (_, i) => new Date(today - (days - 1 - i) * DAY_MS).toISOString().slice(0, 10));
}

type DayRow = { day: string; n: number | string };
const fill = (keys: string[], list: DayRow[]) => {
  const m = new Map(list.map((r) => [String(r.day).slice(0, 10), Number(r.n)]));
  return keys.map((k) => m.get(k) ?? 0);
};
const n = (v: unknown) => Number(v ?? 0);

export async function getVipStats(channelId: string) {
  const [discord, channel, people] = await Promise.all([
    one<Record<string, unknown>>(
      `SELECT SUM(status = 'member') AS active, SUM(status = 'member' AND person_id IS NOT NULL) AS linked,
              SUM(status = 'left') AS left_count, SUM(status = 'kicked') AS kicked, SUM(status = 'banned') AS banned
       FROM discord_members`,
    ),
    one<Record<string, unknown>>(
      `SELECT SUM(status = 'member') AS active, SUM(status = 'member' AND person_id IS NOT NULL) AS linked,
              SUM(status = 'kicked') AS kicked, SUM(status = 'banned') AS banned
       FROM channel_members WHERE channel_id = ?`,
      [channelId],
    ),
    one<Record<string, unknown>>(
      `SELECT (SELECT COUNT(*) FROM vip_bot_sessions) AS started,
              (SELECT COUNT(*) FROM product_access WHERE product = 'vip' AND status = 'active') AS verified,
              (SELECT COUNT(*) FROM product_access WHERE product = 'vip' AND status = 'banned') AS banned,
              (SELECT COUNT(*) FROM incidents WHERE source = 'vip_bot' AND status = 'open') AS incidents`,
    ),
  ]);
  return {
    discord: { active: n(discord?.active), linked: n(discord?.linked), left: n(discord?.left_count), kicked: n(discord?.kicked), banned: n(discord?.banned) },
    channel: { active: n(channel?.active), linked: n(channel?.linked), kicked: n(channel?.kicked), banned: n(channel?.banned) },
    people: { started: n(people?.started), verified: n(people?.verified), banned: n(people?.banned) },
    openIncidents: n(people?.incidents),
  };
}

export const RESULT_LABELS: Record<string, string> = {
  passed: "Passed",
  failed: "Requirements not met",
  not_found: "Not affiliated",
  taken: "Account already linked",
  error: "Error",
};

/** Everything the overview charts need for the last `days` days (UTC). */
export async function getVipActivity(days: number, channelId: string) {
  const keys = dayKeys(days);
  const since = `${keys[0]} 00:00:00`;
  const [started, verified, discordJoins, channelJoins, results, funnel] = await Promise.all([
    rows<DayRow>("SELECT DATE(created_at) AS day, COUNT(*) AS n FROM vip_bot_sessions WHERE created_at >= ? GROUP BY day", [since]),
    rows<DayRow>(
      "SELECT DATE(created_at) AS day, COUNT(DISTINCT telegram_id) AS n FROM verification_checks WHERE product = 'vip' AND result = 'passed' AND created_at >= ? GROUP BY day",
      [since],
    ),
    rows<DayRow>("SELECT DATE(joined_at) AS day, COUNT(*) AS n FROM discord_members WHERE person_id IS NOT NULL AND joined_at >= ? GROUP BY day", [since]),
    rows<DayRow>(
      "SELECT DATE(joined_at) AS day, COUNT(*) AS n FROM channel_members WHERE person_id IS NOT NULL AND channel_id = ? AND joined_at >= ? GROUP BY day",
      [channelId, since],
    ),
    rows<{ result: string; n: number }>("SELECT result, COUNT(*) AS n FROM verification_checks WHERE product = 'vip' AND created_at >= ? GROUP BY result", [since]),
    one<Record<string, unknown>>(
      `SELECT (SELECT COUNT(*) FROM vip_bot_sessions WHERE created_at >= ?) AS started,
              (SELECT COUNT(DISTINCT telegram_id) FROM verification_checks WHERE product = 'vip' AND created_at >= ?) AS checked,
              (SELECT COUNT(DISTINCT telegram_id) FROM verification_checks WHERE product = 'vip' AND result = 'passed' AND created_at >= ?) AS verified,
              (SELECT COUNT(*) FROM discord_members WHERE person_id IS NOT NULL AND joined_at >= ?) AS joined_discord,
              (SELECT COUNT(*) FROM channel_members WHERE person_id IS NOT NULL AND channel_id = ? AND joined_at >= ?) AS joined_channel`,
      [since, since, since, since, channelId, since],
    ),
  ]);
  const byResult = Object.fromEntries(results.map((r) => [r.result, Number(r.n)]));
  return {
    days,
    labels: keys,
    started: fill(keys, started),
    verified: fill(keys, verified),
    discordJoins: fill(keys, discordJoins),
    channelJoins: fill(keys, channelJoins),
    results: Object.entries(RESULT_LABELS).map(([key, label]) => ({ key, label, value: byResult[key] ?? 0 })),
    funnel: [
      { label: "Started the bot", value: n(funnel?.started) },
      { label: "Checked an account", value: n(funnel?.checked) },
      { label: "Verified", value: n(funnel?.verified) },
      { label: "Joined Discord", value: n(funnel?.joined_discord) },
      { label: "Joined the Telegram channel", value: n(funnel?.joined_channel) },
    ],
  };
}

export type BrokerStats = {
  verified: number;
  inDiscord: number;
  inChannel: number;
  checks: number;
  people: number;
  passed: number;
  notAffiliated: number;
  failed: number;
  errors: number;
  passRate: number | null;
  verifiedPerDay: number[];
};

/** Per-broker numbers: verified and in right now, plus the last `days` days of checks. */
export async function getBrokerStats(days: number, channelId: string): Promise<{ labels: string[]; brokers: Record<"elefin" | "xm", BrokerStats> }> {
  const keys = dayKeys(days);
  const since = `${keys[0]} 00:00:00`;
  const [verified, joined, checks, perDay] = await Promise.all([
    rows<{ broker: string; n: number }>("SELECT broker, COUNT(*) AS n FROM product_access WHERE product = 'vip' AND status = 'active' AND broker IS NOT NULL GROUP BY broker"),
    rows<{ broker: string; discord: number; channel: number }>(
      `SELECT ba.broker, SUM(m.src = 'd') AS discord, SUM(m.src = 'c') AS channel FROM (
         SELECT broker_account_id, 'd' AS src FROM discord_members WHERE status = 'member' AND broker_account_id IS NOT NULL
         UNION ALL
         SELECT broker_account_id, 'c' FROM channel_members WHERE status = 'member' AND broker_account_id IS NOT NULL AND channel_id = ?
       ) m JOIN broker_accounts ba ON ba.id = m.broker_account_id GROUP BY ba.broker`,
      [channelId],
    ),
    rows<{ broker: string; checks: number; people: number; passed: number; not_found: number; failed: number; errors: number }>(
      `SELECT broker, COUNT(*) AS checks, COUNT(DISTINCT telegram_id) AS people,
              COUNT(DISTINCT IF(result = 'passed', telegram_id, NULL)) AS passed,
              SUM(result = 'not_found') AS not_found, SUM(result = 'failed') AS failed, SUM(result = 'error') AS errors
       FROM verification_checks WHERE product = 'vip' AND created_at >= ? GROUP BY broker`,
      [since],
    ),
    rows<DayRow & { broker: string }>(
      `SELECT broker, DATE(created_at) AS day, COUNT(DISTINCT telegram_id) AS n
       FROM verification_checks WHERE product = 'vip' AND result = 'passed' AND created_at >= ? GROUP BY broker, day`,
      [since],
    ),
  ]);
  const find = <T extends { broker: string }>(list: T[], id: string) => list.find((r) => r.broker === id);
  const make = (id: "elefin" | "xm"): BrokerStats => {
    const c = find(checks, id);
    const j = find(joined, id);
    const people = n(c?.people);
    const passed = n(c?.passed);
    return {
      verified: n(find(verified, id)?.n),
      inDiscord: n(j?.discord),
      inChannel: n(j?.channel),
      checks: n(c?.checks),
      people,
      passed,
      notAffiliated: n(c?.not_found),
      failed: n(c?.failed),
      errors: n(c?.errors),
      passRate: people ? Math.round((passed / people) * 100) : null,
      verifiedPerDay: fill(keys, perDay.filter((r) => r.broker === id)),
    };
  };
  return { labels: keys, brokers: { elefin: make("elefin"), xm: make("xm") } };
}

export type RecentCheck = {
  id: string;
  person_id: string | null;
  telegram_id: string | null;
  broker: string;
  account_ref: string;
  result: string;
  reason: string | null;
  created_at: string;
  telegram_username: string | null;
  full_name: string | null;
};

export const recentChecks = (limit = 8) =>
  rows<RecentCheck>(
    `SELECT v.id, v.person_id, v.telegram_id, v.broker, v.account_ref, v.result, v.reason, v.created_at, p.telegram_username, p.full_name
     FROM verification_checks v LEFT JOIN people p ON p.id = v.person_id
     WHERE v.product = 'vip' ORDER BY v.id DESC LIMIT ?`,
    [limit],
  );

export const lastElefinSync = () =>
  one<{ id: string; status: string; items: number | null; error: string | null; started_by: string | null; started_at: string; finished_at: string | null }>(
    "SELECT id, status, items, error, started_by, started_at, finished_at FROM sync_runs WHERE kind = 'elefin_clients' ORDER BY id DESC LIMIT 1",
  );

export const countSessions = () => scalar("SELECT COUNT(*) FROM vip_bot_sessions");
