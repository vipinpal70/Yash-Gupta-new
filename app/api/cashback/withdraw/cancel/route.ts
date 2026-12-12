import { cancelPayout, PayoutError } from "@/lib/cashback/member";
import { badOrigin, clientIp, fail, ok, readJson } from "@/lib/http";
import { recordIncident } from "@/lib/log";
import { handle } from "@/lib/member/checks";
import { getMember } from "@/lib/member/session";

export const dynamic = "force-dynamic";

/** Cancels the member's own pending payout and returns the amount to their balance. */
export const POST = handle(async (req: Request) => {
  const bad = badOrigin(req);
  if (bad) return bad;
  const m = await getMember();
  if (!m) return fail("Please log in first.", 401, { code: "signed_out" });
  const { id } = await readJson<{ id?: unknown }>(req);
  if (!/^\d+$/.test(String(id ?? ""))) return fail("Payout not found.");
  try {
    await cancelPayout(m.person.id, String(id), clientIp(req));
    return ok({});
  } catch (err) {
    if (err instanceof PayoutError) return fail(err.message);
    await recordIncident({ source: "cashback", type: "cashback_payout_error", personId: m.person.id, reason: "Cancelling a payout failed", error: err });
    return fail("We couldn’t cancel the payout. Please try again in a moment.", 500);
  }
});
