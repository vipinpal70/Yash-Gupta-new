/*
 * XM partners API (port of website/lib/brokers/xm.ts), "Authorization: Bearer <token>".
 * Settings: broker.xm.api_base, broker.xm.api_token.
 *   GET /traders/{loginId}                                      one account (401/404 = not under our link)
 *   GET /trader-statistics/trades?startTime&endTime&traderIds   trades; at most 93 days per request
 *   GET /trader-balance?traderIds=…                             balance above/below the threshold agreed with XM
 */

import { brokerFetch } from '../../../lib/brokerFetch.mjs';

export class XmError extends Error {}

/** An XmError carrying the real request and response (shown under incident Details). */
function xmFail(message, r) {
  const err = new XmError(message);
  err.api = { api: 'xm', request: r.request, status: r.status, response: r.raw };
  return err;
}

const MAX_WINDOW_DAYS = 92;
export const XM_IDS_PER_REQUEST = 50;
export const XM_MAX_DAYS = 365;

async function xmGet(s, path) {
  const base = (s['broker.xm.api_base'] || 'https://mypartners.xm.com/api').replace(/\/+$/, '');
  const token = s['broker.xm.api_token'];
  if (!token) throw new XmError('The XM API token isn’t set (Spaceship → Integrations → Brokers)');
  let res;
  try {
    res = await brokerFetch(`${base}${path}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(60_000),
    });
  } catch (e) {
    throw new XmError(`Could not reach the XM API: ${e?.message ?? e}`);
  }
  // A 401 on /traders/{id} means "not ours"; elsewhere it means a bad token.
  const text = await res.text().catch(() => '');
  let parsed = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text.slice(0, 2000) || null;
  }
  if (res.status === 401 && !path.startsWith('/traders/')) {
    const err = new XmError('The XM API rejected the token (HTTP 401)');
    err.api = { api: 'xm', request: `GET ${base}${path}`, status: res.status, response: parsed };
    throw err;
  }
  return { status: res.status, body: res.ok && parsed && typeof parsed === "object" ? parsed : null, raw: parsed, request: `GET ${base}${path}` };
}

/** One account, or null when it isn't under our partner link. */
export async function lookupXmTrader(loginId, s) {
  const r = await xmGet(s, `/traders/${encodeURIComponent(loginId)}`);
  if (r.status === 404 || r.status === 401) return null;
  if (r.status !== 200 || !r.body) throw xmFail(`XM trader lookup failed (HTTP ${r.status})`, r);
  return r.body;
}

const ymd = (d) => d.toISOString().slice(0, 10);
const parseXmTime = (t) => (t ? Date.parse(/Z|[+-]\d\d:?\d\d$/.test(t) ? t : `${t}Z`) : NaN);

/** Activity of the given accounts over the last `days` days (max 365), in 93-day / 50-account requests. */
export async function xmActivity(loginIds, days, s) {
  const span = Math.min(Math.max(1, Math.floor(days)), XM_MAX_DAYS);
  const out = {};
  for (const id of loginIds) out[id] = { lastTradeAt: null, lots: 0, trades: 0 };
  if (!loginIds.length) return out;
  const end = new Date();
  const earliest = new Date(end.getTime() - span * 86_400_000);
  for (let i = 0; i < loginIds.length; i += XM_IDS_PER_REQUEST) {
    const ids = loginIds.slice(i, i + XM_IDS_PER_REQUEST);
    let windowEnd = end;
    while (windowEnd > earliest) {
      const windowStart = new Date(Math.max(earliest.getTime(), windowEnd.getTime() - MAX_WINDOW_DAYS * 86_400_000));
      const r = await xmGet(s, `/trader-statistics/trades?startTime=${ymd(windowStart)}&endTime=${ymd(windowEnd)}&traderIds=${ids.join(',')}`);
      if (r.status === 404) {
        // no trades in this window
      } else if (r.status !== 200 || !Array.isArray(r.body)) {
        throw xmFail(`XM trade statistics failed (HTTP ${r.status})`, r);
      } else {
        for (const t of r.body) {
          const a = out[String(t.loginId)];
          if (!a) continue;
          const when = parseXmTime(t.closeTime) || parseXmTime(t.openTime);
          if (Number.isFinite(when) && when < earliest.getTime()) continue; // the API is day-granular; trim to the exact window
          a.trades++;
          a.lots += Number(t.lots) || 0;
          if (Number.isFinite(when) && (!a.lastTradeAt || when > Date.parse(a.lastTradeAt))) a.lastTradeAt = new Date(when).toISOString();
        }
      }
      windowEnd = new Date(windowStart.getTime() - 86_400_000);
    }
  }
  for (const a of Object.values(out)) a.lots = Math.round(a.lots * 100) / 100;
  return out;
}

/** Balance-over-threshold flags (accounts XM doesn't return are left out). */
export async function xmBalances(loginIds, s) {
  const out = {};
  for (let i = 0; i < loginIds.length; i += XM_IDS_PER_REQUEST) {
    const ids = loginIds.slice(i, i + XM_IDS_PER_REQUEST);
    const r = await xmGet(s, `/trader-balance?traderIds=${ids.join(',')}`);
    if (r.status === 404) continue;
    if (r.status !== 200 || !Array.isArray(r.body)) throw xmFail(`XM balance check failed (HTTP ${r.status})`, r);
    for (const b of r.body) out[String(b.loginId)] = !!b.balanceOverThreshold;
  }
  return out;
}
