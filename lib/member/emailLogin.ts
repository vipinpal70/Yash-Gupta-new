import "server-only";
import { exec, one } from "../db";
import { logActivity } from "../log";
import { createPerson, getPerson, normalizeEmail, type Person } from "../people";
import { absorbPlaceholder } from "./merge";
import { createMemberSession } from "./session";

/*
 * Member login is email + a one-time code (lib/member/otp.ts). Broker accounts are connected afterwards, from
 * My account, to unlock products.
 *
 * Which person an email signs in as, so members from before email login keep their profile:
 *   1. the person whose profile email is this address;
 *   2. else the person whose Elefin account uses this address (owning the inbox proves it's theirs);
 *   3. else a new person.
 * People without an email (bot-created, XM / CoinSwitch-only) can still sign in with Telegram, or connect their old
 * broker account to fold their old profile into the new one (see foldIntoOwner).
 */

export async function findPersonForEmail(rawEmail: string): Promise<Person | null> {
  const email = normalizeEmail(rawEmail);
  const byProfile = await one<Person>(
    "SELECT * FROM people WHERE LOWER(TRIM(email)) = ? ORDER BY email_verified_at IS NULL, last_seen_at IS NULL, last_seen_at DESC, id DESC LIMIT 1",
    [email],
  );
  if (byProfile) return byProfile;
  const elefin = await one<{ person_id: string }>("SELECT person_id FROM broker_accounts WHERE broker = 'elefin' AND LOWER(account_ref) = ? LIMIT 1", [email]);
  return elefin ? getPerson(elefin.person_id) : null;
}

/** After the code was confirmed: the right person (created if new) is signed in on this browser. */
export async function completeEmailLogin(rawEmail: string, ip: string): Promise<{ ok: true; personId: string; created: boolean } | { ok: false; blocked: true; personId: string }> {
  const email = normalizeEmail(rawEmail);
  let person = await findPersonForEmail(email);
  let created = false;
  if (person?.is_blocked) return { ok: false, blocked: true, personId: String(person.id) };

  if (!person) {
    person = await createPerson("website", { email });
    created = true;
    await logActivity({ source: "website", action: "member.person_created", actorType: "user", personId: person.id, summary: `New member signed up with ${email}`, ip });
  }
  const personId = String(person.id);
  // The confirmed address becomes the profile email when there's none yet, and is marked verified when it matches.
  await exec(
    "UPDATE people SET email_verified_at = IF(email IS NULL OR LOWER(TRIM(email)) = ?, UTC_TIMESTAMP(), email_verified_at), email = COALESCE(email, ?), last_seen_at = UTC_TIMESTAMP() WHERE id = ?",
    [email, email, personId],
  );
  await createMemberSession(personId, "email", { emailVerified: true });
  await logActivity({ source: "website", action: "member.login", actorType: "user", personId, telegramId: person.telegram_id, summary: `Signed in with email ${email}`, ip });
  return { ok: true, personId, created };
}

/**
 * Connecting a broker account that belongs to another (older) profile, with strong proof of ownership (Elefin email
 * code or CoinSwitch SMS + PIN): the signed-in profile is folded into the older one, so history, product access and
 * the member's devices carry over. Only a bare website profile is folded (no Telegram, no Discord, not blocked, no
 * banned product); its confirmed login email becomes the older profile's email so the next email login finds it.
 */
export async function foldIntoOwner(memberId: string, ownerId: string, ip: string): Promise<boolean> {
  const member = await getPerson(memberId);
  if (!member) return false;
  const loginEmail = member.email_verified_at && member.email ? normalizeEmail(member.email) : null;
  const ok = await absorbPlaceholder(memberId, ownerId, "after connecting a broker account of the older profile");
  if (!ok) return false;
  if (loginEmail) await exec("UPDATE people SET email = ?, email_verified_at = UTC_TIMESTAMP() WHERE id = ?", [loginEmail, ownerId]);
  await logActivity({ source: "website", action: "member.profile_reclaimed", actorType: "user", personId: ownerId, summary: `Reclaimed this profile${loginEmail ? ` with ${loginEmail}` : ""}`, details: { from: memberId }, ip });
  return true;
}
