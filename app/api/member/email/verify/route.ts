import { badOrigin, clientIp, fail, ok, readJson } from "@/lib/http";
import { logActivity } from "@/lib/log";
import { handle } from "@/lib/member/checks";
import { completeEmailLogin } from "@/lib/member/emailLogin";
import { safeNext } from "@/lib/member/next";
import { checkMemberOtp } from "@/lib/member/otp";
import { isEmail, normalizeEmail } from "@/lib/people";

export const dynamic = "force-dynamic";

/** Member login, step 2: { email, code, next } → signed in (the person is found or created, see lib/member/emailLogin.ts). */
export const POST = handle(async (req: Request) => {
  const bad = badOrigin(req);
  if (bad) return bad;
  const body = await readJson<{ email?: unknown; code?: unknown; next?: unknown }>(req);
  const email = normalizeEmail(String(body.email ?? ""));
  if (!isEmail(email)) return fail("Your sign-in expired. Please enter your email again.", 400, { restart: true });
  const code = String(body.code ?? "").replace(/\D/g, "");
  if (code.length !== 6) return fail("Enter the 6-digit code.");
  const ip = clientIp(req);

  const check = await checkMemberOtp(email, code);
  if (!check.ok) {
    await logActivity({ source: "website", action: "member.otp_failed", actorType: "user", target: `email:${email}`, summary: check.error, ip });
    return fail(check.error);
  }
  const r = await completeEmailLogin(email, ip);
  if (!r.ok) {
    await logActivity({ source: "website", action: "member.login_blocked", actorType: "user", personId: r.personId, summary: `Blocked person tried to sign in with ${email}`, ip });
    return fail("Access for this account has been disabled. Please contact support.", 403, { code: "blocked" });
  }
  return ok({ step: "done", created: r.created, next: safeNext(body.next, "/account") });
});
