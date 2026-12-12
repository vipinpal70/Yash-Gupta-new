import "server-only";
import { exec, rows } from "../db";
import { fetchAllClients, type ElefinClient } from "../brokers/elefin";
import { getSettings } from "../settings";

/*
 * Inactivity cleanup (ported from the old /api/admin/members/inactive + elefinSync.js).
 *   Elefin: download the full partner client list into `elefin_clients` (one `sync_runs` row per run),
 *           then list members whose client has no trade in the last N days.
 *   XM:     ask the XM API for the trades of every XM member (xmActivity in lib/brokers/xm.ts).
 * "Members" = people currently in the Discord server or the Telegram channel who joined through the
 * bot with that broker (the member row carries broker_account_id), one row per broker account.
 */

export type InactiveMember = {
  key: string;
  broker_account_id: string;
  person_id: string | null;
  account_ref: string;
  external_client_id: string | null;
  telegram_id: string | null;
  telegram_username: string | null;
  full_name: string | null;
  telegram_first_name: string | null;
  telegram_last_name: string | null;
  discord_user_id: string | null;
  discord_username: string | null;
  in_discord: boolean;
  in_channel: boolean;
  lots: number | null;
  trades: number | null;
  balance: number | null;
  deposits: number | null;
  last_trade_at: string | null;
  missing: boolean;
  balance_ok: boolean | null;
};

type MemberBase = Omit<InactiveMember, "key" | "missing" | "balance_ok" | "lots" | "trades" | "balance" | "deposits" | "last_trade_at" | "in_discord" | "in_channel"> & {
  in_discord: number | string;
  in_channel: number | string;
};

/** People in either place who joined with `broker`, one row per broker account. */
function membersOf(broker: "elefin" | "xm") {
  return {
    sql: `
      SELECT m.broker_account_id, MAX(m.person_id) AS person_id, MAX(m.discord_user_id) AS discord_user_id, MAX(m.discord_username) AS discord_username,
             MAX(m.in_discord) AS in_discord, MAX(m.in_channel) AS in_channel
      FROM (
        SELECT broker_account_id, person_id, discord_user_id, username AS discord_username, 1 AS in_discord, 0 AS in_channel
        FROM discord_members WHERE status = 'member' AND broker_account_id IS NOT NULL
        UNION ALL
        SELECT broker_account_id, person_id, NULL, NULL, 0, 1
        FROM channel_members WHERE status = 'member' AND broker_account_id IS NOT NULL AND channel_id = ?
      ) m
      JOIN broker_accounts bx ON bx.id = m.broker_account_id AND bx.broker = '${broker}'
      GROUP BY m.broker_account_id`,
  };
}

const PERSON_COLS = `ba.account_ref, ba.external_client_id, COALESCE(mm.person_id, ba.person_id) AS person_id,
  p.telegram_id, p.telegram_username, p.full_name, p.telegram_first_name, p.telegram_last_name`;

/* ---------------------------------------------------------------- Elefin sync */

const toDt = (v: string | null | undefined) => {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 19).replace("T", " ");
};
const numOrNull = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));

function clientRow(c: ElefinClient, syncedAt: string) {
  return [
    c.client_id,
    c.email ? c.email.toLowerCase() : null,
    c.name ?? null,
    c.country ?? null,
    c.status ?? null,
    toDt(c.registered_at),
    numOrNull(c.funding?.deposits),
    numOrNull(c.funding?.net_deposit),
    numOrNull(c.accounts?.balance),
    numOrNull(c.accounts?.equity),
    numOrNull(c.trading?.lots),
    numOrNull(c.trading?.trades),
    toDt(c.trading?.last_trade_at),
    toDt(c.funding?.last_deposit_at ?? null),
    c.funding?.is_funded ? 1 : 0,
    JSON.stringify(c).slice(0, 200_000),
    syncedAt,
  ];
}

const COLUMNS = "client_id, email, name, country, status, registered_at, deposits, net_deposit, balance, equity, lots, trades, last_trade_at, last_deposit_at, is_funded, data, synced_at";
const UPDATE = COLUMNS.split(", ")
  .filter((c) => c !== "client_id")
  .map((c) => `${c} = VALUES(${c})`)
  .join(", ");

export type SyncResult = { runId: string; startedAt: string; count: number; durationMs: number };

const g = globalThis as unknown as { __vipElefinSync?: Promise<SyncResult> | null };

/**
 * Copies the whole Elefin client list into elefin_clients. Clients missing from the download keep their
 * old synced_at, which is how members who left the partner link are spotted. One sync at a time per
 * server process: a caller arriving mid-sync shares its result.
 */
export function syncElefinClients(by: string, onPage?: (page: number, lastPage: number) => void): Promise<SyncResult> {
  if (g.__vipElefinSync) return g.__vipElefinSync;
  const run = (async () => {
    // Whole seconds, so it compares cleanly with the DATETIME column.
    const startedAt = new Date(Math.floor(Date.now() / 1000) * 1000).toISOString().slice(0, 19).replace("T", " ");
    const t0 = Date.now();
    const r = await exec("INSERT INTO sync_runs (kind, source, status, started_by) VALUES ('elefin_clients', 'spaceship', 'running', ?)", [by]);
    const runId = String(r.insertId);
    try {
      const settings = await getSettings("broker.elefin.");
      const clients = await fetchAllClients({ onPage }, settings);
      for (let i = 0; i < clients.length; i += 200) {
        const batch = clients.slice(i, i + 200).map((c) => clientRow(c, startedAt));
        await exec(`INSERT INTO elefin_clients (${COLUMNS}) VALUES ? ON DUPLICATE KEY UPDATE ${UPDATE}`, [batch]);
      }
      await exec("UPDATE sync_runs SET status = 'ok', items = ?, finished_at = UTC_TIMESTAMP() WHERE id = ?", [clients.length, runId]);
      return { runId, startedAt, count: clients.length, durationMs: Date.now() - t0 };
    } catch (e) {
      await exec("UPDATE sync_runs SET status = 'failed', error = ?, finished_at = UTC_TIMESTAMP() WHERE id = ?", [String((e as Error).message).slice(0, 1000), runId]).catch(() => {});
      throw e;
    }
  })();
  g.__vipElefinSync = run.finally(() => {
    g.__vipElefinSync = null;
  });
  return g.__vipElefinSync;
}

/**
 * Elefin members with no trade in the last `days` days (never traded counts too), based on the sync
 * that started at `syncedAt`. With `includeMissing`, also people whose client wasn't in that sync.
 */
export async function findInactiveElefin(channelId: string, days: number, syncedAt: string, includeMissing: boolean) {
  const m = membersOf("elefin");
  const list = await rows<MemberBase & { lots: number | null; trades: number | null; balance: number | null; deposits: number | null; last_trade_at: string | null; missing: number | string }>(
    `SELECT mm.broker_account_id, mm.discord_user_id, mm.discord_username, mm.in_discord, mm.in_channel, ${PERSON_COLS},
            c.lots, c.trades, c.balance, c.deposits, c.last_trade_at,
            (c.client_id IS NULL OR c.synced_at < ?) AS missing
     FROM (${m.sql}) mm
     JOIN broker_accounts ba ON ba.id = mm.broker_account_id
     LEFT JOIN people p ON p.id = COALESCE(mm.person_id, ba.person_id)
     LEFT JOIN elefin_clients c ON c.client_id = (
       SELECT x.client_id FROM elefin_clients x
       WHERE (ba.external_client_id IS NOT NULL AND x.client_id = CAST(ba.external_client_id AS SIGNED))
          OR (ba.external_client_id IS NULL AND x.email = ba.account_ref)
       ORDER BY x.synced_at DESC LIMIT 1
     )
     WHERE (c.synced_at >= ? AND (c.last_trade_at IS NULL OR c.last_trade_at < UTC_TIMESTAMP() - INTERVAL ? DAY))
        OR (? AND (c.client_id IS NULL OR c.synced_at < ?))
     ORDER BY missing DESC, c.last_trade_at IS NULL DESC, c.last_trade_at ASC`,
    [channelId, syncedAt, syncedAt, days, includeMissing ? 1 : 0, syncedAt],
  );
  return list.map<InactiveMember>((r) => ({
    ...r,
    key: `elefin:${r.broker_account_id}`,
    in_discord: !!Number(r.in_discord),
    in_channel: !!Number(r.in_channel),
    missing: !!Number(r.missing),
    balance_ok: null,
  }));
}

/** How many Elefin / XM members are in either place right now (the "out of N checked" number). */
export async function countMembers(broker: "elefin" | "xm", channelId: string) {
  const m = membersOf(broker);
  const r = await rows<{ n: number }>(`SELECT COUNT(*) AS n FROM (${m.sql}) mm`, [channelId]);
  return Number(r[0]?.n ?? 0);
}

/** XM members in either place (activity comes from the XM API). */
export async function listXmMembers(channelId: string) {
  const m = membersOf("xm");
  const list = await rows<MemberBase>(
    `SELECT mm.broker_account_id, mm.discord_user_id, mm.discord_username, mm.in_discord, mm.in_channel, ${PERSON_COLS}
     FROM (${m.sql}) mm
     JOIN broker_accounts ba ON ba.id = mm.broker_account_id
     LEFT JOIN people p ON p.id = COALESCE(mm.person_id, ba.person_id)`,
    [channelId],
  );
  return list.map((r) => ({ ...r, in_discord: !!Number(r.in_discord), in_channel: !!Number(r.in_channel) }));
}

export async function startXmRun(by: string) {
  const r = await exec("INSERT INTO sync_runs (kind, source, status, started_by) VALUES ('xm_activity', 'spaceship', 'running', ?)", [by]);
  return String(r.insertId);
}
export async function finishRun(id: string, ok: boolean, items: number | null, error?: string) {
  await exec("UPDATE sync_runs SET status = ?, items = ?, error = ?, finished_at = UTC_TIMESTAMP() WHERE id = ?", [ok ? "ok" : "failed", items, error?.slice(0, 1000) ?? null, id]).catch(() => {});
}
