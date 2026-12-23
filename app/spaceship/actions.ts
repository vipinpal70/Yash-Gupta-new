"use server";

import { hashPassword, requireAdminAction, verifyPassword } from "@/lib/auth/admin";
import { testElefin } from "@/lib/brokers/elefin";
import { testXm } from "@/lib/brokers/xm";
import { exec, one } from "@/lib/db";
import { logAdmin } from "@/lib/log";
import { revokeMemberSessions } from "@/lib/member/session";
import { parsePermissions, PERMISSION_IDS, type Permission } from "@/lib/permissions";
import { setSettings } from "@/lib/settings";
import { back, checked, intOf, str } from "@/lib/spaceship/actions";
import { parseDay, parseTime } from "@/lib/newsletter/time.mjs";
import { getMe } from "@/lib/telegram";

/*
 * Server actions for the shared /spaceship pages (people, incidents, website, integrations, admins).
 * The VIP bot and exclusive videos sections have their own actions next to their pages.
 * Every action checks the admin's permission on the server and writes an activity_log row.
 */

/* ---------------------------------------------------------------- settings */

/**
 * Saves the setting keys listed in the hidden `_keys` field. `_perm` names the permission needed.
 * Checkboxes send `_cb_<key>` so an unticked box saves "0". Blank secret fields keep the stored value.
 */
export async function saveSettingsForm(form: FormData) {
  const path = str(form, "_path") || "/spaceship";
  const perm = str(form, "_perm") as Permission;
  const admin = await requireAdminAction(PERMISSION_IDS.includes(perm) ? perm : "admins.manage");
  const keys = str(form, "_keys").split(",").map((k) => k.trim()).filter(Boolean);
  const values: Record<string, string> = {};
  for (const k of keys) values[k] = form.get(`_cb_${k}`) !== null ? (checked(form, k) ? "1" : "0") : str(form, k);
  // Light checks so a typo can't break links or email sending.
  for (const [k, v] of Object.entries(values)) {
    if (!v) continue;
    if ((k.endsWith("_url") || k.endsWith(".api_base")) && !/^https?:\/\/[^\s]+$/i.test(v)) back(path, "err", "Links must start with https://");
    if (k === "site.public_url") values[k] = v.replace(/\/+$/, "");
    if (k.endsWith("from_email") && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) back(path, "err", "The From email isn’t a valid address");
    if (/^newsletter\.\w+_day$/.test(k) && parseDay(v) === null) back(path, "err", "Days are sun, mon, tue, wed, thu, fri or sat");
    if (/^newsletter\.\w+_time$/.test(k) && parseTime(v) === null) back(path, "err", "Times are 24-hour HH:MM in IST, e.g. 07:00");
    if (k === "newsletter.marathon_next_batch" && !/^\d{4}-\d{2}-\d{2}$/.test(v)) back(path, "err", "The batch date must be YYYY-MM-DD, e.g. 2027-01-18");
    if (k === "newsletter.preview_emails" && !v.split(/[\s,;]+/).filter(Boolean).every((x) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x))) back(path, "err", "Preview addresses must be emails separated by commas");
  }
  const changed = await setSettings(values, admin.username);
  if (changed.length) await logAdmin(admin, "settings_saved", `Changed ${changed.join(", ")}`, { target: "settings", details: { keys: changed } });
  back(path, "ok", changed.length ? "Saved" : "Nothing changed");
}

/* ---------------------------------------------------------------- integrations */

export async function testBroker(form: FormData) {
  await requireAdminAction();
  const broker = str(form, "broker");
  const path = "/spaceship/integrations/brokers";
  let msg = "Unknown broker";
  try {
    if (broker === "elefin") msg = `Elefin connected: ${(await testElefin()).clients.toLocaleString("en-US")} clients under the partner link`;
    if (broker === "xm") msg = `XM connected: ${(await testXm()).tradesToday} trades today`;
  } catch (e) {
    back(path, "err", (e as Error).message);
  }
  back(path, broker === "elefin" || broker === "xm" ? "ok" : "err", msg);
}

export async function testTelegramBot() {
  const admin = await requireAdminAction("telegram.edit");
  const path = "/spaceship/videos/settings";
  const { getSetting } = await import("@/lib/settings");
  let msg: string;
  try {
    const me = await getMe(await getSetting("telegram.bot_token"));
    await setSettings({ "telegram.bot_username": me.username }, admin.username);
    msg = `Connected to @${me.username}`;
  } catch (e) {
    back(path, "err", `Telegram: ${(e as Error).message}`);
  }
  back(path, "ok", msg);
}

/* ---------------------------------------------------------------- people */

export async function setPersonBlocked(form: FormData) {
  const admin = await requireAdminAction("people.manage");
  const id = str(form, "id");
  const block = str(form, "block") === "1";
  const reason = str(form, "reason").slice(0, 255) || null;
  const path = str(form, "_path") || `/spaceship/people/${id}`;
  await exec(
    block
      ? "UPDATE people SET is_blocked = 1, blocked_reason = ?, blocked_at = UTC_TIMESTAMP(), blocked_by = ? WHERE id = ?"
      : "UPDATE people SET is_blocked = 0, blocked_reason = NULL, blocked_at = NULL, blocked_by = ? WHERE id = ?",
    block ? [reason, admin.username, id] : [admin.username, id],
  );
  await logAdmin(admin, block ? "person_blocked" : "person_unblocked", `${block ? "Blocked" : "Unblocked"} person #${id}${reason ? `: ${reason}` : ""}`, { personId: id });
  // A blocked person is signed out of the website everywhere (getMember already refuses them; this ends the sessions).
  const signedOut = block ? await revokeMemberSessions(id, admin.username) : 0;
  back(path, "ok", block ? `Blocked everywhere${signedOut ? ` and signed out of ${signedOut} website session${signedOut === 1 ? "" : "s"}` : ""}` : "Unblocked");
}

export async function savePersonNotes(form: FormData) {
  const admin = await requireAdminAction("people.manage");
  const id = str(form, "id");
  await exec("UPDATE people SET admin_notes = ? WHERE id = ?", [String(form.get("notes") ?? "").slice(0, 5000) || null, id]);
  await logAdmin(admin, "person_notes", `Updated notes on person #${id}`, { personId: id });
  back(`/spaceship/people/${id}`, "ok", "Notes saved");
}

/* ---------------------------------------------------------------- incidents */

export async function setIncidentStatus(form: FormData) {
  const admin = await requireAdminAction("incidents.manage");
  const ids = form.getAll("id").map(String).filter((x) => /^\d+$/.test(x));
  const status = str(form, "status");
  const note = str(form, "note").slice(0, 2000) || null;
  const path = str(form, "_path") || "/spaceship/incidents";
  if (!ids.length || !["open", "resolved", "ignored"].includes(status)) back(path, "err", "Nothing to update");
  await exec(
    status === "open"
      ? "UPDATE incidents SET status = 'open', resolved_by = NULL, resolved_at = NULL, resolution_note = NULL WHERE id IN (?)"
      : "UPDATE incidents SET status = ?, resolved_by = ?, resolved_at = UTC_TIMESTAMP(), resolution_note = COALESCE(?, resolution_note) WHERE id IN (?)",
    status === "open" ? [ids] : [status, admin.username, note, ids],
  );
  await logAdmin(admin, `incident_${status}`, `Marked ${ids.length} incident(s) ${status}`, { target: `incidents:${ids.join(",")}`.slice(0, 191), details: { note } });
  back(path, "ok", `${ids.length} incident${ids.length === 1 ? "" : "s"} marked ${status}`);
}

/* ---------------------------------------------------------------- website: partners */

export async function savePartner(form: FormData) {
  const admin = await requireAdminAction("website.content");
  const id = intOf(form, "id");
  const path = "/spaceship/website/partners";
  const name = str(form, "name").slice(0, 120);
  const url = str(form, "url");
  const kind = str(form, "kind") === "prop" ? "prop" : "broker";
  if (!name) back(path, "err", "A partner needs a name");
  if (!/^https?:\/\//i.test(url)) back(path, "err", "The link must start with https://");
  const logo = str(form, "logo_url");
  if (logo && !/^(https?:\/\/|\/)/i.test(logo)) back(path, "err", "The logo must be a full URL or a /path");
  const values = [kind, name, str(form, "code").slice(0, 60) || null, url.slice(0, 500), logo || null, str(form, "description").slice(0, 500) || null, intOf(form, "sort_order"), checked(form, "is_active") ? 1 : 0];
  if (id) await exec("UPDATE partners SET kind=?, name=?, code=?, url=?, logo_url=?, description=?, sort_order=?, is_active=? WHERE id=?", [...values, id]);
  else await exec("INSERT INTO partners (kind, name, code, url, logo_url, description, sort_order, is_active) VALUES (?,?,?,?,?,?,?,?)", values);
  await logAdmin(admin, id ? "partner_updated" : "partner_created", `${id ? "Updated" : "Added"} partner ${name}`, { target: `partner:${name}` });
  back(path, "ok", id ? "Partner saved" : "Partner added");
}

export async function deletePartner(form: FormData) {
  const admin = await requireAdminAction("website.content");
  const id = intOf(form, "id");
  const p = await one<{ name: string }>("SELECT name FROM partners WHERE id = ?", [id]);
  await exec("DELETE FROM partners WHERE id = ?", [id]);
  await logAdmin(admin, "partner_deleted", `Deleted partner ${p?.name ?? id}`, { target: `partner:${id}` });
  back("/spaceship/website/partners", "ok", "Partner deleted");
}

/* ---------------------------------------------------------------- admins */

const ROLE_SET = ["super", "readonly", "custom"];

export async function createAdmin(form: FormData) {
  const admin = await requireAdminAction("admins.manage");
  const path = "/spaceship/admins";
  const username = str(form, "username");
  const password = String(form.get("password") ?? "");
  const role = str(form, "role");
  if (!/^[a-zA-Z0-9_.-]{3,64}$/.test(username)) back(path, "err", "Username: 3–64 letters, numbers, dots, dashes or underscores");
  if (password.length < 10) back(path, "err", "Use a password of at least 10 characters");
  if (!ROLE_SET.includes(role)) back(path, "err", "Pick a role");
  const perms = form.getAll("perm").map(String).filter((p) => (PERMISSION_IDS as string[]).includes(p));
  try {
    await exec("INSERT INTO admins (username, display_name, password_hash, role, permissions, created_by) VALUES (?, ?, ?, ?, ?, ?)", [
      username,
      str(form, "display_name") || null,
      await hashPassword(password),
      role,
      JSON.stringify(role === "custom" ? perms : []),
      admin.id,
    ]);
  } catch (e) {
    back(path, "err", (e as { code?: string }).code === "ER_DUP_ENTRY" ? "That username is taken" : (e as Error).message);
  }
  await logAdmin(admin, "admin_created", `Added admin ${username} (${role})`, { target: `admin:${username}`, details: { perms } });
  back(path, "ok", `Admin ${username} added`);
}

export async function updateAdmin(form: FormData) {
  const admin = await requireAdminAction("admins.manage");
  const path = "/spaceship/admins";
  const id = intOf(form, "id");
  const target = await one<{ id: number; username: string; role: string; permissions: string | null; is_active: number }>(
    "SELECT id, username, role, permissions, is_active FROM admins WHERE id = ?",
    [id],
  );
  if (!target) back(path, "err", "Admin not found");
  // Your own role, permissions and status are frozen: another super admin has to change them.
  const self = target!.id === admin.id;
  const role = self ? target!.role : str(form, "role");
  if (!ROLE_SET.includes(role)) back(path, "err", "Pick a role");
  const active = self ? 1 : checked(form, "is_active") ? 1 : 0;
  if (!self && target!.role === "super" && (role !== "super" || !active)) {
    const supers = await one<{ n: number }>("SELECT COUNT(*) AS n FROM admins WHERE role = 'super' AND is_active = 1 AND id <> ?", [id]);
    if (!Number(supers?.n)) back(path, "err", "There must always be at least one active super admin");
  }
  const perms = self
    ? parsePermissions(target!.permissions)
    : form.getAll("perm").map(String).filter((p) => (PERMISSION_IDS as string[]).includes(p));
  const password = String(form.get("password") ?? "");
  if (password && password.length < 10) back(path, "err", "Use a password of at least 10 characters");
  await exec(
    `UPDATE admins SET display_name = ?, role = ?, permissions = ?, is_active = ?
       ${password ? ", password_hash = ?" : ""}, session_version = session_version + ? WHERE id = ?`,
    [str(form, "display_name") || null, role, JSON.stringify(role === "custom" ? perms : []), active, ...(password ? [await hashPassword(password)] : []), password || !active ? 1 : 0, id],
  );
  await logAdmin(admin, "admin_updated", `Updated admin ${target!.username}${password ? " (password reset)" : ""}`, { target: `admin:${target!.username}`, details: { role, perms, active } });
  back(path, "ok", `Saved ${target!.username}`);
}

export async function deleteAdmin(form: FormData) {
  const admin = await requireAdminAction("admins.manage");
  const path = "/spaceship/admins";
  const id = intOf(form, "id");
  if (id === admin.id) back(path, "err", "You can’t delete yourself");
  const target = await one<{ username: string; role: string }>("SELECT username, role FROM admins WHERE id = ?", [id]);
  if (!target) back(path, "err", "Admin not found");
  if (target!.role === "super") {
    const supers = await one<{ n: number }>("SELECT COUNT(*) AS n FROM admins WHERE role = 'super' AND is_active = 1 AND id <> ?", [id]);
    if (!Number(supers?.n)) back(path, "err", "There must always be at least one super admin");
  }
  await exec("DELETE FROM admins WHERE id = ?", [id]);
  await logAdmin(admin, "admin_deleted", `Deleted admin ${target!.username}`, { target: `admin:${target!.username}` });
  back(path, "ok", `Deleted ${target!.username}`);
}

export async function changeMyPassword(form: FormData) {
  const admin = await requireAdminAction();
  const path = "/spaceship/account";
  const current = String(form.get("current") ?? "");
  const next = String(form.get("next") ?? "");
  if (next.length < 10) back(path, "err", "Use a new password of at least 10 characters");
  if (next !== String(form.get("confirm") ?? "")) back(path, "err", "The new passwords don’t match");
  const row = await one<{ password_hash: string }>("SELECT password_hash FROM admins WHERE id = ?", [admin.id]);
  if (!(await verifyPassword(current, row?.password_hash ?? null))) back(path, "err", "Your current password is wrong");
  await exec("UPDATE admins SET password_hash = ?, session_version = session_version + 1 WHERE id = ?", [await hashPassword(next), admin.id]);
  await logAdmin(admin, "password_changed", `${admin.username} changed their password`, { target: `admin:${admin.username}` });
  // The session version changed, so this session is signed out too.
  back("/spaceship/login", "ok", "Password changed. Log in again.");
}
