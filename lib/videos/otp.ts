import "server-only";
import crypto from "crypto";
import { exec, one, scalar } from "../db";
import { num, type Settings } from "../settings";
import { sendOtpEmail } from "./email";

/*
 * Email OTP for Elefin visitors (otp_codes, purpose 'videos_email', target = lower-cased email).
 * Codes are stored hashed, expire (email.otp_expiry_minutes), allow 5 attempts, have a 60-second resend
 * cooldown and are limited to 5 per hour per email. Requesting a new code cancels the previous one.
 */

const PURPOSE = "videos_email";
export const RESEND_COOLDOWN_SECONDS = 60;
const MAX_PER_HOUR = 5;
export const MAX_ATTEMPTS = 5;

const hashCode = (email: string, code: string) => crypto.createHmac("sha256", process.env.SESSION_SECRET || "").update(`${PURPOSE}:${email}:${code}`).digest("hex");

export async function issueOtp(s: Settings, email: string, ip: string): Promise<{ ok: true } | { ok: false; error: string; retryAfter?: number }> {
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
  await sendOtpEmail(email, code, s);
  // Only the newest code works.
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

export async function checkOtp(email: string, code: string): Promise<{ ok: true } | { ok: false; error: string }> {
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
