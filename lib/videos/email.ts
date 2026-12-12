import "server-only";
import { exec } from "../db";
import { recordIncident } from "../log";
import { getSettings, num, type Settings } from "../settings";

/*
 * Emails through Resend (email.resend_api_key, email.from_email, email.from_name). Every attempt is written
 * to email_log. Dev email mode (Spaceship → Settings → API keys: email.dev_mode + email.dev_email) sends every
 * email to the dev address instead, in production too; under `next dev`, DEV_EMAIL in .env.local does the same.
 */

/** Where every email goes instead of its real recipient right now, or null when emails go out normally. */
export function devEmailTarget(s: Settings): { email: string; source: "spaceship" | "env" } | null {
  const fromSpaceship = s["email.dev_mode"] === "1" ? (s["email.dev_email"] || "").trim() : "";
  if (fromSpaceship) return { email: fromSpaceship, source: "spaceship" };
  const fromEnv = process.env.NODE_ENV === "development" ? (process.env.DEV_EMAIL || "").trim() : "";
  return fromEnv ? { email: fromEnv, source: "env" } : null;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function otpEmailHtml(code: string, siteName: string, expiryMinutes: number, header?: string) {
  const digits = code
    .split("")
    .map(
      (d) =>
        `<td style="padding:0 4px"><div style="width:44px;height:56px;line-height:56px;border-radius:12px;background:#0b1220;color:#ffffff;font-size:28px;font-weight:700;text-align:center;font-family:'SF Mono',Menlo,Consolas,monospace">${d}</div></td>`,
    )
    .join("");
  return `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Your verification code</title></head>
<body style="margin:0;padding:0;background:#f5f6f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f6f9;padding:32px 16px">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border-radius:20px;overflow:hidden;border:1px solid #e5e8ee">
        <tr><td style="background:#0b1220;padding:26px 32px">
          <div style="color:#ffffff;font-size:19px;font-weight:700;letter-spacing:-0.01em">${esc(header?.trim() || siteName)}<span style="color:#f7931a">.</span></div>
        </td></tr>
        <tr><td style="padding:32px">
          <h1 style="margin:0 0 8px;font-size:22px;color:#0b1220">Your verification code</h1>
          <p style="margin:0 0 24px;color:#3a4356;font-size:15px;line-height:1.6">Use this code to confirm your email and unlock the exclusive mentorship videos from <strong style="color:#0b1220">${esc(siteName)}</strong>.</p>
          <table role="presentation" cellpadding="0" cellspacing="0" align="center" style="margin:0 auto 24px"><tr>${digits}</tr></table>
          <p style="margin:0 0 8px;color:#3a4356;font-size:14px;line-height:1.6">This code expires in <strong>${expiryMinutes} minutes</strong>.</p>
          <p style="margin:0;color:#6b7385;font-size:13px;line-height:1.6">If you didn't request this, you can safely ignore this email.</p>
        </td></tr>
        <tr><td style="padding:16px 32px;border-top:1px solid #e5e8ee;color:#6b7385;font-size:12px">&copy; ${new Date().getFullYear()} ${esc(siteName)}</td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;
}

/** Sends one email and logs it. Throws on failure (after logging and raising an incident). */
export async function sendEmail(purpose: string, to: string, subject: string, html: string, text: string, settings?: Settings) {
  const s = settings ?? (await getSettings());
  const key = s["email.resend_api_key"];
  const fromEmail = s["email.from_email"];
  const realTo = to;
  const fail = async (error: string) => {
    await exec("INSERT INTO email_log (purpose, to_email, subject, status, error) VALUES (?, ?, ?, 'failed', ?)", [purpose, realTo.slice(0, 191), subject.slice(0, 255), error.slice(0, 1000)]).catch(() => {});
    await recordIncident({ source: "videos", type: "email_failed", reason: error.slice(0, 255), details: { purpose, to: realTo } });
    throw new Error(error);
  };
  if (!key) return fail("The Resend API key isn’t set (Exclusive videos → Settings → Email)");
  if (!fromEmail) return fail("The From email isn’t set (Exclusive videos → Settings → Email)");

  // Dev email mode (Spaceship) or `next dev` + DEV_EMAIL: send everything to the dev address instead.
  const dev = devEmailTarget(s);
  if (dev) {
    subject = `[DEV → ${to}] ${subject}`;
    to = dev.email;
  }
  const fromName = (s["email.from_name"] || "").replace(/[<>"]/g, "").trim();
  const from = fromName ? `${fromName} <${fromEmail}>` : fromEmail;
  let res: Response;
  try {
    res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [to], subject, html, text }),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (e) {
    return fail(`Could not reach Resend: ${e instanceof Error ? e.message : e}`);
  }
  const body = (await res.json().catch(() => null)) as { id?: string; message?: string } | null;
  if (!res.ok) return fail(`Resend error (HTTP ${res.status}): ${body?.message ?? "unknown"}`);
  await exec("INSERT INTO email_log (purpose, to_email, subject, status, provider_id) VALUES (?, ?, ?, 'sent', ?)", [purpose, realTo.slice(0, 191), subject.slice(0, 255), body?.id ?? null]).catch(() => {});
  return body?.id ?? null;
}

export function sendOtpEmail(to: string, code: string, s: Settings, purpose = "videos_otp") {
  const expiry = num(s["email.otp_expiry_minutes"], 10) || 10;
  const site = s["site.name"] || "The Trader Circle";
  return sendEmail(
    purpose,
    to,
    `${code} is your verification code`,
    otpEmailHtml(code, site, expiry, s["email.header"]),
    `Use this code to confirm your email and unlock the exclusive videos from ${site}: ${code}\n\nIt expires in ${expiry} minutes. If you didn't request this, you can ignore this email.`,
    s,
  );
}
