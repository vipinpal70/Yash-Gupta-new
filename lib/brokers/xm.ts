import "server-only";
import { brokerFetch } from "../brokerFetch.mjs";
import { getSettings, type Settings } from "../settings";

/*
 * XM partners API, "Authorization: Bearer <token>". Settings: broker.xm.api_base, broker.xm.api_token.
 *   GET /traders/{loginId}                                      one account (401/404 = not under our link)
 *   GET /trader-statistics/trades?startTime&endTime&traderIds   trades; at most 93 days per request
 *   GET /trader-balance?traderIds=…                             balance above/below the threshold agreed with XM
 * XM has no emails and no deposit history, so XM people verify with their MT5 account ID.
 */

export class XmError extends Error {}

export interface XmTrader {
  loginId: number;
  serverName?: string;
  accountType?: string;
  signupDate?: string;
  activationDate?: string;
  campaignId?: number;
  campaignName?: string;
  archived: boolean;
  validated: boolean;
}
export interface XmActivity {
  lastTradeAt: string | null;
  lots: number;
  trades: number;
}

const MAX_WINDOW_DAYS = 92;
export const XM_IDS_PER_REQUEST = 50;
export const XM_MAX_DAYS = 365;
export const isLoginId = (v: string) => /^\d{5,12}$/.test(String(v ?? "").trim());

async function xmGet<T>(s: Settings, path: string): Promise<{ status: number; body: T | null }> {
  const base = (s["broker.xm.api_base"] || "https://mypartners.xm.com/api").replace(/\/+$/, "");
  const token = s["broker.xm.api_token"];
  if (!token) throw new XmError("The XM API token isn’t set (Spaceship → Integrations → Brokers)");
  let res: Response;
  try {
    res = await brokerFetch(`${base}${path}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(60_000),
    });
  } catch (e) {
    throw new XmError(`Could not reach the XM API: ${e instanceof Error ? e.message : e}`);
  }
  // A 401 on /traders/{id} means "not ours"; elsewhere it means a bad token.
  if (res.status === 401 && !path.startsWith("/traders/")) throw new XmError("The XM API rejected the token (HTTP 401)");
  const body = res.ok ? ((await res.json().catch(() => null)) as T | null) : null;
  return { status: res.status, body };
}

const xmSettings = async (s?: Settings) => s ?? (await getSettings("broker.xm."));

/** One account, or null when it isn't under our partner link. */
export async function lookupXmTrader(loginId: string, settings?: Settings): Promise<XmTrader | null> {
  const r = await xmGet<XmTrader>(await xmSettings(settings), `/traders/${encodeURIComponent(loginId)}`);
  if (r.status === 404 || r.status === 401) return null;
  if (r.status !== 200 || !r.body) throw new XmError(`XM trader lookup failed (HTTP ${r.status})`);
  return r.body;
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const parseXmTime = (t?: string) => (t ? Date.parse(/Z|[+-]\d\d:?\d\d$/.test(t) ? t : `${t}Z`) : NaN);

/** Activity of the given accounts over the last `days` days (max 365), in 93-day / 50-account requests. */
export async function xmActivity(loginIds: string[], days: number, settings?: Settings): Promise<Record<string, XmActivity>> {
  const s = await xmSettings(settings);
  const span = Math.min(Math.max(1, Math.floor(days)), XM_MAX_DAYS);
  const out: Record<string, XmActivity> = {};
  for (const id of loginIds) out[id] = { lastTradeAt: null, lots: 0, trades: 0 };
  if (!loginIds.length) return out;
  const end = new Date();
  const earliest = new Date(end.getTime() - span * 86_400_000);
  for (let i = 0; i < loginIds.length; i += XM_IDS_PER_REQUEST) {
    const ids = loginIds.slice(i, i + XM_IDS_PER_REQUEST);
    let windowEnd = end;
    while (windowEnd > earliest) {
      const windowStart = new Date(Math.max(earliest.getTime(), windowEnd.getTime() - MAX_WINDOW_DAYS * 86_400_000));
      const r = await xmGet<{ loginId: number; lots: number; openTime?: string; closeTime?: string }[]>(
        s,
        `/trader-statistics/trades?startTime=${ymd(windowStart)}&endTime=${ymd(windowEnd)}&traderIds=${ids.join(",")}`,
      );
      if (r.status === 404) {
        // no trades in this window
      } else if (r.status !== 200 || !Array.isArray(r.body)) {
        throw new XmError(`XM trade statistics failed (HTTP ${r.status})`);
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
export async function xmBalances(loginIds: string[], settings?: Settings): Promise<Record<string, boolean>> {
  const s = await xmSettings(settings);
  const out: Record<string, boolean> = {};
  for (let i = 0; i < loginIds.length; i += XM_IDS_PER_REQUEST) {
    const ids = loginIds.slice(i, i + XM_IDS_PER_REQUEST);
    const r = await xmGet<{ loginId: number; balanceOverThreshold: boolean }[]>(s, `/trader-balance?traderIds=${ids.join(",")}`);
    if (r.status === 404) continue;
    if (r.status !== 200 || !Array.isArray(r.body)) throw new XmError(`XM balance check failed (HTTP ${r.status})`);
    for (const b of r.body) out[String(b.loginId)] = !!b.balanceOverThreshold;
  }
  return out;
}

/** Token check for /spaceship: one day of trade statistics. */
export async function testXm(settings?: Settings) {
  const s = await xmSettings(settings);
  const today = ymd(new Date());
  const r = await xmGet<unknown[]>(s, `/trader-statistics/trades?startTime=${today}&endTime=${today}`);
  if (r.status !== 200 && r.status !== 404) throw new XmError(`XM API answered HTTP ${r.status}`);
  return { tradesToday: Array.isArray(r.body) ? r.body.length : 0 };
}
