import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { cookies, headers } from "next/headers";
import { exec, one, rows } from "../db";
import { logActivity } from "../log";
import type { Person } from "../people";
import { cookieName, cookieOpts } from "../auth/cookie";

/*
 * Website member session — the ONE login for "My account", 5X Traders community and exclusive videos.
 *
 * The cookie holds a random token; `member_sessions` stores only its SHA-256, so a leaked database can't
 * be replayed and an admin can revoke any session from /spaceship. Every sign-in / sign-out is written to
 * activity_log (source 'website', actions member.login / member.logout / member.sessions_revoked).
 */

export type LoginMethod = "email" | "elefin" | "xm" | "coinswitch" | "telegram";
export type MemberSession = { id: string; person_id: string; method: LoginMethod; email_verified: number; created_at: string; last_seen_at: string | null; expires_at: string };
export type Member = { session: MemberSession; person: Person };

const TTL_DAYS = 30;
const COOKIE = () => cookieName("yg_member");
const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");

async function requestMeta() {
  const h = await headers();
  const ip = (h.get("cf-connecting-ip") || h.get("x-forwarded-for") || h.get("x-real-ip") || "").split(",")[0].trim().slice(0, 64) || null;
  return { ip, ua: h.get("user-agent")?.slice(0, 255) ?? null };
}

/** Signs `personId` in on this browser (replacing any previous member session here). */
export async function createMemberSession(personId: string | number, method: LoginMethod, opts: { emailVerified?: boolean } = {}) {
  const jar = await cookies();
  const previous = jar.get(COOKIE())?.value;
  if (previous) await exec("UPDATE member_sessions SET revoked_at = UTC_TIMESTAMP(), revoked_by = 'member' WHERE token_hash = ? AND revoked_at IS NULL", [sha256(previous)]);

  const token = randomBytes(32).toString("hex");
  const { ip, ua } = await requestMeta();
  await exec(
    `INSERT INTO member_sessions (person_id, token_hash, method, email_verified, ip, user_agent, last_seen_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP() + INTERVAL ? DAY)`,
    [personId, sha256(token), method, opts.emailVerified ? 1 : 0, ip, ua, TTL_DAYS],
  );
  await exec("UPDATE people SET last_seen_at = UTC_TIMESTAMP() WHERE id = ?", [personId]);
  jar.set(COOKIE(), token, { ...cookieOpts(), maxAge: TTL_DAYS * 86400 });
  await logActivity({ source: "website", action: "member.login", actorType: "user", personId, summary: `Signed in with ${method}`, details: { method }, ip });
}

/** The signed-in member, or null. Blocked people are treated as signed out. */
export async function getMember(): Promise<Member | null> {
  const token = (await cookies()).get(COOKIE())?.value;
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const s = await one<MemberSession & { stale: number }>(
    `SELECT id, person_id, method, email_verified, created_at, last_seen_at, expires_at,
            (last_seen_at IS NULL OR last_seen_at < UTC_TIMESTAMP() - INTERVAL 5 MINUTE) AS stale
     FROM member_sessions WHERE token_hash = ? AND revoked_at IS NULL AND expires_at > UTC_TIMESTAMP()`,
    [sha256(token)],
  );
  if (!s) return null;
  const person = await one<Person>("SELECT * FROM people WHERE id = ?", [s.person_id]);
  if (!person || person.is_blocked) return null;
  if (Number(s.stale)) {
    await exec("UPDATE member_sessions SET last_seen_at = UTC_TIMESTAMP() WHERE id = ?", [s.id]);
    await exec("UPDATE people SET last_seen_at = UTC_TIMESTAMP() WHERE id = ?", [s.person_id]);
  }
  const { stale: _stale, ...session } = s;
  return { session, person };
}

/** Signs out this browser. */
export async function destroyMemberSession() {
  const jar = await cookies();
  const token = jar.get(COOKIE())?.value;
  if (token) {
    const s = await one<{ id: string; person_id: string }>("SELECT id, person_id FROM member_sessions WHERE token_hash = ? AND revoked_at IS NULL", [sha256(token)]);
    if (s) {
      await exec("UPDATE member_sessions SET revoked_at = UTC_TIMESTAMP(), revoked_by = 'member' WHERE id = ?", [s.id]);
      const { ip } = await requestMeta();
      await logActivity({ source: "website", action: "member.logout", actorType: "user", personId: s.person_id, summary: "Signed out", ip });
    }
  }
  jar.set(COOKIE(), "", { ...cookieOpts(), maxAge: 0 });
}

/** Marks the current session's email as confirmed (after an email code). */
export async function markSessionEmailVerified(sessionId: string) {
  await exec("UPDATE member_sessions SET email_verified = 1 WHERE id = ?", [sessionId]);
}

/** Signs a person out everywhere (admin action, or after a block). */
export async function revokeMemberSessions(personId: string | number, by: string) {
  const r = await exec("UPDATE member_sessions SET revoked_at = UTC_TIMESTAMP(), revoked_by = ? WHERE person_id = ? AND revoked_at IS NULL", [by.slice(0, 64), personId]);
  if (r.affectedRows) {
    await logActivity({ source: "spaceship", action: "admin.member_sessions_revoked", actorType: "admin", actorId: by, personId, summary: `Signed person #${personId} out of ${r.affectedRows} session(s)` });
  }
  return r.affectedRows;
}

/** Sessions of a person, newest first (for /spaceship and "My account"). */
export const memberSessions = (personId: string | number, limit = 20) =>
  rows<{ id: string; method: string; ip: string | null; user_agent: string | null; created_at: string; last_seen_at: string | null; expires_at: string; revoked_at: string | null; revoked_by: string | null }>(
    "SELECT id, method, ip, user_agent, created_at, last_seen_at, expires_at, revoked_at, revoked_by FROM member_sessions WHERE person_id = ? ORDER BY id DESC LIMIT ?",
    [personId, limit],
  );
