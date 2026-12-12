"use server";

import { redirect } from "next/navigation";
import { getAdmin } from "@/lib/auth/admin";
import { exec } from "@/lib/db";
import { getIndicatorRequest } from "@/lib/indicators";
import { logAdmin } from "@/lib/log";
import { can } from "@/lib/permissions";
import { personLabel, getPerson } from "@/lib/people";
import { back, str } from "@/lib/spaceship/actions";

/** Grant, reject or mark removed one person's MTF indicator access (Spaceship → MTF indicators). */
export async function indicatorAction(f: FormData) {
  const personId = str(f, "id");
  const path = `/spaceship/indicators/${personId}`;
  const a = await getAdmin();
  if (!a) redirect("/spaceship/login");
  if (!can(a, "indicators.manage")) back(path, "err", "You don’t have permission to do that.");

  const [r, p] = await Promise.all([getIndicatorRequest(personId), getPerson(personId)]);
  if (!r || !p) back("/spaceship/indicators", "err", "This request no longer exists.");
  const who = `${personLabel(p)} (TradingView @${r.tradingview_username})`;
  const extra = { personId, telegramId: p.telegram_id, target: `indicators:${personId}` };
  const reason = str(f, "reason").slice(0, 255) || null;
  const action = str(f, "action");

  if (action === "grant") {
    if (r.status === "granted") back(path, "err", "Access is already granted.");
    await exec("UPDATE indicator_requests SET status = 'granted', decided_at = UTC_TIMESTAMP(), decided_by = ?, reject_reason = NULL, removed_at = NULL, removed_by = NULL, removed_reason = NULL WHERE person_id = ?", [a.username, personId]);
    await logAdmin(a, "indicators_granted", `Granted MTF indicator access to ${who}`, { ...extra, source: "indicators" });
    back(path, "ok", "Marked as granted. The member sees it on My account.");
  }
  if (action === "reject") {
    if (r.status !== "pending") back(path, "err", "Only pending requests can be rejected.");
    await exec("UPDATE indicator_requests SET status = 'rejected', decided_at = UTC_TIMESTAMP(), decided_by = ?, reject_reason = ? WHERE person_id = ?", [a.username, reason, personId]);
    await logAdmin(a, "indicators_rejected", `Rejected the MTF indicator request of ${who}${reason ? `: ${reason}` : ""}`, { ...extra, source: "indicators" });
    back(path, "ok", "Request rejected. The member sees the reason and can request again.");
  }
  if (action === "remove") {
    if (r.status !== "granted") back(path, "err", "Only granted access can be marked removed.");
    await exec("UPDATE indicator_requests SET status = 'removed', removed_at = UTC_TIMESTAMP(), removed_by = ?, removed_reason = ? WHERE person_id = ?", [a.username, reason, personId]);
    await logAdmin(a, "indicators_removed", `Marked MTF indicator access removed for ${who}${reason ? `: ${reason}` : ""}`, { ...extra, source: "indicators" });
    back(path, "ok", "Marked as removed.");
  }
  back(path, "err", "Unknown action.");
}
