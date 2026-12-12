import mysql from 'mysql2/promise';
import { env } from './env.js';
import { migrate } from '../../lib/schema.mjs';

/*
 * One small MySQL pool for the bot process, on the SAME database as the website.
 *
 * Dates come back as strings in UTC ("2026-11-27 10:30:00"); write times with UTC_TIMESTAMP().
 * BIGINTs (Telegram IDs, person IDs) come back as strings: compare with String().
 *
 * The remote database host randomly refuses NEW connections ("Access denied" with the right password,
 * or a connect timeout) and blocks the IP for a few minutes after a burst. Established connections are
 * fine. So: few connections, kept alive for a long time, opened one at a time, and a failed connect is
 * retried a few times before giving up.
 */

let pool = null;

function getPool() {
  if (!pool) {
    pool = mysql.createPool({
      ...env.db,
      waitForConnections: true,
      connectionLimit: 3,
      maxIdle: 3,
      idleTimeout: 10 * 60_000,
      enableKeepAlive: true,
      keepAliveInitialDelay: 10_000,
      connectTimeout: 10_000,
      dateStrings: true,
      timezone: 'Z',
      decimalNumbers: true,
      supportBigNumbers: true,
      bigNumberStrings: true,
      charset: 'utf8mb4',
    });
  }
  return pool;
}

const CONNECT_RETRYABLE = new Set(['ER_ACCESS_DENIED_ERROR', 'ETIMEDOUT', 'ECONNRESET', 'ECONNREFUSED', 'PROTOCOL_CONNECTION_LOST', 'ER_CON_COUNT_ERROR']);
const QUERY_RETRYABLE = new Set(['ECONNRESET', 'PROTOCOL_CONNECTION_LOST', 'EPIPE', 'ETIMEDOUT', 'ECONNREFUSED']);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Opening new connections is serialized: only one connect attempt is in flight at a time.
let connectGate = Promise.resolve();

async function connectWithRetry() {
  const p = getPool();
  // An idle pooled connection is handed out without a new connect: no need to queue behind the gate.
  if ((p.pool?._freeConnections?.length ?? 0) > 0) return p.getConnection();

  const prev = connectGate;
  let open;
  connectGate = new Promise((r) => (open = r));
  await prev.catch(() => {});
  try {
    for (let attempt = 1; ; attempt++) {
      try {
        return await p.getConnection();
      } catch (err) {
        if (attempt >= 5 || !CONNECT_RETRYABLE.has(err.code)) throw err;
        await sleep(500 * attempt);
      }
    }
  } finally {
    open();
  }
}

async function runQuery(sql, params) {
  const conn = await connectWithRetry();
  try {
    const [result] = await conn.query(sql, params);
    return result;
  } finally {
    conn.release();
  }
}

/** Runs a statement, retrying once if the pool handed out a connection the server had already closed. */
export async function query(sql, params = []) {
  try {
    return await runQuery(sql, params);
  } catch (err) {
    if (!QUERY_RETRYABLE.has(err.code)) throw err;
    return runQuery(sql, params);
  }
}

/** SELECT → rows. */
export const rows = (sql, params = []) => query(sql, params);

/** First row of a SELECT, or null. */
export async function one(sql, params = []) {
  const r = await query(sql, params);
  return r[0] ?? null;
}

/** INSERT / UPDATE / DELETE → { affectedRows, insertId }. */
export const exec = (sql, params = []) => query(sql, params);

/** Creates missing tables/columns/indexes and seed rows (website/lib/schema.mjs). Safe to run any time. */
export async function migrateDb() {
  return migrate((sql, params) => query(sql, params ?? []));
}

/** Turns a JSON column into a value, or `fallback` when empty or invalid. */
export function parseJson(v, fallback) {
  if (v == null || v === '') return fallback;
  if (typeof v !== 'string') return v;
  try {
    return JSON.parse(v);
  } catch {
    return fallback;
  }
}

/** JS Date / ISO string → 'YYYY-MM-DD HH:MM:SS' (UTC) for DATETIME columns. */
export function sqlDate(d) {
  if (!d) return null;
  const t = d instanceof Date ? d : new Date(String(d).includes('T') || String(d).endsWith('Z') ? d : `${String(d).replace(' ', 'T')}Z`);
  return Number.isFinite(t.getTime()) ? t.toISOString().slice(0, 19).replace('T', ' ') : null;
}

/** DATETIME string (UTC) → epoch ms, or NaN. */
export const fromSqlDate = (s) => (s ? Date.parse(String(s).includes('T') ? s : `${String(s).replace(' ', 'T')}Z`) : NaN);

export async function closeDb() {
  if (pool) {
    const p = pool;
    pool = null;
    await p.end().catch(() => {});
  }
}
