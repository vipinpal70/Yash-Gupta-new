import { exec } from './db.js';

/*
 * Same two tables and the same format as website/lib/log.ts:
 *   activity_log  user actions and system events   → logActivity()
 *   incidents     problems for an admin to look at → recordIncident()  (identical open incident = counted)
 * Everything the bot writes uses source 'vip_bot'. Neither function ever throws.
 */

export const SOURCE = 'vip_bot';

// Severity per incident type (labels and hints live in website/lib/incidentTypes.ts).
const SEVERITY = {
  elefin_api_error: 'error',
  xm_api_error: 'error',
  coinswitch_api_error: 'error',
  not_affiliated: 'info',
  requirements_failed: 'info',
  referral_link_missing: 'warning',
  account_taken: 'warning',
  discord_unavailable: 'error',
  discord_connection_error: 'error',
  channel_unavailable: 'error',
  channel_join_declined: 'info',
  channel_approve_failed: 'error',
  phone_verification_failed: 'error',
  bot_error: 'error',
  notify_failed: 'info',
};

const clip = (s, n) => (s == null ? null : String(s).slice(0, n));
const json = (v) => (v == null ? null : JSON.stringify(v).slice(0, 60_000));

/** { action, actorType?, actorId?, personId?, telegramId?, target?, summary?, details? } */
export async function logActivity(a) {
  try {
    await exec(
      `INSERT INTO activity_log (source, action, actor_type, actor_id, person_id, telegram_id, target, summary, details, ip)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
      [
        a.source ?? SOURCE,
        clip(a.action, 60),
        a.actorType ?? 'system',
        clip(a.actorId, 64),
        a.personId ?? null,
        a.telegramId == null ? null : String(a.telegramId),
        clip(a.target, 191),
        clip(a.summary, 500),
        json(a.details),
      ],
    );
  } catch (err) {
    console.error('[activity] could not log:', err.message);
  }
}

/** A user action in the bot: actor = the Telegram user. */
export const logUser = (person, action, summary, extra = {}) =>
  logActivity({
    action,
    actorType: 'user',
    actorId: person?.telegram_id ?? null,
    personId: person?.id ?? null,
    telegramId: person?.telegram_id ?? null,
    summary,
    ...extra,
  });

const SECRET = /token|secret|password|authorization|api_key|pin|code_hash/i;

/** A copy of a request/response with anything secret-looking replaced (tokens, passwords, PINs). */
function redact(v, depth = 0) {
  if (v == null || depth > 6) return v;
  if (Array.isArray(v)) return v.slice(0, 50).map((x) => redact(x, depth + 1));
  if (typeof v === 'object') {
    const out = {};
    for (const [k, x] of Object.entries(v)) out[k] = SECRET.test(k) ? '[hidden]' : redact(x, depth + 1);
    return out;
  }
  return typeof v === 'string' && v.length > 2000 ? `${v.slice(0, 2000)}…` : v;
}

/**
 * The real API exchange behind an error, for incident details (what you see under "Details" in Spaceship):
 *   Telegram (grammY GrammyError): method, request payload, and Telegram's JSON response
 *     { ok: false, error_code, description, parameters }
 *   Telegram network problems (HttpError): the underlying error
 *   Discord / brokers / Telegram Gateway: whatever the helper attached as err.api ({ api, request, status, response })
 */
export function apiDetails(err) {
  if (!err) return null;
  if (typeof err.error_code === 'number' && err.method) {
    const response = { ok: false, error_code: err.error_code, description: err.description };
    if (err.parameters && Object.keys(err.parameters).length) response.parameters = err.parameters;
    return { api: 'telegram', method: err.method, request: redact(err.payload ?? null), response };
  }
  if (err.api) return redact(err.api);
  if (err.name === 'HttpError' || err.constructor?.name === 'HttpError') {
    return { api: 'telegram', error: err.message, cause: err.error?.message ?? String(err.error ?? '') };
  }
  return { error: err.message ?? String(err), ...(err.code ? { code: err.code } : {}) };
}

/** { type, reason?, personId?, telegramId?, details?, error?, severity? }  error: the caught error, saved as apiDetails(). */
export async function recordIncident(i) {
  try {
    if (i.error) i = { ...i, details: { ...(i.details ?? {}), ...apiDetails(i.error) } };
    const source = i.source ?? SOURCE;
    const sev = i.severity ?? SEVERITY[i.type] ?? 'warning';
    const why = clip(i.reason, 255);
    const tg = i.telegramId == null ? null : String(i.telegramId);
    const person = i.personId == null ? null : String(i.personId);
    const bumped = await exec(
      `UPDATE incidents SET occurrences = occurrences + 1, last_seen_at = UTC_TIMESTAMP(), details = COALESCE(?, details)
       WHERE status = 'open' AND source = ? AND type = ? AND reason <=> ? AND telegram_id <=> ? AND person_id <=> ?
       ORDER BY id DESC LIMIT 1`,
      [json(i.details), source, i.type, why, tg, person],
    );
    if (bumped.affectedRows) return;
    await exec(
      `INSERT INTO incidents (source, type, severity, person_id, telegram_id, reason, details, last_seen_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())`,
      [source, i.type, sev, person, tg, why, json(i.details)],
    );
  } catch (err) {
    console.error('[incidents] could not record:', err.message);
  }
}
