import "server-only";
import { parseJson } from "../db";
import { getSetting } from "../settings";

/*
 * scripts/cashback-worker.mjs runs as its own pm2 process (yash-cashback-worker). It writes settings
 * `cashback.worker_heartbeat` every minute:
 *   {"at","startedAt","state":"running|idle|paused|error|stopped","cycle":{"startedAt","done","total"}|null,
 *    "lastRun":{"startedAt","finishedAt","checked","credited","amount","failed","skipped","error"}|null,"error":null}
 */

export const HEARTBEAT_KEY = "cashback.worker_heartbeat";
const STALE_MS = 3 * 60_000;

export type LastRun = { startedAt: string; finishedAt: string; checked: number; credited: number; amount: number; failed: number; skipped: number; error: string | null };
export type WorkerBeat = {
  at: string | null;
  online: boolean;
  startedAt: string | null;
  state: string;
  cycle: { startedAt: string; done: number; total: number } | null;
  lastRun: LastRun | null;
  error: string | null;
};

export async function getWorkerBeat(): Promise<WorkerBeat> {
  const raw = parseJson<Partial<WorkerBeat> | null>(await getSetting(HEARTBEAT_KEY).catch(() => ""), null);
  const t = raw?.at ? Date.parse(raw.at) : NaN;
  const age = Number.isFinite(t) ? Date.now() - t : null;
  return {
    at: Number.isFinite(t) ? new Date(t).toISOString() : null,
    online: age !== null && age < STALE_MS && raw?.state !== "stopped",
    startedAt: raw?.startedAt ?? null,
    state: raw?.state ?? "unknown",
    cycle: raw?.cycle ?? null,
    lastRun: raw?.lastRun ?? null,
    error: raw?.error ?? null,
  };
}
