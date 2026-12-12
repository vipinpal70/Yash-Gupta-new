"use server";

import { requireAdminAction } from "@/lib/auth/admin";
import { addRule, adjustBalance, approvePayout, CashbackAdminError, deleteRule, forceSync, rejectPayout, requestRun, setParticipantStatus, setRateOverride } from "@/lib/cashback/admin";
import { back, checked, str } from "@/lib/spaceship/actions";

/* Server actions for Spaceship → Cashback. Permissions are checked here; lib/cashback/admin logs every change. */

const pathOf = (f: FormData, fallback: string) => {
  const p = str(f, "_path");
  return p.startsWith("/spaceship/cashback") ? p : fallback;
};

async function run(path: string, ok: string, fn: () => Promise<unknown>) {
  try {
    await fn();
  } catch (e) {
    back(path, "err", e instanceof CashbackAdminError ? e.message : `Failed: ${(e as Error).message}`.slice(0, 200));
  }
  back(path, "ok", ok);
}

const money = (v: string) => Number(v.replace(/[$,\s]/g, ""));

/* ---------------------------------------------------------------- payouts */

export async function approvePayoutAction(form: FormData) {
  const admin = await requireAdminAction("cashback.payouts");
  const path = pathOf(form, "/spaceship/cashback/payouts");
  await run(path, "Payout marked as paid", () => approvePayout(admin, str(form, "id"), str(form, "tx_ref")));
}

export async function rejectPayoutAction(form: FormData) {
  const admin = await requireAdminAction("cashback.payouts");
  const path = pathOf(form, "/spaceship/cashback/payouts");
  const refund = checked(form, "refund");
  await run(path, refund ? "Payout rejected and the amount returned" : "Payout rejected", () => rejectPayout(admin, str(form, "id"), str(form, "reason"), refund));
}

/* ---------------------------------------------------------------- participants */

export async function adjustBalanceAction(form: FormData) {
  const admin = await requireAdminAction("cashback.manage");
  const path = pathOf(form, "/spaceship/cashback/participants");
  const amount = money(str(form, "amount")) * (str(form, "direction") === "remove" ? -1 : 1);
  await run(path, "Balance corrected", () => adjustBalance(admin, str(form, "person_id"), Math.round(amount * 100) / 100, str(form, "note")));
}

export async function setRateAction(form: FormData) {
  const admin = await requireAdminAction("cashback.manage");
  const path = pathOf(form, "/spaceship/cashback/participants");
  const raw = str(form, "rate");
  await run(path, raw ? "Custom rate saved" : "Custom rate removed", () => setRateOverride(admin, str(form, "id"), raw ? Number(raw) : null));
}

export async function clearRateAction(form: FormData) {
  const admin = await requireAdminAction("cashback.manage");
  const path = pathOf(form, "/spaceship/cashback/rules");
  await run(path, "Custom rate removed", () => setRateOverride(admin, str(form, "id"), null));
}

export async function setStatusAction(form: FormData) {
  const admin = await requireAdminAction("cashback.manage");
  const path = pathOf(form, "/spaceship/cashback/participants");
  const status = str(form, "status");
  if (status !== "active" && status !== "paused" && status !== "left") back(path, "err", "Unknown status");
  await run(path, status === "active" ? "Resumed" : status === "paused" ? "Paused" : "Removed from cashback", () => setParticipantStatus(admin, str(form, "id"), status as "active" | "paused" | "left"));
}

export async function syncNowAction(form: FormData) {
  const admin = await requireAdminAction("cashback.manage");
  const path = pathOf(form, "/spaceship/cashback/participants");
  await run(path, "The worker will sync this account within a minute", () => forceSync(admin, str(form, "id")));
}

export async function runWorkerAction(form: FormData) {
  const admin = await requireAdminAction("cashback.manage");
  const path = pathOf(form, "/spaceship/cashback");
  await run(path, "The worker will start a cycle within a minute", () => requestRun(admin));
}

/* ---------------------------------------------------------------- rules */

export async function addRuleAction(form: FormData) {
  const admin = await requireAdminAction("cashback.manage");
  const path = pathOf(form, "/spaceship/cashback/rules");
  await run(path, "Rule saved", () => addRule(admin, money(str(form, "threshold")), Number(str(form, "percentage"))));
}

export async function deleteRuleAction(form: FormData) {
  const admin = await requireAdminAction("cashback.manage");
  await run("/spaceship/cashback/rules", "Rule deleted", () => deleteRule(admin, str(form, "id")));
}
