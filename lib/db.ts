import "server-only";
import iconv from "iconv-lite";
import mysql, { type Pool, type PoolConnection, type ResultSetHeader, type RowDataPacket } from "mysql2/promise";
import { migrate } from "./schema.mjs";

// mysql2 decodes text with iconv-lite, which loads its encoding tables lazily. Under the dev bundler
// that lazy load can race on the first concurrent requests ("Encoding not recognized: 'undefined'"),
// so load them once, up front.
iconv.encodingExists("utf8");

/*
 * One MySQL pool per server process (in dev, Next reloads modules, so it lives on globalThis).
 * The schema in lib/schema.mjs is applied once per process before the first query, so a fresh
 * database works without running `npm run db:migrate` first.
 *
 * Dates come back as strings ("2026-11-27 10:30:00", UTC). Use lib/format.ts to show them.
 */

const g = globalThis as unknown as { __ygPool?: Pool; __ygSchema?: Promise<void> };

function createPool(): Pool {
  return mysql.createPool({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASS,
    database: process.env.DB_NAME,
    waitForConnections: true,
    connectionLimit: 5,
    // Opening connections to the remote server is unreliable (see withConnection), so keep the ones we
    // have alive and idle for a long time instead of reconnecting often.
    enableKeepAlive: true,
    keepAliveInitialDelay: 10_000,
    maxIdle: 5,
    idleTimeout: 10 * 60_000,
    connectTimeout: 10_000,
    dateStrings: true,
    timezone: "Z",
    decimalNumbers: true,
    supportBigNumbers: true,
    bigNumberStrings: true,
  });
}

export const db: Pool = g.__ygPool ?? (g.__ygPool = createPool());

/*
 * The remote database host (seen Nov 2026) randomly rejects about 1 in 3 NEW connections from outside,
 * even one at a time ("Access denied" with the right password, or a connect timeout), and blocks the
 * IP for a few minutes after a burst. Established connections work fine. So:
 *   - reuse an idle pooled connection whenever there is one;
 *   - open new connections one at a time;
 *   - retry a failed connect a few times before giving up.
 * When the app runs on the same server as the database (localhost), none of this triggers.
 */
const gate = globalThis as unknown as { __ygConnGate?: Promise<unknown> };
type CorePool = { _freeConnections?: { length: number } };
const CONNECT_RETRYABLE = new Set(["ER_ACCESS_DENIED_ERROR", "ETIMEDOUT", "ECONNRESET", "ECONNREFUSED", "PROTOCOL_CONNECTION_LOST"]);

async function connectWithRetry(): Promise<PoolConnection> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await db.getConnection();
    } catch (e) {
      if (attempt >= 4 || !CONNECT_RETRYABLE.has((e as { code?: string }).code ?? "")) throw e;
      await new Promise((r) => setTimeout(r, 300 * attempt));
    }
  }
}

async function withConnection<T>(fn: (c: PoolConnection) => Promise<T>): Promise<T> {
  const core = (db as unknown as { pool?: CorePool }).pool;
  let conn: PoolConnection;
  if ((core?._freeConnections?.length ?? 0) > 0) {
    conn = await connectWithRetry();
  } else {
    const prev = gate.__ygConnGate ?? Promise.resolve();
    let open!: () => void;
    gate.__ygConnGate = new Promise<void>((r) => (open = r));
    await prev.catch(() => undefined);
    try {
      conn = await connectWithRetry();
    } finally {
      open();
    }
  }
  try {
    return await fn(conn);
  } finally {
    conn.release();
  }
}

const query = <T>(sql: string, params: unknown[]) => withConnection(async (c) => (await c.query(sql, params))[0] as T);

const RETRYABLE = new Set(["ECONNRESET", "PROTOCOL_CONNECTION_LOST", "EPIPE", "ETIMEDOUT", "ECONNREFUSED"]);

/** Runs fn, retrying once if the pool handed out a connection the server had already closed. */
async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (!RETRYABLE.has((e as { code?: string }).code ?? "")) throw e;
    return fn();
  }
}

function ensureSchema() {
  if (!g.__ygSchema) {
    g.__ygSchema = migrate(async (sql: string, params: unknown[]) => withRetry(() => query<unknown>(sql, params)))
      .then(() => undefined)
      .catch((err: unknown) => {
        g.__ygSchema = undefined;
        throw err;
      });
  }
  return g.__ygSchema;
}

/** Runs a SELECT and returns its rows typed as T. */
export async function rows<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  await ensureSchema();
  const r = await withRetry(() => query<RowDataPacket[]>(sql, params));
  return r as unknown as T[];
}

/** First row of a SELECT, or null. */
export async function one<T>(sql: string, params: unknown[] = []): Promise<T | null> {
  const r = await rows<T>(sql, params);
  return r[0] ?? null;
}

/** INSERT / UPDATE / DELETE. Returns affectedRows / insertId. */
export async function exec(sql: string, params: unknown[] = []): Promise<ResultSetHeader> {
  await ensureSchema();
  return withRetry(() => query<ResultSetHeader>(sql, params));
}

/** COUNT(*)-style helper: first column of the first row as a number. */
export async function scalar(sql: string, params: unknown[] = []): Promise<number> {
  const r = await one<Record<string, unknown>>(sql, params);
  return r ? Number(Object.values(r)[0] ?? 0) : 0;
}

/** Query helpers bound to one connection inside transaction(). */
export type Tx = {
  rows<T>(sql: string, params?: unknown[]): Promise<T[]>;
  one<T>(sql: string, params?: unknown[]): Promise<T | null>;
  exec(sql: string, params?: unknown[]): Promise<ResultSetHeader>;
};

/**
 * Runs fn inside BEGIN … COMMIT on one connection (ROLLBACK if it throws). Use for money moves, with
 * SELECT … FOR UPDATE on the rows being changed. Not retried: a failed transaction changed nothing.
 */
export async function transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  await ensureSchema();
  return withConnection(async (c) => {
    const tx: Tx = {
      rows: async <R,>(sql: string, params: unknown[] = []) => (await c.query(sql, params))[0] as unknown as R[],
      one: async <R,>(sql: string, params: unknown[] = []) => (((await c.query(sql, params))[0] as unknown as R[])[0] ?? null),
      exec: async (sql: string, params: unknown[] = []) => (await c.query(sql, params))[0] as ResultSetHeader,
    };
    await c.beginTransaction();
    try {
      const out = await fn(tx);
      await c.commit();
      return out;
    } catch (e) {
      await c.rollback().catch(() => undefined);
      throw e;
    }
  });
}

/** Turns a JSON column into a value, or `fallback` if it's empty or invalid. */
export function parseJson<T>(v: unknown, fallback: T): T {
  if (v == null || v === "") return fallback;
  if (typeof v !== "string") return v as T;
  try {
    return JSON.parse(v) as T;
  } catch {
    return fallback;
  }
}
