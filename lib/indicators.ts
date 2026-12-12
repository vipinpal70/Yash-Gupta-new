import "server-only";
import { one, scalar } from "./db";

/*
 * MTF indicators: members request TradingView access from My account, admins handle it in Spaceship → MTF indicators.
 * Eligibility is the 5X Traders community's ('vip' in product_access). When someone with indicator access loses
 * 5X Traders access (kicked or banned, e.g. by the inactivity cleanup) or is blocked, Spaceship flags the request
 * as "remove indicator access" until an admin marks it removed.
 */

export type IndicatorStatus = "pending" | "granted" | "rejected" | "removed";

export type IndicatorRequest = {
  id: string;
  person_id: string;
  tradingview_username: string;
  status: IndicatorStatus;
  name: string | null;
  phone: string | null;
  email: string | null;
  requested_at: string | null;
  decided_at: string | null;
  decided_by: string | null;
  reject_reason: string | null;
  removed_at: string | null;
  removed_by: string | null;
  removed_reason: string | null;
};

export const INDICATOR_STATUS: Record<IndicatorStatus, string> = { pending: "Pending", granted: "Granted", rejected: "Rejected", removed: "Removed" };

/** SQL (with aliases r = indicator_requests, p = people, va = product_access 'vip'): access granted but 5X Traders gone. */
export const NEEDS_REMOVAL_SQL = "(r.status = 'granted' AND (p.is_blocked = 1 OR va.status IN ('revoked', 'banned')))";

export const INDICATOR_JOINS = "JOIN people p ON p.id = r.person_id LEFT JOIN product_access va ON va.person_id = r.person_id AND va.product = 'vip'";

export const getIndicatorRequest = (personId: string | number) => one<IndicatorRequest>("SELECT * FROM indicator_requests WHERE person_id = ?", [personId]);

/** Pending requests + granted ones whose 5X Traders access is gone (the Spaceship nav badge). */
export async function indicatorAttention() {
  const [pending, removal] = await Promise.all([
    scalar("SELECT COUNT(*) FROM indicator_requests WHERE status = 'pending'"),
    scalar(`SELECT COUNT(*) FROM indicator_requests r ${INDICATOR_JOINS} WHERE ${NEEDS_REMOVAL_SQL}`),
  ]);
  return { pending, removal, total: pending + removal };
}

/** A phone number as typed: digits with an optional leading +, spaces/dashes/brackets allowed. Null when invalid. */
export function cleanPhone(v: unknown): string | null {
  const s = String(v ?? "").trim().replace(/\s+/g, " ");
  if (!/^\+?[\d\s\-()]{7,24}$/.test(s)) return null;
  const digits = s.replace(/\D/g, "").length;
  return digits >= 7 && digits <= 15 ? s : null;
}

/** A TradingView username (letters, digits, _ . -), without a leading @. Null when invalid. */
export function cleanTradingView(v: unknown): string | null {
  const s = String(v ?? "").trim().replace(/^@/, "");
  return /^[A-Za-z0-9_.-]{2,40}$/.test(s) ? s : null;
}
