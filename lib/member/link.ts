import "server-only";
import type { ElefinClient } from "../brokers/elefin";
import { exec } from "../db";
import { fail } from "../http";
import { logActivity } from "../log";
import { BROKERS, createPerson, getBrokerAccount, getPerson, saveBrokerAccount, type Broker } from "../people";
import { getSealed, setSealed } from "../videos/session";
import { accountTaken, blockedPerson } from "./checks";
import { refreshAccess, type RefreshResult } from "./eligibility";
import { foldIntoOwner } from "./emailLogin";
import { createMemberSession } from "./session";

/*
 * Attaching a broker account to a person, after its ownership was proven:
 *   intent 'login'   → the account's owner (or a new person for a new account) is signed in on this browser
 *   intent 'connect' → the account is added to the signed-in person (refused when it belongs to someone else)
 *
 * When a second proof is needed (Elefin email code, or Telegram Login for accounts whose person has Telegram),
 * what was checked is kept in an encrypted 15-minute cookie ("pending") until the proof arrives.
 */

export type LinkIntent = "login" | "connect";
export type SaveData = Omit<Parameters<typeof saveBrokerAccount>[3], "raw" | "verified">;
export type PersonFields = { email?: string | null; phone?: string | null; full_name?: string | null; country?: string | null };

export type Pending = {
  intent: LinkIntent;
  broker: Broker;
  ref: string;
  /** The signed-in person when connecting. */
  actorId: string | null;
  /** Owner of the account when it was checked (null = new account). */
  ownerId: string | null;
  proof: "email" | "telegram";
  /** Elefin: the email the code goes to. */
  email?: string;
  /** Telegram confirmation: the Telegram ID that must log in. */
  telegramId?: string;
  save: SaveData;
  person: PersonFields;
  next: string;
};

const PENDING_COOKIE = "yg_member_pending";
const PENDING_TTL = 15 * 60;

export const savePending = (p: Pending | null) => setSealed(PENDING_COOKIE, p, PENDING_TTL);
export async function getPending(): Promise<Pending | null> {
  const p = await getSealed<Pending>(PENDING_COOKIE);
  return p && p.broker && p.ref && p.intent && p.proof ? p : null;
}

export type FinishResult = { ok: true; personId: string; created: boolean; connected: boolean; refresh: RefreshResult } | { ok: false; response: Response };

/** Saves the proven account on the right person, signs in (login), refreshes eligibility and logs it all. */
export async function finishLink(o: {
  intent: LinkIntent;
  broker: Broker;
  ref: string;
  actorId: string | null;
  ownerId: string | null;
  save: SaveData;
  raw?: unknown;
  person: PersonFields;
  ip: string;
  /** How ownership was proven, for the log ("email code", "Telegram", "SMS + PIN", "broker check"). */
  via: string;
  emailVerified?: boolean;
  phoneVerified?: boolean;
  prefetchedElefin?: ElefinClient;
}): Promise<FinishResult> {
  const existing = await getBrokerAccount(o.broker, o.ref);
  let personId: string;
  let created = false;

  if (o.intent === "connect") {
    if (!o.actorId) return { ok: false, response: fail("Please log in first.", 401, { code: "signed_out" }) };
    personId = o.actorId;
    if (existing && String(existing.person_id) !== o.actorId) {
      // The account is on an older profile. With strong proof that it's theirs, that profile is reclaimed: the
      // signed-in (bare, email-only) profile is folded into it, sessions included. Otherwise it's refused.
      const strong = ["email code", "SMS + PIN", "login email"].includes(o.via);
      if (!strong || !(await foldIntoOwner(o.actorId, String(existing.person_id), o.ip)))
        return { ok: false, response: await accountTaken(o.broker, o.ref, o.ip, String(existing.person_id), o.actorId) };
      personId = String(existing.person_id);
    }
  } else if (existing) {
    // The account changed hands between the check and the proof: start again.
    if (o.ownerId && String(existing.person_id) !== o.ownerId) return { ok: false, response: fail("Your sign-in expired. Please start again.", 409, { restart: true }) };
    personId = String(existing.person_id);
  } else {
    const p = await createPerson("website", o.person);
    personId = String(p.id);
    created = true;
    await logActivity({ source: "website", action: "member.person_created", actorType: "user", personId, summary: `New member from ${BROKERS[o.broker]} ${o.ref}`, ip: o.ip });
  }

  const person = await getPerson(personId);
  if (!person) return { ok: false, response: fail("Your session expired. Please log in again.", 401, { code: "signed_out" }) };
  if (person.is_blocked) return { ok: false, response: await blockedPerson(personId, o.ip, `${BROKERS[o.broker]} ${o.ref}`) };

  const saved = await saveBrokerAccount(personId, o.broker, o.ref, { ...o.save, raw: o.raw, verified: true });
  if (saved.result === "taken") return { ok: false, response: await accountTaken(o.broker, o.ref, o.ip, saved.ownerId, personId) };
  const connected = !existing;

  // What the broker told us fills empty profile fields; a confirmed email / phone is marked verified.
  const f = o.person;
  await exec("UPDATE people SET full_name = COALESCE(full_name, ?), country = COALESCE(country, ?) WHERE id = ?", [f.full_name ?? null, f.country ?? null, personId]);
  // MySQL applies SET left to right, so the *_verified_at test sees the old email / phone.
  if (f.email) {
    if (o.emailVerified)
      await exec("UPDATE people SET email_verified_at = IF(email IS NULL OR email = ?, UTC_TIMESTAMP(), email_verified_at), email = COALESCE(email, ?) WHERE id = ?", [f.email, f.email, personId]);
    else await exec("UPDATE people SET email = COALESCE(email, ?) WHERE id = ?", [f.email, personId]);
  }
  if (f.phone) {
    if (o.phoneVerified)
      await exec("UPDATE people SET phone_verified_at = IF(phone IS NULL OR phone = ?, UTC_TIMESTAMP(), phone_verified_at), phone = COALESCE(phone, ?) WHERE id = ?", [f.phone, f.phone, personId]);
    else await exec("UPDATE people SET phone = COALESCE(phone, ?) WHERE id = ?", [f.phone, personId]);
  }

  await logActivity({
    source: "website",
    action: connected ? "member.broker_connected" : "member.broker_verified",
    actorType: "user",
    actorId: person.telegram_id,
    personId,
    telegramId: person.telegram_id,
    target: `${o.broker}:${o.ref}`.slice(0, 191),
    summary: `${BROKERS[o.broker]} ${o.ref} ${connected ? "connected" : "verified"} (${o.intent === "login" ? "sign-in" : "My account"}, proven by ${o.via})`,
    details: { intent: o.intent, via: o.via },
    ip: o.ip,
  });

  if (o.intent === "login") await createMemberSession(personId, o.broker, { emailVerified: !!o.emailVerified });

  const refresh = await refreshAccess(personId, {
    source: "website",
    ip: o.ip,
    telegramId: person.telegram_id,
    prefetched: o.prefetchedElefin ? { accountId: saved.account.id, elefin: o.prefetchedElefin } : undefined,
  });
  return { ok: true, personId, created, connected, refresh };
}

/** Short per-product summary for the browser. */
export const productSummary = (r: RefreshResult) =>
  Object.fromEntries(Object.values(r.products).map((p) => [p.product, { eligible: p.eligible, reason: p.reason }])) as Record<"vip" | "videos", { eligible: boolean; reason: string | null }>;
