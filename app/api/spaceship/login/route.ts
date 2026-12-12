import { createAdminSession, hashPassword, isLockedOut, recordLoginAttempt, verifyPassword } from "@/lib/auth/admin";
import { exec, one, scalar } from "@/lib/db";
import { badOrigin, clientIp, fail, ok, readJson } from "@/lib/http";
import { logActivity } from "@/lib/log";

export async function POST(request: Request) {
  const bad = badOrigin(request);
  if (bad) return bad;
  const body = await readJson<{ username?: string; password?: string; remember?: boolean }>(request);
  const username = String(body.username ?? "").trim();
  const password = String(body.password ?? "");
  const ip = clientIp(request);
  if (!username || !password) return fail("Enter your username and password.");

  // First run: the first account becomes the super admin.
  if ((await scalar("SELECT COUNT(*) FROM admins")) === 0) {
    if (!/^[a-zA-Z0-9_.-]{3,64}$/.test(username)) return fail("Username: 3–64 letters, numbers, dots, dashes or underscores.");
    if (password.length < 10) return fail("Use a password of at least 10 characters.");
    const r = await exec("INSERT INTO admins (username, password_hash, role) VALUES (?, ?, 'super')", [username, await hashPassword(password)]);
    await recordLoginAttempt(username, r.insertId, true, "first admin created", ip);
    await logActivity({ source: "spaceship", action: "admin.first_admin_created", actorType: "admin", actorId: username, summary: `First super admin “${username}” created`, ip });
    await createAdminSession({ id: r.insertId, session_version: 0 }, !!body.remember);
    return ok({});
  }

  if (await isLockedOut(username, ip)) {
    await recordLoginAttempt(username, null, false, "locked out", ip);
    return fail("Too many failed attempts. Try again in 15 minutes.", 429);
  }
  const a = await one<{ id: number; password_hash: string; session_version: number; is_active: number }>(
    "SELECT id, password_hash, session_version, is_active FROM admins WHERE username = ?",
    [username],
  );
  const valid = await verifyPassword(password, a?.password_hash ?? null);
  if (!a || !valid || !a.is_active) {
    await recordLoginAttempt(username, a?.id ?? null, false, !a ? "unknown user" : !valid ? "wrong password" : "deactivated", ip);
    return fail("Wrong username or password.", 401);
  }
  await exec("UPDATE admins SET last_login_at = UTC_TIMESTAMP(), last_login_ip = ? WHERE id = ?", [ip, a.id]);
  await recordLoginAttempt(username, a.id, true, null, ip);
  await createAdminSession({ id: a.id, session_version: Number(a.session_version) }, !!body.remember);
  return ok({});
}
