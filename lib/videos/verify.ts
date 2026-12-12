import "server-only";
import { rows } from "../db";
import type { Broker } from "../people";

/*
 * Small helpers used by the videos admin pages. (Broker verification for the website now lives in
 * lib/member/* and /api/member/*: one member login for every product.)
 */

/** "YYYY-MM-DD HH:MM:SS" (UTC) for DATETIME columns, from any date-ish value. */
export function sqlDate(v: unknown): string | null {
  if (v == null || v === "") return null;
  const t = typeof v === "number" ? (v < 1e12 ? v * 1000 : v) : Date.parse(String(v).includes("T") || /Z|[+-]\d\d:?\d\d$/.test(String(v)) ? String(v) : `${String(v).replace(" ", "T")}Z`);
  return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 19).replace("T", " ") : null;
}

/** Broker accounts of a person, newest first (for the admin member page). */
export const accountsOf = (personId: string) =>
  rows<{ id: string; broker: Broker; account_ref: string; lots: number | null; status: string | null; last_checked_at: string | null }>(
    "SELECT id, broker, account_ref, lots, status, last_checked_at FROM broker_accounts WHERE person_id = ? ORDER BY id DESC",
    [personId],
  );
