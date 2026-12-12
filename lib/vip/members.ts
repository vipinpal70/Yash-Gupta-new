import "server-only";
import { rows, scalar } from "../db";

/*
 * The VIP Members list: one row per person who came through the VIP bot, i.e. who has a VIP access
 * row (verified, kicked, banned…) or is in the Discord server / Telegram channel through the bot.
 * People who joined Discord or the channel some other way (no person attached) aren't listed.
 *
 * Activity comes from the latest Elefin sync (elefin_clients, refreshed by Inactivity cleanup),
 * otherwise from the broker account's last check (broker_accounts).
 */

export type MemberFilters = { q: string; broker: string; status: string; page: number };

export const STATUS_FILTERS: Record<string, string> = {
  "": "Everyone",
  verified: "Verified",
  in_discord: "In the Discord server",
  not_in_discord: "Not in the Discord server",
  in_channel: "In the Telegram channel",
  not_in_channel: "Not in the Telegram channel",
  removed: "Kicked or banned",
  banned: "Banned",
  unverified: "Need to verify again",
};

export const BROKER_FILTERS: Record<string, string> = { "": "All brokers", elefin: "Elefin", xm: "XM" };

export function parseFilters(sp: Record<string, string | string[] | undefined> | URLSearchParams): MemberFilters {
  const get = (k: string) => {
    const v = sp instanceof URLSearchParams ? sp.get(k) : sp[k];
    return String((Array.isArray(v) ? v[0] : v) ?? "").trim();
  };
  const status = get("status");
  const broker = get("broker");
  return {
    q: get("q").slice(0, 100),
    status: status in STATUS_FILTERS ? status : "",
    broker: broker in BROKER_FILTERS ? broker : "",
    page: Math.max(1, Math.trunc(Number(get("page")) || 1)),
  };
}

export type MemberRow = {
  id: string;
  telegram_id: string | null;
  telegram_username: string | null;
  telegram_first_name: string | null;
  telegram_last_name: string | null;
  full_name: string | null;
  email: string | null;
  phone: string | null;
  phone_verified_at: string | null;
  is_blocked: number;
  access_status: string | null;
  broker: string | null;
  verified_at: string | null;
  revoked_at: string | null;
  revoked_reason: string | null;
  account_ref: string | null;
  external_client_id: string | null;
  discord_user_id: string | null;
  discord_username: string | null;
  discord_name: string | null;
  discord_status: string | null;
  discord_joined_at: string | null;
  discord_reason: string | null;
  channel_status: string | null;
  channel_joined_at: string | null;
  channel_reason: string | null;
  lots: number | null;
  trades: number | null;
  balance: number | null;
  deposits: number | null;
  last_trade_at: string | null;
  activity_from: "sync" | "check" | null;
};

const FROM = `
  FROM people p
  LEFT JOIN product_access a ON a.person_id = p.id AND a.product = 'vip'
  LEFT JOIN broker_accounts ba ON ba.id = a.broker_account_id
  LEFT JOIN discord_members d ON d.discord_user_id = p.discord_user_id
  LEFT JOIN channel_members ch ON ch.telegram_id = p.telegram_id AND ch.channel_id = ?`;

const BASE_WHERE = "(a.id IS NOT NULL OR d.discord_user_id IS NOT NULL OR ch.telegram_id IS NOT NULL)";

const SELECT = `
  SELECT p.id, p.telegram_id, p.telegram_username, p.telegram_first_name, p.telegram_last_name, p.full_name, p.email,
         p.phone, p.phone_verified_at, p.is_blocked,
         a.status AS access_status, COALESCE(a.broker, ba.broker) AS broker, a.verified_at, a.revoked_at, a.revoked_reason,
         ba.account_ref, ba.external_client_id,
         d.discord_user_id, d.username AS discord_username, d.display_name AS discord_name, d.status AS discord_status,
         d.joined_at AS discord_joined_at, d.action_reason AS discord_reason,
         ch.status AS channel_status, ch.joined_at AS channel_joined_at, ch.action_reason AS channel_reason,
         COALESCE(ec.lots, ba.lots) AS lots, COALESCE(ec.trades, ba.trades) AS trades, COALESCE(ec.balance, ba.balance) AS balance,
         COALESCE(ec.deposits, ba.net_deposit) AS deposits,
         IF(ec.client_id IS NOT NULL, ec.last_trade_at, ba.last_trade_at) AS last_trade_at,
         IF(ec.client_id IS NOT NULL, 'sync', IF(ba.last_checked_at IS NOT NULL, 'check', NULL)) AS activity_from
  ${FROM}
  LEFT JOIN elefin_clients ec ON ba.broker = 'elefin' AND ba.external_client_id IS NOT NULL AND ec.client_id = CAST(ba.external_client_id AS SIGNED)`;

const STATUS_SQL: Record<string, string> = {
  verified: "a.status = 'active'",
  in_discord: "d.status = 'member'",
  not_in_discord: "(d.status IS NULL OR d.status <> 'member')",
  in_channel: "ch.status = 'member'",
  not_in_channel: "(ch.status IS NULL OR ch.status <> 'member')",
  removed: "(d.status IN ('kicked', 'banned') OR ch.status IN ('kicked', 'banned') OR a.status IN ('revoked', 'banned'))",
  banned: "(a.status = 'banned' OR d.status = 'banned' OR ch.status = 'banned')",
  unverified: "(a.status IS NULL OR a.status <> 'active')",
};

function where(f: MemberFilters) {
  const w = [BASE_WHERE];
  const params: unknown[] = [];
  if (f.q) {
    const like = `%${f.q}%`;
    w.push(`(CAST(p.telegram_id AS CHAR) = ? OR p.telegram_username LIKE ? OR p.telegram_first_name LIKE ? OR p.telegram_last_name LIKE ?
           OR p.full_name LIKE ? OR p.phone LIKE ? OR p.email LIKE ? OR CAST(p.id AS CHAR) = ?
           OR d.discord_user_id = ? OR d.username LIKE ? OR d.display_name LIKE ? OR ba.account_ref LIKE ? OR ba.external_client_id = ?)`);
    params.push(f.q.replace(/^@/, ""), `%${f.q.replace(/^@/, "")}%`, like, like, like, like, like, f.q, f.q, like, like, like, f.q);
  }
  if (f.broker) {
    w.push("COALESCE(a.broker, ba.broker) = ?");
    params.push(f.broker);
  }
  if (STATUS_SQL[f.status]) w.push(STATUS_SQL[f.status]);
  return { sql: `WHERE ${w.join(" AND ")}`, params };
}

const ORDER = "ORDER BY COALESCE(a.verified_at, d.joined_at, ch.joined_at, p.created_at) DESC, p.id DESC";
export const PAGE_SIZE = 50;

export async function listMembers(f: MemberFilters, channelId: string) {
  const w = where(f);
  const [list, total] = await Promise.all([
    rows<MemberRow>(`${SELECT} ${w.sql} ${ORDER} LIMIT ? OFFSET ?`, [channelId, ...w.params, PAGE_SIZE, (f.page - 1) * PAGE_SIZE]),
    scalar(`SELECT COUNT(*) ${FROM} ${w.sql}`, [channelId, ...w.params]),
  ]);
  return { rows: list, total, pages: Math.max(1, Math.ceil(total / PAGE_SIZE)) };
}

export async function exportMembers(f: MemberFilters, channelId: string) {
  const w = where(f);
  return rows<MemberRow>(`${SELECT} ${w.sql} ${ORDER} LIMIT 50000`, [channelId, ...w.params]);
}

/** Header counts for the Members page. */
export async function memberCounts(channelId: string) {
  const r = await rows<{ verified: number; in_discord: number; in_channel: number; removed: number }>(
    `SELECT SUM(a.status = 'active') AS verified, SUM(d.status = 'member') AS in_discord, SUM(ch.status = 'member') AS in_channel,
            SUM(d.status IN ('kicked', 'banned') OR ch.status IN ('kicked', 'banned') OR a.status IN ('revoked', 'banned')) AS removed
     ${FROM} WHERE ${BASE_WHERE}`,
    [channelId],
  );
  const n = (v: unknown) => Number(v ?? 0);
  return { verified: n(r[0]?.verified), inDiscord: n(r[0]?.in_discord), inChannel: n(r[0]?.in_channel), removed: n(r[0]?.removed) };
}
