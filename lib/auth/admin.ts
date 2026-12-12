import "server-only";
import bcrypt from "bcryptjs";
import { jwtVerify, SignJWT } from "jose";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { exec, one, scalar } from "../db";
import { badOrigin, fail } from "../http";
import { can, parsePermissions, type Permission, type Role } from "../permissions";
import { cookieName as baseCookieName, cookieOpts } from "./cookie";

/*
 * /spaceship sessions: a signed JWT cookie holding the admin id and their session_version.
 * Every request re-reads the admin from the database, so role / permission changes apply at once,
 * and bumping session_version (password change, deactivation) signs that admin out everywhere.
 */

export type AdminSession = { id: number; username: string; displayName: string | null; role: Role; permissions: Permission[] };

const TTL_SECONDS = 12 * 60 * 60;
const REMEMBER_SECONDS = 30 * 24 * 60 * 60;
const cookieName = () => baseCookieName("yg_admin");

function secret() {
  const s = process.env.SESSION_SECRET || "";
  if (s.length < 32) throw new Error("SESSION_SECRET must be set (32+ characters)");
  return new TextEncoder().encode(s);
}

export const hashPassword = (password: string) => bcrypt.hash(password, 12);

let dummyHash: string | null = null;
/** bcrypt compare; also runs for unknown users so timing doesn't reveal usernames. */
export async function verifyPassword(password: string, stored: string | null) {
  dummyHash ??= bcrypt.hashSync("not-a-real-password", 12);
  const ok = await bcrypt.compare(password, stored && stored.startsWith("$2") ? stored : dummyHash);
  return ok && !!stored;
}

export async function createAdminSession(admin: { id: number; session_version: number }, remember: boolean) {
  const maxAge = remember ? REMEMBER_SECONDS : TTL_SECONDS;
  const token = await new SignJWT({ sv: admin.session_version })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(String(admin.id))
    .setIssuedAt()
    .setExpirationTime(`${maxAge}s`)
    .sign(secret());
  (await cookies()).set(cookieName(), token, { ...cookieOpts(), ...(remember ? { maxAge } : {}) });
}

export async function destroyAdminSession() {
  (await cookies()).set(cookieName(), "", { ...cookieOpts(), maxAge: 0 });
}

type AdminRow = { id: number; username: string; display_name: string | null; role: string; permissions: string | null; session_version: number; is_active: number };

export async function getAdmin(): Promise<AdminSession | null> {
  const token = (await cookies()).get(cookieName())?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret());
    const a = await one<AdminRow>("SELECT id, username, display_name, role, permissions, session_version, is_active FROM admins WHERE id = ?", [Number(payload.sub)]);
    if (!a || !a.is_active || Number(a.session_version) !== Number(payload.sv)) return null;
    const role = (["super", "readonly", "custom"].includes(a.role) ? a.role : "readonly") as Role;
    return { id: Number(a.id), username: a.username, displayName: a.display_name, role, permissions: parsePermissions(a.permissions) };
  } catch {
    return null;
  }
}

/** For server components: redirects to the login page when signed out. */
export async function requireAdminPage(): Promise<AdminSession> {
  const a = await getAdmin();
  if (!a) redirect("/spaceship/login");
  return a;
}

/** For server actions: signed-in admin who holds `perm` (if given), otherwise throws. */
export async function requireAdminAction(perm?: Permission | "admins.manage"): Promise<AdminSession> {
  const a = await getAdmin();
  if (!a) redirect("/spaceship/login");
  if (perm && !can(a, perm)) throw new Error("You don’t have permission to do that.");
  return a;
}

/** For API routes: { admin } or { response } with the error to return. */
export async function requireAdmin(request: Request, perm?: Permission | "admins.manage") {
  const bad = badOrigin(request);
  if (bad) return { admin: null, response: bad } as const;
  const admin = await getAdmin();
  if (!admin) return { admin: null, response: fail("Admin login required", 401) } as const;
  if (perm && !can(admin, perm)) return { admin: null, response: fail("You don’t have permission to do that.", 403) } as const;
  return { admin, response: null } as const;
}

/* -------------------------------------------------- login attempts / lock-out */

const MAX_FAILS = 5;
const LOCK_MINUTES = 15;

/** Locked after 5 failed attempts for one username, or 20 from one IP, within 15 minutes. */
export async function isLockedOut(username: string, ip: string) {
  const [byUser, byIp] = await Promise.all([
    scalar("SELECT COUNT(*) FROM admin_login_attempts WHERE success = 0 AND username = ? AND created_at > UTC_TIMESTAMP() - INTERVAL ? MINUTE", [username, LOCK_MINUTES]),
    scalar("SELECT COUNT(*) FROM admin_login_attempts WHERE success = 0 AND ip = ? AND created_at > UTC_TIMESTAMP() - INTERVAL ? MINUTE", [ip, LOCK_MINUTES]),
  ]);
  return byUser >= MAX_FAILS || byIp >= MAX_FAILS * 4;
}

export async function recordLoginAttempt(username: string, adminId: number | null, success: boolean, reason: string | null, ip: string) {
  const ua = (await headers()).get("user-agent")?.slice(0, 255) ?? null;
  await exec("INSERT INTO admin_login_attempts (username, admin_id, success, reason, ip, user_agent) VALUES (?, ?, ?, ?, ?, ?)", [
    username.slice(0, 64),
    adminId,
    success ? 1 : 0,
    reason,
    ip,
    ua,
  ]);
}
