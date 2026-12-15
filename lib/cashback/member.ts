import "server-only";
import { ElefinError, lookupClient } from "../brokers/elefin";
import { exec, one, rows, transaction } from "../db";
import { logActivity, recordIncident } from "../log";
import { getBrokerAccounts, normalizeEmail } from "../people";
import { getSettings } from "../settings";
import { cashbackConfig, getRules, tierRate, type CashbackConfig } from "./config";
import { METHODS, type Method } from "./format";
import { lockWallet, move } from "./ledger";

/* The member side of cashback: what /cashback and My account show, joining, and payout requests. */

export type Participant = {
  id: string;
  person_id: string;
  email: string;
  client_id: string | null;
  name: string | null;
  status: string;
  eligible_lots: number;
  commission_total: number;
  cashback_total: number;
  applied_rate: number | null;
  rate_override: number | null;
  net_profit: number | null;
  registered_at: string | null;
  consent_at: string | null;
  last_trade_check_at: string | null;
  last_error: string | null;
  created_at: string;
};

export type Payout = {
  id: string;
  amount: number;
  inr_amount: number | null;
  method: Method;
  address: string;
  status: string;
  reject_message: string | null;
  refund_status: number;
  tx_ref: string | null;
  processed_at: string | null;
  created_at: string;
};

export type LedgerRow = { id: string; type: string; amount: number; lots: number | null; rate: number | null; note: string | null; withdrawal_id: string | null; email: string | null; created_at: string };

export async function cashbackOverview(personId: string | number) {
  const s = await getSettings();
  const config = cashbackConfig(s);
  const [participants, wallet, payouts, ledger, rules, elefin] = await Promise.all([
    rows<Participant>("SELECT * FROM cashback_participants WHERE person_id = ? AND status <> 'left' ORDER BY id", [personId]),
    one<{ balance: number; earned_total: number; withdrawn_total: number }>("SELECT balance, earned_total, withdrawn_total FROM cashback_wallets WHERE person_id = ?", [personId]),
    rows<Payout>("SELECT id, amount, inr_amount, method, address, status, reject_message, refund_status, tx_ref, processed_at, created_at FROM cashback_withdrawals WHERE person_id = ? ORDER BY id DESC LIMIT 20", [personId]),
    rows<LedgerRow>(
      `SELECT t.id, t.type, t.amount, t.lots, t.rate, t.note, t.withdrawal_id, p.email, t.created_at
       FROM cashback_transactions t LEFT JOIN cashback_participants p ON p.id = t.participant_id
       WHERE t.person_id = ? ORDER BY t.id DESC LIMIT 50`,
      [personId],
    ),
    getRules(),
    getBrokerAccounts(personId).then((a) => a.filter((x) => x.broker === "elefin")),
  ]);
  const joined = new Set(participants.map((p) => p.email));
  const lifetime = Number((await one<{ v: number }>("SELECT COALESCE(SUM(amount), 0) AS v FROM cashback_transactions WHERE person_id = ? AND type IN ('add', 'audit')", [personId]))?.v ?? 0);
  const pending = payouts.filter((p) => p.status === "pending");
  return {
    config,
    signupUrl: s["broker.elefin.signup_url"] || "",
    participants,
    unjoined: elefin.filter((a) => !joined.has(normalizeEmail(a.account_ref))).map((a) => ({ id: a.id, email: a.account_ref, name: a.name })),
    hasElefin: elefin.length > 0,
    wallet: { balance: Number(wallet?.balance ?? 0), earned: Number(wallet?.earned_total ?? 0), withdrawn: Number(wallet?.withdrawn_total ?? 0) },
    pendingAmount: pending.reduce((a, p) => a + Number(p.amount), 0),
    pending,
    payouts,
    ledger,
    rules,
    tierRate: tierRate(rules, lifetime, config.defaultRate),
    lifetime,
  };
}
export type CashbackOverview = Awaited<ReturnType<typeof cashbackOverview>>;

/** Rate an account earns now: its custom rate, else the person's tier. */
export const accountRate = (p: Pick<Participant, "rate_override">, tier: number) => (p.rate_override != null ? Number(p.rate_override) : tier);

/* ---------------------------------------------------------------- join */

export type JoinResult = { joined: string[]; notAffiliated: string[]; failed: string[]; taken: string[] };

/**
 * Joins every Elefin account linked to the person that isn't in cashback yet (or only `emails`).
 * Each account is checked with Elefin first: only accounts under the partner link can join.
 */
export async function joinCashback(personId: string, opts: { ip?: string | null; emails?: string[] } = {}): Promise<JoinResult> {
  const out: JoinResult = { joined: [], notAffiliated: [], failed: [], taken: [] };
  const s = await getSettings();
  const accounts = (await getBrokerAccounts(personId)).filter((a) => a.broker === "elefin" && (!opts.emails || opts.emails.includes(normalizeEmail(a.account_ref))));
  for (const a of accounts) {
    const email = normalizeEmail(a.account_ref);
    const existing = await one<{ id: string; person_id: string; status: string; broker_account_id: string | null }>("SELECT id, person_id, status, broker_account_id FROM cashback_participants WHERE email = ?", [email]);
    const moved = !!existing && String(existing.person_id) !== String(personId);
    // An account an admin disconnected from someone else (lib/member/remove.ts) can be joined by its new owner.
    if (existing && moved && !(existing.status === "left" && existing.broker_account_id == null)) {
      out.taken.push(email);
      await recordIncident({ source: "cashback", type: "account_taken", personId, reason: `Elefin ${email} is in cashback under person #${existing.person_id}`, details: { email, ownerId: existing.person_id } });
      continue;
    }
    if (existing && existing.status !== "left") continue;

    let lookup;
    try {
      lookup = await lookupClient(email, s);
    } catch (err) {
      out.failed.push(email);
      await recordIncident({ source: "cashback", type: "cashback_join_failed", personId, reason: err instanceof ElefinError ? err.message.slice(0, 200) : "Elefin lookup failed", details: { email }, error: err });
      continue;
    }
    if (!lookup.found || !lookup.client.affiliated) {
      out.notAffiliated.push(email);
      await recordIncident({ source: "cashback", type: "not_affiliated", personId, reason: `Elefin ${email} isn’t under the partner link`, details: { email, response: lookup.raw } });
      await logActivity({ source: "cashback", action: "cashback.join_rejected", actorType: "user", personId, target: `elefin:${email}`, summary: `Couldn’t join cashback with ${email}: not under the partner link`, ip: opts.ip });
      continue;
    }
    const c = lookup.client;
    const registered = c.registered_at ? c.registered_at.replace("T", " ").replace(/\.\d+/, "").replace("Z", "").slice(0, 19) : null;
    if (existing && moved) {
      // New owner: totals and the custom rate start over. What the previous owner earned stays in their wallet and ledger.
      await exec(
        `UPDATE cashback_participants SET person_id = ?, broker_account_id = ?, status = 'active', eligible_lots = 0, commission_total = 0, cashback_total = 0,
           applied_rate = NULL, rate_override = NULL, consent_at = UTC_TIMESTAMP(), last_trade_check_at = UTC_TIMESTAMP(), next_check_at = NULL, last_error = NULL, last_error_at = NULL
         WHERE id = ? AND status = 'left' AND broker_account_id IS NULL`,
        [personId, a.id, existing.id],
      );
    } else if (existing) {
      // Rejoining after leaving: start counting from now, never for the time away.
      await exec(
        "UPDATE cashback_participants SET status = 'active', consent_at = UTC_TIMESTAMP(), last_trade_check_at = UTC_TIMESTAMP(), next_check_at = NULL, last_error = NULL, broker_account_id = ? WHERE id = ?",
        [a.id, existing.id],
      );
    } else {
      await exec(
        `INSERT INTO cashback_participants (person_id, broker_account_id, email, client_id, name, country, referral_code, registered_at, logins, lots, deposits, withdrawals, net_deposit, consent_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())`,
        [
          personId,
          a.id,
          email,
          c.client_id ?? null,
          c.name ?? null,
          c.country ?? null,
          c.referral_code ?? null,
          registered,
          JSON.stringify(c.accounts?.logins ?? []),
          c.trading?.lots ?? null,
          c.funding?.deposits ?? null,
          c.funding?.withdrawals ?? null,
          c.funding?.net_deposit ?? null,
        ],
      );
    }
    out.joined.push(email);
    await logActivity({ source: "cashback", action: "cashback.joined", actorType: "user", personId, target: `elefin:${email}`, summary: `Joined cashback with Elefin ${email}`, details: { client_id: c.client_id }, ip: opts.ip });
  }
  return out;
}

/* ---------------------------------------------------------------- payouts */

export class PayoutError extends Error {}

export async function requestPayout(
  personId: string,
  input: { amount: unknown; method: unknown; address: unknown; phone: unknown },
  ip: string | null,
  config?: CashbackConfig,
) {
  const cfg = config ?? cashbackConfig(await getSettings("cashback."));
  const amount = Math.floor(Number(input.amount) * 100) / 100;
  const method = String(input.method ?? "") as Method;
  const address = String(input.address ?? "").trim();
  const phone = String(input.phone ?? "").replace(/[\s()-]/g, "");
  if (!cfg.methods.includes(method)) throw new PayoutError("Choose a payout method.");
  if (!METHODS[method].pattern.test(address)) throw new PayoutError(`That doesn’t look like a ${METHODS[method].label} address.`);
  if (!/^\+?\d{7,15}$/.test(phone)) throw new PayoutError("Enter a phone number we can reach you on.");
  if (!Number.isFinite(amount) || amount <= 0) throw new PayoutError("Enter the amount to withdraw.");
  if (amount < cfg.minWithdrawal) throw new PayoutError(`The minimum payout is $${cfg.minWithdrawal}.`);

  const joined = await one<{ n: number }>("SELECT COUNT(*) AS n FROM cashback_participants WHERE person_id = ? AND status <> 'left'", [personId]);
  if (!Number(joined?.n)) throw new PayoutError("Join cashback first.");

  const id = await transaction(async (tx) => {
    const w = await lockWallet(tx, personId);
    const open = await tx.one<{ id: string }>("SELECT id FROM cashback_withdrawals WHERE person_id = ? AND status = 'pending' LIMIT 1", [personId]);
    if (open) throw new PayoutError("You already have a payout waiting for review.");
    if (amount > Math.floor(w.balance * 100) / 100) throw new PayoutError("That’s more than your available balance.");
    const r = await tx.exec(
      "INSERT INTO cashback_withdrawals (person_id, amount, inr_amount, fx_rate, method, address, phone, status, ip) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)",
      [personId, amount, Math.round(amount * cfg.inrRate * 100) / 100, cfg.inrRate, method, address, phone, ip],
    );
    await move(tx, { personId, type: "withdraw", amount: -amount, withdrawalId: r.insertId, by: "member" });
    return r.insertId;
  });
  await logActivity({
    source: "cashback",
    action: "cashback.payout_requested",
    actorType: "user",
    personId,
    target: `payout:${id}`,
    summary: `Requested a $${amount.toFixed(2)} payout (${METHODS[method].label})`,
    details: { amount, method, address },
    ip,
  });
  return { id: String(id), amount };
}

export async function cancelPayout(personId: string, id: string | number, ip: string | null) {
  const amount = await transaction(async (tx) => {
    const w = await tx.one<{ id: string; amount: number; status: string }>("SELECT id, amount, status FROM cashback_withdrawals WHERE id = ? AND person_id = ? FOR UPDATE", [id, personId]);
    if (!w) throw new PayoutError("Payout not found.");
    if (w.status !== "pending") throw new PayoutError("This payout has already been processed.");
    await lockWallet(tx, personId);
    await tx.exec("UPDATE cashback_withdrawals SET status = 'cancelled', refund_status = 1, processed_by = 'member', processed_at = UTC_TIMESTAMP() WHERE id = ?", [id]);
    await move(tx, { personId, type: "refund", amount: Number(w.amount), withdrawalId: id, note: "Cancelled by you", by: "member" });
    return Number(w.amount);
  });
  await logActivity({ source: "cashback", action: "cashback.payout_cancelled", actorType: "user", personId, target: `payout:${id}`, summary: `Cancelled a $${amount.toFixed(2)} payout`, ip });
}
