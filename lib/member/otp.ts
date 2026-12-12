import "server-only";
import crypto from "crypto";
import { exec, one, scalar } from "../db";
import { num, type Settings } from "../settings";
import { sendEmail } from "../videos/email";

/*
 * Email codes for signing in / connecting an Elefin account (otp_codes, purpose 'member_email', target =
 * lower-cased email). Same rules as the videos codes: stored hashed, expire after email.otp_expiry_minutes,
 * 5 attempts, 60-second resend cooldown, 5 codes per hour per email, only the newest code works.
 * Sent through Resend (lib/videos/email.ts → email_log).
 */

const PURPOSE = "member_email";
export const RESEND_COOLDOWN_SECONDS = 60;
const MAX_PER_HOUR = 5;
const MAX_ATTEMPTS = 5;

const hashCode = (email: string, code: string) => crypto.createHmac("sha256", process.env.SESSION_SECRET || "").update(`${PURPOSE}:${email}:${code}`).digest("hex");
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function codeEmailHtml(code: string, siteName: string, expiryMinutes: number, header?: string) {
  const digits = code
    .split("")
    .map(
      (d) =>
        `<td style="padding:0 4px"><div style="width:44px;height:56px;line-height:56px;border-radius:12px;background:#0b1220;color:#ffffff;font-size:28px;font-weight:700;text-align:center;font-family:'SF Mono',Menlo,Consolas,monospace">${d}</div></td>`,
    )
    .join("");
  return `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Your sign-in code</title></head>
<body style="margin:0;padding:0;background:#f5f6f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f6f9;padding:32px 16px">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border-radius:20px;overflow:hidden;border:1px solid #e5e8ee">
        <tr><td style="background:#0b1220;padding:26px 32px">
          <div style="color:#ffffff;font-size:19px;font-weight:700;letter-spacing:-0.01em">${esc(header?.trim() || siteName)}<span style="color:#2563eb">.</span></div>
        </td></tr>
        <tr><td style="padding:32px">
          <h1 style="margin:0 0 8px;font-size:22px;color:#0b1220">Your sign-in code</h1>
          <p style="margin:0 0 24px;color:#3a4356;font-size:15px;line-height:1.6">Use this code to confirm your email and sign in to your <strong style="color:#0b1220">${esc(siteName)}</strong> member account.</p>
          <table role="presentation" cellpadding="0" cellspacing="0" align="center" style="margin:0 auto 24px"><tr>${digits}</tr></table>
          <p style="margin:0 0 8px;color:#3a4356;font-size:14px;line-height:1.6">This code expires in <strong>${expiryMinutes} minutes</strong>.</p>
          <p style="margin:0;color:#6b7385;font-size:13px;line-height:1.6">If you didn't try to sign in, you can safely ignore this email. Never share this code with anyone.</p>
        </td></tr>
        <tr><td style="padding:16px 32px;border-top:1px solid #e5e8ee;color:#6b7385;font-size:12px">&copy; ${new Date().getFullYear()} ${esc(siteName)}</td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;
}

export async function issueMemberOtp(s: Settings, email: string, ip: string): Promise<{ ok: true } | { ok: false; error: string; retryAfter?: number }> {
  const last = await one<{ age: number }>(
    "SELECT TIMESTAMPDIFF(SECOND, created_at, UTC_TIMESTAMP()) AS age FROM otp_codes WHERE purpose = ? AND target = ? ORDER BY id DESC LIMIT 1",
    [PURPOSE, email],
  );
  if (last && Number(last.age) < RESEND_COOLDOWN_SECONDS) {
    const retryAfter = RESEND_COOLDOWN_SECONDS - Number(last.age);
    return { ok: false, error: `Please wait ${retryAfter}s before requesting a new code.`, retryAfter };
  }
  const hour = await scalar("SELECT COUNT(*) FROM otp_codes WHERE purpose = ? AND target = ? AND created_at > UTC_TIMESTAMP() - INTERVAL 1 HOUR", [PURPOSE, email]);
  if (hour >= MAX_PER_HOUR) return { ok: false, error: "Too many codes requested. Try again in an hour." };

  const code = crypto.randomInt(0, 1_000_000).toString().padStart(6, "0");
  const expiry = num(s["email.otp_expiry_minutes"], 10) || 10;
  const site = s["site.name"] || "The Trader Circle";
  await sendEmail(
    "member_login",
    email,
    `${code} is your sign-in code`,
    codeEmailHtml(code, site, expiry, s["email.header"]),
    `Your ${site} sign-in code: ${code}\n\nIt expires in ${expiry} minutes. If you didn't try to sign in, you can ignore this email.`,
    s,
  );
  await exec("UPDATE otp_codes SET consumed_at = UTC_TIMESTAMP() WHERE purpose = ? AND target = ? AND consumed_at IS NULL", [PURPOSE, email]);
  await exec("INSERT INTO otp_codes (purpose, target, code_hash, expires_at, ip, created_at) VALUES (?, ?, ?, UTC_TIMESTAMP() + INTERVAL ? MINUTE, ?, UTC_TIMESTAMP())", [
    PURPOSE,
    email,
    hashCode(email, code),
    expiry,
    ip,
  ]);
  return { ok: true };
}

export async function checkMemberOtp(email: string, code: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const row = await one<{ id: string; code_hash: string; attempts: number; expired: number }>(
    `SELECT id, code_hash, attempts, (expires_at < UTC_TIMESTAMP()) AS expired
     FROM otp_codes WHERE purpose = ? AND target = ? AND consumed_at IS NULL ORDER BY id DESC LIMIT 1`,
    [PURPOSE, email],
  );
  if (!row) return { ok: false, error: "No active code. Request a new one." };
  if (Number(row.expired)) return { ok: false, error: "This code has expired. Request a new one." };
  if (row.attempts >= MAX_ATTEMPTS) return { ok: false, error: "Too many wrong attempts. Request a new code." };

  const a = Buffer.from(hashCode(email, code.trim()));
  const b = Buffer.from(row.code_hash);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    await exec("UPDATE otp_codes SET attempts = attempts + 1 WHERE id = ?", [row.id]);
    const left = MAX_ATTEMPTS - row.attempts - 1;
    return { ok: false, error: left > 0 ? `Incorrect code. ${left} attempt${left === 1 ? "" : "s"} left.` : "Too many wrong attempts. Request a new code." };
  }
  await exec("UPDATE otp_codes SET consumed_at = UTC_TIMESTAMP() WHERE id = ?", [row.id]);
  return { ok: true };
}
