// Cashback worker: credits Elefin fee cashback to members' wallets.
//
//   npm run cashback:worker                 run forever (pm2: yash-cashback-worker)
//   node scripts/cashback-worker.mjs --once run one cycle and exit
//   node scripts/cashback-worker.mjs --dry --email=a@b.com [--from=2026-11-01] [--verbose]
//        compute what would be credited for one Elefin email and write nothing (works for emails that
//        haven't joined yet; --from sets the window start for those, default 7 days ago)
//
// Every cycle (pause: cashback.worker_sleep_minutes, default 5) it picks the active participants whose last
// check is older than cashback.check_interval_hours (default 24) or that an admin asked to "Sync now", and for
// each one, one after the other (Elefin allows ~100 requests a minute; we wait 800 ms between requests):
//   1. GET /clients/lookup?email=…           MT5 logins, net profit, deposits (snapshot)
//   2. GET /accounts/{login}/trades?from&to   every page, adding up commission and lots
//   3. in one transaction: cashback = commission × rate, credited to the person's wallet with a ledger row.
//      Rate: the account's custom rate → the highest commission rule the person's lifetime cashback reached →
//      cashback.default_rate. The window is [last check + 1 s, now]; the first window starts when the member
//      joined (never before their Elefin registration). A failed page leaves the window untouched, so it is
//      retried later and nothing is lost or paid twice.
// It writes settings `cashback.worker_heartbeat` every minute (Spaceship → Cashback shows it), logs runs and
// credits to activity_log (source 'cashback') and problems to incidents with Elefin's real response.

import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import mysql from 'mysql2/promise';
import { migrate } from '../lib/schema.mjs';
import { brokerFetchIPv4, fetchErrorMessage } from '../lib/brokerFetch.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
for (const f of ['.env.local', '.env']) if (existsSync(resolve(ROOT, f))) dotenv.config({ path: resolve(ROOT, f), quiet: true });

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, ...v] = a.replace(/^--/, '').split('=');
    return [k, v.length ? v.join('=') : true];
  }),
);
const DRY = !!args.dry;
const ONCE = DRY || !!args.once;
const ONLY_EMAIL = typeof args.email === 'string' ? args.email.trim().toLowerCase() : null;
const VERBOSE = !!args.verbose;

const HEARTBEAT_KEY = 'cashback.worker_heartbeat';
const REQUEST_GAP_MS = 800;
const RETRY_AFTER_FAILURE_MIN = 30;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(`[${new Date().toISOString()}]`, ...a);
const flag = (v) => v === '1' || v === 'true';
const num = (v, d) => (v !== undefined && v !== null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : d);
const round = (n, d = 4) => Math.round(n * 10 ** d) / 10 ** d;
/** Date → "2026-11-28T10:00:00Z" (Elefin) */
const iso = (d) => d.toISOString().replace(/\.\d{3}Z$/, 'Z');
/** Date → "2026-11-28 10:00:00" (DATETIME, UTC) */
const dbTime = (d) => d.toISOString().slice(0, 19).replace('T', ' ');
/** DATETIME string (UTC) or ISO → Date */
const parseTime = (v) => (v ? new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(v) ? v : `${String(v).replace(' ', 'T')}Z`) : null);

/* ------------------------------------------------------------------ database */

const pool = mysql.createPool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER,
  password: process.env.DB_PASS ?? process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  connectionLimit: 2,
  waitForConnections: true,
  enableKeepAlive: true,
  keepAliveInitialDelay: 10_000,
  maxIdle: 2,
  idleTimeout: 10 * 60_000,
  connectTimeout: 10_000,
  dateStrings: true,
  timezone: 'Z',
  decimalNumbers: true,
  supportBigNumbers: true,
  bigNumberStrings: true,
});

// The remote database host sometimes refuses new connections (see lib/db.ts), so connects are retried.
const RETRYABLE = new Set(['ER_ACCESS_DENIED_ERROR', 'ETIMEDOUT', 'ECONNRESET', 'ECONNREFUSED', 'PROTOCOL_CONNECTION_LOST', 'EPIPE']);

async function connect() {
  for (let attempt = 1; ; attempt++) {
    try {
      return await pool.getConnection();
    } catch (e) {
      if (attempt >= 5 || !RETRYABLE.has(e.code)) throw e;
      await sleep(600 * attempt);
    }
  }
}

async function q(sql, params = []) {
  const c = await connect();
  try {
    return (await c.query(sql, params))[0];
  } finally {
    c.release();
  }
}

async function transaction(fn) {
  const c = await connect();
  const tx = { q: async (sql, params = []) => (await c.query(sql, params))[0] };
  try {
    await c.beginTransaction();
    const out = await fn(tx);
    await c.commit();
    return out;
  } catch (e) {
    await c.rollback().catch(() => undefined);
    throw e;
  } finally {
    c.release();
  }
}

async function getSettings() {
  const list = await q("SELECT `key`, `value` FROM settings WHERE `key` LIKE 'cashback.%' OR `key` LIKE 'broker.elefin.%'");
  return Object.fromEntries(list.map((r) => [r.key, r.value ?? '']));
}

const setSetting = (key, value) =>
  q('INSERT INTO settings (`key`, `value`, is_secret, updated_by) VALUES (?, ?, 0, ?) ON DUPLICATE KEY UPDATE `value` = VALUES(`value`), updated_by = VALUES(updated_by)', [
    key,
    value,
    'cashback-worker',
  ]);

async function activity(action, summary, extra = {}) {
  if (DRY) return;
  try {
    await q(
      `INSERT INTO activity_log (source, action, actor_type, actor_id, person_id, target, summary, details) VALUES ('cashback', ?, 'system', 'cashback-worker', ?, ?, ?, ?)`,
      [action, extra.personId ?? null, extra.target ?? null, String(summary).slice(0, 500), extra.details == null ? null : JSON.stringify(extra.details).slice(0, 60_000)],
    );
  } catch (e) {
    console.error('[activity] could not log:', e.message);
  }
}

/** Same rules as lib/log.ts recordIncident: an identical open incident is counted, not duplicated. */
async function incident({ type, severity = 'error', reason, personId = null, details = null }) {
  if (DRY) {
    log(`(dry) incident ${type}: ${reason}`);
    return;
  }
  try {
    const d = details == null ? null : JSON.stringify(details).slice(0, 60_000);
    const why = reason ? String(reason).slice(0, 255) : null;
    const bumped = await q(
      `UPDATE incidents SET occurrences = occurrences + 1, last_seen_at = UTC_TIMESTAMP(), details = COALESCE(?, details)
       WHERE status = 'open' AND source = 'cashback' AND type = ? AND reason <=> ? AND telegram_id IS NULL AND person_id <=> ? ORDER BY id DESC LIMIT 1`,
      [d, type, why, personId],
    );
    if (bumped.affectedRows) return;
    await q(`INSERT INTO incidents (source, type, severity, person_id, reason, details, last_seen_at) VALUES ('cashback', ?, ?, ?, ?, ?, UTC_TIMESTAMP())`, [type, severity, personId, why, d]);
  } catch (e) {
    console.error('[incidents] could not record:', e.message);
  }
}

/* ------------------------------------------------------------------ heartbeat */

const beat = { startedAt: new Date().toISOString(), state: 'starting', cycle: null, lastRun: null, error: null };
let beatWriting = Promise.resolve();

function writeBeat(patch = {}) {
  Object.assign(beat, patch);
  if (DRY) return Promise.resolve();
  beatWriting = beatWriting.then(async () => {
    try {
      await setSetting(HEARTBEAT_KEY, JSON.stringify({ at: new Date().toISOString(), ...beat }));
    } catch (e) {
      console.error('[heartbeat] could not write:', e.message);
    }
  });
  return beatWriting;
}

/* ------------------------------------------------------------------ Elefin */

class ElefinError extends Error {
  constructor(message, api) {
    super(message);
    this.api = api;
  }
}

let lastRequestAt = 0;

/** GET with Bearer auth, at most one request per REQUEST_GAP_MS; waits and retries on HTTP 429. */
async function elefin(s, path) {
  const base = (s['broker.elefin.api_base'] || '').replace(/\/+$/, '');
  const token = s['broker.elefin.api_token'] || '';
  for (let attempt = 1; ; attempt++) {
    const wait = lastRequestAt + REQUEST_GAP_MS - Date.now();
    if (wait > 0) await sleep(wait);
    lastRequestAt = Date.now();
    let res;
    try {
      res = await brokerFetchIPv4(`${base}${path}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, signal: AbortSignal.timeout(30_000) });
    } catch (e) {
      const reason = fetchErrorMessage(e);
      throw new ElefinError(`Could not reach the Elefin API: ${reason}`, { api: 'elefin', method: 'GET', request: path, error: reason });
    }
    if (res.status === 429 && attempt < 5) {
      await sleep((Number(res.headers.get('retry-after')) || 15) * 1000);
      continue;
    }
    const body = await res.json().catch(() => null);
    return { status: res.status, ok: res.ok, body, api: { api: 'elefin', method: 'GET', request: path, status: res.status, response: body } };
  }
}

/** Commission and lots of every trade on these MT5 logins closed in [from, to]. Throws on any failed page. */
async function tradesTotals(s, logins, from, to) {
  let commission = 0;
  let lots = 0;
  let trades = 0;
  let sample = null;
  for (const login of logins) {
    for (let page = 1; ; page++) {
      const r = await elefin(s, `/accounts/${encodeURIComponent(login)}/trades?from=${iso(from)}&to=${iso(to)}&limit=200&page=${page}`);
      const list = r.body?.data?.data;
      if (!r.ok || r.body?.success === false || !Array.isArray(list)) {
        throw new ElefinError(`Trades for MT5 ${login} failed (HTTP ${r.status})${r.body?.message ? `: ${r.body.message}` : ''}`, r.api);
      }
      for (const t of list) {
        if (t.commission) commission += parseFloat(t.commission) || 0;
        if (t.lots) lots += parseFloat(t.lots) || 0;
        trades++;
        sample ??= t;
      }
      const last = Number(r.body.data.meta?.last_page ?? 1);
      if (page >= last) break;
    }
  }
  return { commission: round(commission), lots: round(lots, 2), trades, sample };
}

/* ------------------------------------------------------------------ one participant */

/** Returns { credited: number } or throws. `p` is a cashback_participants row (or a synthetic one in dry runs). */
async function processParticipant(s, rules, defaultRate, p, now) {
  const last = parseTime(p.last_trade_check_at);
  let from;
  if (last) {
    // Elefin's from/to are both inclusive to the second: start one second after the previous window.
    from = new Date(last.getTime() + 1000);
  } else {
    // First window: from joining, never before the Elefin registration.
    const joined = parseTime(p.consent_at) ?? parseTime(p.created_at) ?? now;
    const registered = parseTime(p.registered_at);
    from = registered && registered > joined ? registered : joined;
  }
  const to = now;

  const look = await elefin(s, `/clients/lookup?email=${encodeURIComponent(p.email)}`);
  const client = look.body?.data;
  // 401/403 about the key itself (wrong token, or this server's IP not allowed for it) is our problem, not the member's.
  if (look.status === 401 || (look.status === 403 && /api key|token|not allowed|unauthori[sz]ed|unauthenticated/i.test(look.body?.message ?? ''))) {
    const err = new ElefinError(`The Elefin API refused the request (HTTP ${look.status})${look.body?.message ? `: ${look.body.message}` : ''}`, look.api);
    err.fatal = true; // same for every account: stop this cycle instead of failing each one
    throw err;
  }
  if (look.status === 404 || look.status === 403 || look.body?.success === false || (look.ok && !client)) {
    const err = new ElefinError(`${p.email} wasn’t found under the partner link`, look.api);
    err.kind = 'not_affiliated';
    throw err;
  }
  if (!look.ok) throw new ElefinError(`Elefin lookup failed (HTTP ${look.status})`, look.api);
  if (!client.affiliated) {
    const err = new ElefinError(`${p.email} is no longer under the partner link`, look.api);
    err.kind = 'not_affiliated';
    throw err;
  }

  const items = client.accounts?.items ?? [];
  const logins = items.length ? items.map((a) => String(a.login)) : (client.accounts?.logins ?? []).map(String);
  const netProfit = items.reduce((a, x) => a + (x.net_profit != null ? parseFloat(x.net_profit) || 0 : 0), 0);
  const totals = from < to && logins.length ? await tradesTotals(s, logins, from, to) : { commission: 0, lots: 0, trades: 0, sample: null };

  if (DRY) {
    const lifetime = p.person_id ? Number((await q("SELECT COALESCE(SUM(amount), 0) AS v FROM cashback_transactions WHERE person_id = ? AND type IN ('add', 'audit')", [p.person_id]))[0].v) : 0;
    const tier = rules.find((r) => lifetime >= Number(r.threshold));
    const rate = p.rate_override != null ? Number(p.rate_override) : tier ? Number(tier.percentage) : defaultRate;
    log(`(dry) ${p.email}: window ${iso(from)} → ${iso(to)}, logins ${logins.join(', ') || 'none'}`);
    log(`(dry)   ${totals.trades} trades, ${totals.lots} lots, commission $${totals.commission} × ${rate}% = $${round((totals.commission * rate) / 100)} cashback (lifetime so far $${round(lifetime, 2)})`);
    if (VERBOSE && totals.sample) log('(dry)   first trade:', JSON.stringify(totals.sample));
    return { credited: 0 };
  }

  return transaction(async (tx) => {
    const [locked] = await tx.q('SELECT last_trade_check_at, status FROM cashback_participants WHERE id = ? FOR UPDATE', [p.id]);
    // Another run (or a second worker) already credited this window, or an admin paused the account meanwhile.
    if (!locked || (locked.last_trade_check_at ?? null) !== (p.last_trade_check_at ?? null) || locked.status !== 'active') return { credited: 0, skipped: true };

    // Tier from lifetime trading cashback plus corrections, across all the person's accounts (referral bonuses don't count).
    const [{ v: lifetime }] = await tx.q("SELECT COALESCE(SUM(amount), 0) AS v FROM cashback_transactions WHERE person_id = ? AND type IN ('add', 'audit')", [p.person_id]);
    const tier = rules.find((r) => Number(lifetime) >= Number(r.threshold));
    const rate = p.rate_override != null ? Number(p.rate_override) : tier ? Number(tier.percentage) : defaultRate;
    const cashback = round((totals.commission * rate) / 100);

    await tx.q(
      `UPDATE cashback_participants SET eligible_lots = eligible_lots + ?, commission_total = commission_total + ?, cashback_total = cashback_total + ?,
         last_trade_check_at = ?, applied_rate = ?, logins = ?, net_profit = ?, lots = ?, deposits = ?, withdrawals = ?, net_deposit = ?,
         name = COALESCE(?, name), client_id = COALESCE(?, client_id), registered_at = COALESCE(registered_at, ?),
         force_check = 0, next_check_at = NULL, last_error = NULL, last_error_at = NULL
       WHERE id = ?`,
      [
        totals.lots,
        totals.commission,
        cashback,
        dbTime(to),
        rate,
        JSON.stringify(logins),
        round(netProfit, 2),
        client.trading?.lots ?? null,
        client.funding?.deposits ?? null,
        client.funding?.withdrawals ?? null,
        client.funding?.net_deposit ?? null,
        client.name ?? null,
        client.client_id ?? null,
        client.registered_at ? dbTime(new Date(client.registered_at)) : null,
        p.id,
      ],
    );
    if (cashback !== 0 || totals.lots > 0) {
      await tx.q(
        `INSERT INTO cashback_transactions (person_id, participant_id, type, amount, commission, lots, rate, window_from, window_to, created_by)
         VALUES (?, ?, 'add', ?, ?, ?, ?, ?, ?, 'worker')`,
        [p.person_id, p.id, cashback, totals.commission, totals.lots, rate, dbTime(from), dbTime(to)],
      );
      await tx.q('INSERT IGNORE INTO cashback_wallets (person_id) VALUES (?)', [p.person_id]);
      await tx.q('UPDATE cashback_wallets SET balance = balance + ?, earned_total = earned_total + ? WHERE person_id = ?', [cashback, cashback, p.person_id]);
    }
    return { credited: cashback, lots: totals.lots, rate };
  });
}

/* ------------------------------------------------------------------ one cycle */

async function cycle() {
  const s = await getSettings();
  if (!DRY && (!flag(s['cashback.enabled'] ?? '1') || !flag(s['cashback.worker_enabled'] ?? '1'))) {
    await writeBeat({ state: 'paused', cycle: null, error: null });
    return;
  }
  if (!s['broker.elefin.api_base'] || !s['broker.elefin.api_token']) {
    const error = 'The Elefin API base URL or token isn’t set (Spaceship → Settings → Brokers)';
    await writeBeat({ state: 'error', cycle: null, error });
    await incident({ type: 'cashback_worker_error', reason: error });
    return;
  }
  const intervalHours = Math.max(1, num(s['cashback.check_interval_hours'], 24));
  const defaultRate = Math.min(100, Math.max(0, num(s['cashback.default_rate'], 50)));
  const rules = await q('SELECT threshold, percentage FROM cashback_rules ORDER BY threshold DESC');

  let due;
  if (DRY) {
    if (!ONLY_EMAIL) throw new Error('--dry needs --email=<elefin email>');
    const [joined] = await q('SELECT * FROM cashback_participants WHERE email = ?', [ONLY_EMAIL]);
    if (joined) due = [joined];
    else {
      const [acc] = await q("SELECT person_id FROM broker_accounts WHERE broker = 'elefin' AND account_ref = ?", [ONLY_EMAIL]);
      const from = typeof args.from === 'string' ? new Date(`${args.from}T00:00:00Z`) : new Date(Date.now() - 7 * 86_400_000);
      due = [{ id: null, person_id: acc?.person_id ?? null, email: ONLY_EMAIL, last_trade_check_at: null, consent_at: dbTime(from), registered_at: null, rate_override: null }];
      log(`(dry) ${ONLY_EMAIL} hasn’t joined cashback; using a window from ${iso(from)}`);
    }
  } else {
    due = await q(
      `SELECT * FROM cashback_participants
       WHERE status = 'active' ${ONLY_EMAIL ? 'AND email = ?' : ''}
         AND (force_check = 1 OR ((next_check_at IS NULL OR next_check_at <= UTC_TIMESTAMP())
              AND (last_trade_check_at IS NULL OR last_trade_check_at <= UTC_TIMESTAMP() - INTERVAL ? HOUR)))
       ORDER BY force_check DESC, last_trade_check_at IS NOT NULL, last_trade_check_at, id
       LIMIT 1000`,
      ONLY_EMAIL ? [ONLY_EMAIL, intervalHours] : [intervalHours],
    );
  }
  const [{ n: active }] = DRY ? [{ n: due.length }] : await q("SELECT COUNT(*) AS n FROM cashback_participants WHERE status = 'active'");

  const run = { startedAt: new Date().toISOString(), finishedAt: null, checked: 0, credited: 0, amount: 0, failed: 0, skipped: Number(active) - due.length, error: null };
  await writeBeat({ state: 'running', cycle: { startedAt: run.startedAt, done: 0, total: due.length }, error: null });
  if (due.length) log(`Checking ${due.length} account(s); ${run.skipped} checked within ${intervalHours} h.`);

  let lastBeat = Date.now();
  for (const p of due) {
    if (stopping) break;
    const now = new Date(Math.floor(Date.now() / 1000) * 1000);
    try {
      const r = await processParticipant(s, rules, defaultRate, p, now);
      if (r.skipped) {
        run.skipped++;
      } else {
        run.checked++;
        if (r.credited > 0) {
          run.credited++;
          run.amount = round(run.amount + r.credited);
          log(`${p.email}: credited $${r.credited} (${r.lots} lots at ${r.rate}%)`);
          await activity('cashback.credited', `Credited $${r.credited.toFixed(2)} cashback from ${r.lots} lots at ${r.rate}% (${p.email})`, {
            personId: p.person_id,
            target: `cashback_participant:${p.id}`,
            details: { amount: r.credited, lots: r.lots, rate: r.rate },
          });
        }
      }
    } catch (err) {
      const reason = String(err.message || err).slice(0, 255);
      if (err.fatal) {
        log(reason);
        run.error = reason;
        await incident({ type: 'cashback_worker_error', reason: reason.slice(0, 200), details: err.api ?? { error: err.message } });
        break;
      }
      run.failed++;
      log(`${p.email}: ${reason}`);
      if (VERBOSE && err.api) log('  Elefin:', JSON.stringify(err.api).slice(0, 1500));
      if (!DRY && p.id) {
        await q('UPDATE cashback_participants SET last_error = ?, last_error_at = UTC_TIMESTAMP(), next_check_at = UTC_TIMESTAMP() + INTERVAL ? MINUTE, force_check = 0 WHERE id = ?', [
          reason,
          err.kind === 'not_affiliated' ? 12 * 60 : RETRY_AFTER_FAILURE_MIN,
          p.id,
        ]).catch((e) => console.error('could not save the error:', e.message));
      }
      await incident({
        type: err.kind === 'not_affiliated' ? 'not_affiliated' : 'cashback_sync_failed',
        severity: err.kind === 'not_affiliated' ? 'info' : 'error',
        reason: err.kind === 'not_affiliated' ? reason : `Couldn’t sync ${p.email}`,
        personId: p.person_id,
        details: { email: p.email, participantId: p.id, ...(err.api ?? { error: err.message }) },
      });
    }
    beat.cycle.done++;
    if (Date.now() - lastBeat > 30_000) {
      lastBeat = Date.now();
      await writeBeat();
    }
  }

  run.finishedAt = new Date().toISOString();
  await writeBeat({ state: run.error ? 'error' : 'idle', cycle: null, lastRun: run, error: run.error });
  if (run.checked || run.failed || run.error) {
    const summary = run.error
      ? `Stopped: ${run.error}`
      : `Checked ${run.checked} account(s), credited $${run.amount.toFixed(2)} to ${run.credited}${run.failed ? `, ${run.failed} failed` : ''}`;
    log(summary);
    await activity('cashback.worker_run', summary, { target: 'cashback_worker', details: run });
  }
}

/* ------------------------------------------------------------------ main loop */

let stopping = false;
let wake = null;

async function shutdown(signal) {
  if (stopping) return;
  stopping = true;
  log(`${signal}: stopping`);
  wake?.();
  await writeBeat({ state: 'stopped', cycle: null });
  await pool.end().catch(() => undefined);
  process.exit(0);
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

/** Sleeps `minutes`, writing the heartbeat every minute; wakes early for Spaceship "Run now" / "Sync now". */
async function idle(minutes, runRequestedAt) {
  const until = Date.now() + minutes * 60_000;
  while (!stopping && Date.now() < until) {
    await new Promise((r) => {
      wake = r;
      setTimeout(r, Math.min(60_000, until - Date.now()));
    });
    if (stopping) return;
    await writeBeat();
    try {
      const [row] = await q("SELECT `value` FROM settings WHERE `key` = 'cashback.run_requested_at'");
      const [{ n }] = await q("SELECT COUNT(*) AS n FROM cashback_participants WHERE force_check = 1 AND status = 'active'");
      if ((row?.value ?? '') !== runRequestedAt || Number(n) > 0) return;
    } catch (e) {
      console.error('[idle] check failed:', e.message);
    }
  }
}

async function main() {
  const changes = await migrate(async (sql, params) => (await q(sql, params)));
  if (changes.length) log(`Database updated: ${changes.join(', ')}`);
  log(DRY ? 'Cashback worker: dry run (nothing is written).' : 'Cashback worker started.');
  await writeBeat({ state: 'idle' });

  for (;;) {
    const [req] = await q("SELECT `value` FROM settings WHERE `key` = 'cashback.run_requested_at'").catch(() => [null]);
    const runRequestedAt = req?.value ?? '';
    try {
      await cycle();
    } catch (err) {
      console.error('Cycle failed:', err);
      await writeBeat({ state: 'error', cycle: null, error: String(err.message || err).slice(0, 300) });
      await incident({ type: 'cashback_worker_error', reason: String(err.message || err).slice(0, 200), details: { error: String(err.stack || err).slice(0, 4000) } });
      if (ONCE) process.exitCode = 1;
    }
    if (ONCE || stopping) break;
    const s = await getSettings().catch(() => ({}));
    await idle(Math.max(1, num(s['cashback.worker_sleep_minutes'], 5)), runRequestedAt);
  }
  if (!DRY) await writeBeat({ state: 'stopped', cycle: null });
  await beatWriting;
  await pool.end();
}

main().catch(async (err) => {
  console.error('Fatal:', err);
  await pool.end().catch(() => undefined);
  process.exit(1);
});
