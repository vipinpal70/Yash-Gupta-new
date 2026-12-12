import { badOrigin, clientIp, fail, ok } from "@/lib/http";
import { logActivity } from "@/lib/log";
import { handle } from "@/lib/member/checks";
import { getPending } from "@/lib/member/link";
import { issueMemberOtp } from "@/lib/member/otp";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

/** Sends a new sign-in code to the pending Elefin email (60 s cooldown, 5 per hour per email). */
export const POST = handle(async (req: Request) => {
  const bad = badOrigin(req);
  if (bad) return bad;
  const pending = await getPending();
  if (!pending || pending.proof !== "email" || !pending.email) return fail("Your sign-in expired. Please enter your email again.", 400, { restart: true });
  const ip = clientIp(req);
  let r: Awaited<ReturnType<typeof issueMemberOtp>>;
  try {
    r = await issueMemberOtp(await getSettings(), pending.email, ip);
  } catch {
    return fail("We couldn’t send the verification email. Please try again in a few minutes.", 502);
  }
  if (!r.ok) return fail(r.error, 429, { retryAfter: r.retryAfter });
  await logActivity({ source: "website", action: "member.otp_sent", actorType: "user", personId: pending.ownerId ?? pending.actorId, target: `elefin:${pending.email}`, summary: `New sign-in code sent to ${pending.email}`, ip });
  return ok({});
});
