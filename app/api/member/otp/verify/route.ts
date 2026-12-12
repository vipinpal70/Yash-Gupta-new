import { badOrigin, clientIp, fail, readJson } from "@/lib/http";
import { logActivity } from "@/lib/log";
import { handle } from "@/lib/member/checks";
import { doneResponse } from "@/lib/member/flow";
import { finishLink, getPending, savePending } from "@/lib/member/link";
import { checkMemberOtp } from "@/lib/member/otp";
import { getMember } from "@/lib/member/session";

export const dynamic = "force-dynamic";

/** Elefin email code: { code } → the email is proven, the pending sign-in / connect is completed. */
export const POST = handle(async (req: Request) => {
  const bad = badOrigin(req);
  if (bad) return bad;
  const pending = await getPending();
  if (!pending || pending.proof !== "email" || !pending.email) return fail("Your sign-in expired. Please enter your email again.", 400, { restart: true });
  const body = await readJson<{ code?: string }>(req);
  const code = String(body.code ?? "").replace(/\D/g, "");
  if (code.length !== 6) return fail("Enter the 6-digit code.");
  const ip = clientIp(req);

  const actor = await getMember();
  if (pending.intent === "connect" && (!actor || String(actor.person.id) !== pending.actorId)) {
    await savePending(null);
    return fail("Please log in again to connect an account.", 401, { code: "signed_out" });
  }

  const check = await checkMemberOtp(pending.email, code);
  if (!check.ok) {
    await logActivity({ source: "website", action: "member.otp_failed", actorType: "user", personId: pending.ownerId ?? pending.actorId, target: `elefin:${pending.email}`, summary: check.error, ip });
    return fail(check.error);
  }
  await logActivity({ source: "website", action: "member.otp_verified", actorType: "user", personId: pending.ownerId ?? pending.actorId, target: `elefin:${pending.email}`, summary: `Email ${pending.email} confirmed with a code`, ip });

  const r = await finishLink({ ...pending, ip, via: "email code", emailVerified: true });
  await savePending(null);
  if (!r.ok) return r.response;
  return doneResponse(r, { intent: pending.intent, actor, next: pending.next });
});
