import "server-only";
import { exec } from "./db";
import { INCIDENT_TYPES, type IncidentType, type Severity, type Source } from "./incidentTypes";

/*
 * Two tables record "everything that happened":
 *   activity_log  every user action, system event and admin change   → logActivity()
 *   incidents     problems for an admin to look at (to-do list)        → recordIncident()
 * Neither function ever throws, so logging a problem can't cause another one.
 */

const clip = (s: unknown, n: number) => (s == null ? null : String(s).slice(0, n));
const json = (v: unknown) => (v == null ? null : JSON.stringify(v).slice(0, 60_000));

export type Activity = {
  source: Source;
  action: string;
  actorType?: "user" | "admin" | "system";
  actorId?: string | number | null;
  personId?: number | string | null;
  telegramId?: number | string | null;
  target?: string | null;
  summary?: string | null;
  details?: unknown;
  ip?: string | null;
};

export async function logActivity(a: Activity) {
  try {
    await exec(
      `INSERT INTO activity_log (source, action, actor_type, actor_id, person_id, telegram_id, target, summary, details, ip)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        a.source,
        clip(a.action, 60),
        a.actorType ?? "system",
        clip(a.actorId, 64),
        a.personId ?? null,
        a.telegramId ?? null,
        clip(a.target, 191),
        clip(a.summary, 500),
        json(a.details),
        clip(a.ip, 64),
      ],
    );
  } catch (err) {
    console.error("[activity] could not log:", (err as Error).message);
  }
}

/** Shortcut for admin changes made in /spaceship. */
export const logAdmin = (admin: { username: string }, action: string, summary: string, extra: Partial<Activity> = {}) =>
  logActivity({ source: "spaceship", action: `admin.${action}`, actorType: "admin", actorId: admin.username, summary, ...extra });

const SECRET = /token|secret|password|authorization|api_key|pin|code_hash/i;

/** A copy with anything secret-looking hidden (tokens, passwords, PINs), and long strings cut. */
function redact(v: unknown, depth = 0): unknown {
  if (v == null || depth > 6) return v;
  if (Array.isArray(v)) return v.slice(0, 50).map((x) => redact(x, depth + 1));
  if (typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) out[k] = SECRET.test(k) ? "[hidden]" : redact(x, depth + 1);
    return out;
  }
  return typeof v === "string" && v.length > 2000 ? `${v.slice(0, 2000)}…` : v;
}

/**
 * The real API exchange behind an error, for incident details (Spaceship → Incidents → Details):
 * an error's `api` ({ api, method, request, status, response }, e.g. TelegramError's Telegram JSON), else its message.
 */
export function apiDetails(err: unknown): Record<string, unknown> | null {
  if (!err) return null;
  const e = err as { api?: unknown; message?: string; code?: unknown };
  if (e.api && typeof e.api === "object") return redact(e.api) as Record<string, unknown>;
  return { error: e.message ?? String(err), ...(e.code != null ? { code: e.code } : {}) };
}

export async function recordIncident(i: {
  source: Source;
  type: IncidentType | string;
  reason?: string | null;
  personId?: number | string | null;
  telegramId?: number | string | null;
  details?: unknown;
  /** The caught error: its real API request / response is saved in details. */
  error?: unknown;
  severity?: Severity;
}) {
  try {
    if (i.error) i = { ...i, details: { ...((i.details as object | null | undefined) ?? {}), ...apiDetails(i.error) } };
    const sev = i.severity ?? INCIDENT_TYPES[i.type as IncidentType]?.severity ?? "warning";
    const why = clip(i.reason, 255);
    const tg = i.telegramId == null ? null : String(i.telegramId);
    const person = i.personId == null ? null : String(i.personId);
    // The same open problem again: count it instead of adding a new row.
    const bumped = await exec(
      `UPDATE incidents SET occurrences = occurrences + 1, last_seen_at = UTC_TIMESTAMP(), details = COALESCE(?, details)
       WHERE status = 'open' AND source = ? AND type = ? AND reason <=> ? AND telegram_id <=> ? AND person_id <=> ?
       ORDER BY id DESC LIMIT 1`,
      [json(i.details), i.source, i.type, why, tg, person],
    );
    if (bumped.affectedRows) return;
    await exec(
      `INSERT INTO incidents (source, type, severity, person_id, telegram_id, reason, details, last_seen_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())`,
      [i.source, i.type, sev, person, tg, why, json(i.details)],
    );
  } catch (err) {
    console.error("[incidents] could not record:", (err as Error).message);
  }
}
