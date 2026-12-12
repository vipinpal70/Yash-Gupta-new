import "server-only";
import { exec, one, transaction } from "../db";
import { logAdmin, recordIncident } from "../log";
import { setSettings } from "../settings";
import { lockWallet, move } from "./ledger";

/* Spaceship-side cashback changes. Callers check permissions; every change is logged here. */

type Admin = { username: string };

export class CashbackAdminError extends Error {}

export async function approvePayout(admin: Admin, id: string, txRef: string) {
  try {
    const w = await transaction(async (tx) => {
      const w = await tx.one<{ id: string; person_id: string; amount: number; status: string }>("SELECT id, person_id, amount, status FROM cashback_withdrawals WHERE id = ? FOR UPDATE", [id]);
      if (!w) throw new CashbackAdminError("Payout not found");
      if (w.status !== "pending") throw new CashbackAdminError("This payout is no longer pending");
      await tx.exec("UPDATE cashback_withdrawals SET status = 'success', tx_ref = ?, processed_by = ?, processed_at = UTC_TIMESTAMP() WHERE id = ?", [txRef.slice(0, 191) || null, admin.username, id]);
      await lockWallet(tx, w.person_id);
      await tx.exec("UPDATE cashback_wallets SET withdrawn_total = withdrawn_total + ? WHERE person_id = ?", [w.amount, w.person_id]);
      return w;
    });
    await logAdmin(admin, "cashback_payout_paid", `Marked payout #${id} ($${Number(w.amount).toFixed(2)}) as paid`, { personId: w.person_id, target: `payout:${id}`, details: { txRef } });
  } catch (err) {
    if (!(err instanceof CashbackAdminError)) await recordIncident({ source: "spaceship", type: "cashback_payout_error", reason: `Approving payout #${id} failed`, error: err });
    throw err;
  }
}

export async function rejectPayout(admin: Admin, id: string, reason: string, refund: boolean) {
  try {
    const w = await transaction(async (tx) => {
      const w = await tx.one<{ id: string; person_id: string; amount: number; status: string }>("SELECT id, person_id, amount, status FROM cashback_withdrawals WHERE id = ? FOR UPDATE", [id]);
      if (!w) throw new CashbackAdminError("Payout not found");
      if (w.status !== "pending") throw new CashbackAdminError("This payout is no longer pending");
      await tx.exec("UPDATE cashback_withdrawals SET status = 'reject', reject_message = ?, refund_status = ?, processed_by = ?, processed_at = UTC_TIMESTAMP() WHERE id = ?", [
        reason.slice(0, 500) || null,
        refund ? 1 : 0,
        admin.username,
        id,
      ]);
      if (refund) {
        await lockWallet(tx, w.person_id);
        await move(tx, { personId: w.person_id, type: "refund", amount: Number(w.amount), withdrawalId: id, note: reason || "Payout rejected", by: admin.username });
      }
      return w;
    });
    await logAdmin(admin, "cashback_payout_rejected", `Rejected payout #${id} ($${Number(w.amount).toFixed(2)})${refund ? ", amount returned" : ", not refunded"}`, {
      personId: w.person_id,
      target: `payout:${id}`,
      details: { reason, refund },
    });
  } catch (err) {
    if (!(err instanceof CashbackAdminError)) await recordIncident({ source: "spaceship", type: "cashback_payout_error", reason: `Rejecting payout #${id} failed`, error: err });
    throw err;
  }
}

/** Manual correction (+ or −). The balance can't go below zero. */
export async function adjustBalance(admin: Admin, personId: string, amount: number, note: string) {
  if (!Number.isFinite(amount) || amount === 0) throw new CashbackAdminError("Enter an amount other than 0");
  if (!note.trim()) throw new CashbackAdminError("Add a note saying why");
  await transaction(async (tx) => {
    const w = await lockWallet(tx, personId);
    if (w.balance + amount < -0.00001) throw new CashbackAdminError(`The balance is only $${w.balance.toFixed(2)}`);
    await move(tx, { personId, type: "audit", amount, note: note.trim(), by: admin.username });
  });
  await logAdmin(admin, "cashback_adjusted", `${amount > 0 ? "Added" : "Removed"} $${Math.abs(amount).toFixed(2)} ${amount > 0 ? "to" : "from"} person #${personId}’s cashback: ${note.trim()}`, {
    personId,
    target: `cashback_wallet:${personId}`,
    details: { amount, note },
  });
}

type P = { id: string; person_id: string; email: string; rate_override: number | null; status: string };
const getParticipant = async (id: string) => {
  const p = await one<P>("SELECT id, person_id, email, rate_override, status FROM cashback_participants WHERE id = ?", [id]);
  if (!p) throw new CashbackAdminError("Participant not found");
  return p;
};

export async function setRateOverride(admin: Admin, id: string, rate: number | null) {
  if (rate != null && (!Number.isFinite(rate) || rate < 0 || rate > 100)) throw new CashbackAdminError("The rate must be between 0 and 100");
  const p = await getParticipant(id);
  await exec("UPDATE cashback_participants SET rate_override = ? WHERE id = ?", [rate, id]);
  await logAdmin(admin, "cashback_rate_set", rate == null ? `Removed the custom cashback rate of ${p.email}` : `Set ${p.email}’s cashback rate to ${rate}%`, {
    personId: p.person_id,
    target: `cashback_participant:${id}`,
    details: { from: p.rate_override, to: rate },
  });
}

export async function setParticipantStatus(admin: Admin, id: string, status: "active" | "paused" | "left") {
  const p = await getParticipant(id);
  // Resuming after a pause continues from the last check, so the paused period is credited (same as DWP's
  // window logic). Leaving stops for good; rejoining starts from that moment.
  await exec(
    `UPDATE cashback_participants SET status = ?, next_check_at = NULL${p.status === "left" && status === "active" ? ", last_trade_check_at = UTC_TIMESTAMP(), consent_at = COALESCE(consent_at, UTC_TIMESTAMP())" : ""} WHERE id = ?`,
    [status, id],
  );
  const verb = { active: "Resumed", paused: "Paused", left: "Removed" }[status];
  await logAdmin(admin, `cashback_${status === "active" ? "resumed" : status === "paused" ? "paused" : "removed"}`, `${verb} cashback for ${p.email}`, {
    personId: p.person_id,
    target: `cashback_participant:${id}`,
  });
}

export async function forceSync(admin: Admin, id: string) {
  const p = await getParticipant(id);
  await exec("UPDATE cashback_participants SET force_check = 1, next_check_at = NULL WHERE id = ?", [id]);
  await logAdmin(admin, "cashback_sync_requested", `Asked the worker to sync ${p.email} now`, { personId: p.person_id, target: `cashback_participant:${id}` });
}

export async function requestRun(admin: Admin) {
  await setSettings({ "cashback.run_requested_at": new Date().toISOString() }, admin.username);
  await logAdmin(admin, "cashback_run_requested", "Asked the cashback worker to run now", { target: "cashback_worker" });
}

export async function addRule(admin: Admin, threshold: number, percentage: number) {
  if (!Number.isFinite(threshold) || threshold < 0) throw new CashbackAdminError("Enter the total earned (0 or more)");
  if (!Number.isFinite(percentage) || percentage < 0 || percentage > 100) throw new CashbackAdminError("The rate must be between 0 and 100");
  await exec("INSERT INTO cashback_rules (threshold, percentage, created_by) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE percentage = VALUES(percentage), created_by = VALUES(created_by)", [
    threshold,
    percentage,
    admin.username,
  ]);
  await logAdmin(admin, "cashback_rule_saved", `Commission rule: from $${threshold} earned → ${percentage}%`, { target: "cashback_rules", details: { threshold, percentage } });
}

export async function deleteRule(admin: Admin, id: string) {
  const r = await one<{ threshold: number; percentage: number }>("SELECT threshold, percentage FROM cashback_rules WHERE id = ?", [id]);
  if (!r) throw new CashbackAdminError("Rule not found");
  await exec("DELETE FROM cashback_rules WHERE id = ?", [id]);
  await logAdmin(admin, "cashback_rule_deleted", `Deleted commission rule: from $${r.threshold} → ${r.percentage}%`, { target: "cashback_rules", details: r });
}
