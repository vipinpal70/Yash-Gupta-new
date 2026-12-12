import "server-only";
import { parseJson } from "../db";
import { getSetting } from "../settings";

/*
 * The 5X Traders community bot runs as its own process (5x-traders-community-bot/), so /spaceship can't see
 * its live state directly. The bot writes a heartbeat to settings key `vip.bot_heartbeat` every 60 seconds:
 *   {"at":"2026-11-27T10:30:00.000Z","bot":{"state":"running","username":"Yash5xBot","error":null},
 *    "gateway":{"state":"rest","error":null,"lastSyncAt":"…","members":123}}
 * bot.state: running | error · gateway.state: rest (Discord members synced over REST, healthy) | disabled (Discord not
 * configured) | error. There is no Discord gateway connection any more (older bots wrote running / starting / …).
 */

export const HEARTBEAT_KEY = "vip.bot_heartbeat";
/** Legacy: the old bot reconnected its Discord gateway when this changed. The community bot ignores it. */
export const GATEWAY_RESTART_KEY = "vip.gateway_restart_requested_at";
const STALE_MS = 3 * 60_000;

export type Heartbeat = {
  at: string | null;
  online: boolean;
  ageMs: number | null;
  startedAt: string | null;
  bot: { state: string; username: string | null; error: string | null };
  gateway: { state: string; tag: string | null; error: string | null; lastSyncAt: string | null; members: number | null; healthy: boolean };
};

/** Discord member sync is fine: REST sync ('rest'), or a legacy gateway that's 'running'. */
export const gatewayHealthy = (state: string) => state === "rest" || state === "running";

/** Short human text for the Discord sync state. */
export function gatewayLabel(g: Heartbeat["gateway"]) {
  if (g.state === "rest") return `Discord members synced${g.members != null ? ` (${g.members})` : ""}`;
  if (g.state === "running") return "Discord tracking connected";
  if (g.state === "disabled") return "Discord not configured";
  if (g.state === "error") return `Discord sync error${g.error ? `: ${g.error}` : ""}`;
  return `Discord sync ${g.state}`;
}

type Raw = {
  at?: string;
  startedAt?: string;
  bot?: { state?: string; username?: string | null; error?: string | null };
  gateway?: { state?: string; tag?: string | null; error?: string | null; lastSyncAt?: string | null; members?: number | null };
};

export async function getHeartbeat(): Promise<Heartbeat> {
  const raw = parseJson<Raw | null>(await getSetting(HEARTBEAT_KEY).catch(() => ""), null);
  const t = raw?.at ? Date.parse(raw.at) : NaN;
  const ageMs = Number.isFinite(t) ? Math.max(0, Date.now() - t) : null;
  return {
    at: Number.isFinite(t) ? new Date(t).toISOString() : null,
    online: ageMs !== null && ageMs < STALE_MS,
    ageMs,
    startedAt: raw?.startedAt ?? null,
    bot: { state: raw?.bot?.state ?? "unknown", username: raw?.bot?.username ?? null, error: raw?.bot?.error ?? null },
    gateway: {
      state: raw?.gateway?.state ?? "unknown",
      tag: raw?.gateway?.tag ?? null,
      error: raw?.gateway?.error ?? null,
      lastSyncAt: raw?.gateway?.lastSyncAt ?? null,
      members: typeof raw?.gateway?.members === "number" ? raw.gateway.members : null,
      healthy: gatewayHealthy(raw?.gateway?.state ?? ""),
    },
  };
}
