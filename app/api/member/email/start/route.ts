import { badOrigin, clientIp, fail, ok, readJson } from "@/lib/http";
import { logActivity } from "@/lib/log";
import { handle } from "@/lib/member/checks";
import { emailOtpReady } from "@/lib/member/config";
import { findPersonForEmail } from "@/lib/member/emailLogin";
import { issueMemberOtp } from "@/lib/member/otp";
import { isEmail, normalizeEmail } from "@/lib/people";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

/**
 * Member login, step 1: { email } → a 6-digit code is emailed. The same answer is given for every address (known or
 * new, blocked or not) so the form can't be used to find out who's a member; blocks are enforced on verify.
 */
export const POST = handle(async (req: Request) => {
  const bad = badOrigin(req);
  if (bad) return bad;
  const s = await getSettings();
  if (!emailOtpReady(s)) return fail("Email sign-in isn’t available right now. Please try again later.", 503, { code: "unavailable" });
  const body = await readJson<{ email?: unknown }>(req);
  const email = normalizeEmail(String(body.email ?? ""));
  if (!isEmail(email)) return fail("Enter a valid email address.", 400, { field: "email" });
  const ip = clientIp(req);

  let sent: Awaited<ReturnType<typeof issueMemberOtp>>;
  try {
    sent = await issueMemberOtp(s, email, ip);
  } catch {
    return fail("We couldn’t send the email. Please try again in a few minutes.", 502);
  }
  // A cooldown still lets them type the code that was already sent.
  if (!sent.ok && !sent.retryAfter) return fail(sent.error, 429);
  if (sent.ok) {
    const person = await findPersonForEmail(email);
    await logActivity({ source: "website", action: "member.otp_sent", actorType: "user", personId: person?.id ?? null, target: `email:${email}`, summary: `Sign-in code sent to ${email}`, ip });
  }
  return ok({ step: "code", email, retryAfter: sent.ok ? 60 : (sent.retryAfter ?? 60) });
});
