import "server-only";
import type { Tx } from "../db";

/*
 * Every wallet change goes through move(): one cashback_transactions row plus the matching wallet update,
 * inside the caller's transaction. Lock the wallet first (lockWallet) when the move depends on the balance.
 */

export type TxType = "add" | "refer" | "audit" | "withdraw" | "refund";

export type Wallet = { person_id: string; balance: number; earned_total: number; withdrawn_total: number };

/** The person's wallet row, created if missing, locked FOR UPDATE until the transaction ends. */
export async function lockWallet(tx: Tx, personId: string | number): Promise<Wallet> {
  await tx.exec("INSERT IGNORE INTO cashback_wallets (person_id) VALUES (?)", [personId]);
  const w = await tx.one<Wallet>("SELECT person_id, balance, earned_total, withdrawn_total FROM cashback_wallets WHERE person_id = ? FOR UPDATE", [personId]);
  return { person_id: String(personId), balance: Number(w?.balance ?? 0), earned_total: Number(w?.earned_total ?? 0), withdrawn_total: Number(w?.withdrawn_total ?? 0) };
}

export async function move(
  tx: Tx,
  m: {
    personId: string | number;
    type: TxType;
    amount: number;
    participantId?: string | number | null;
    withdrawalId?: string | number | null;
    note?: string | null;
    by: string;
  },
) {
  const earned = m.type === "add" || m.type === "refer" || m.type === "audit" ? m.amount : 0;
  await tx.exec("INSERT IGNORE INTO cashback_wallets (person_id) VALUES (?)", [m.personId]);
  await tx.exec("UPDATE cashback_wallets SET balance = balance + ?, earned_total = earned_total + ? WHERE person_id = ?", [m.amount, earned, m.personId]);
  const r = await tx.exec(
    "INSERT INTO cashback_transactions (person_id, participant_id, type, amount, withdrawal_id, note, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)",
    [m.personId, m.participantId ?? null, m.type, m.amount, m.withdrawalId ?? null, m.note?.slice(0, 255) ?? null, m.by.slice(0, 64)],
  );
  return r.insertId;
}
