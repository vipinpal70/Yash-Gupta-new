import { getCashbackConfig } from "@/lib/cashback/config";
import { PayoutError, requestPayout } from "@/lib/cashback/member";
import { badOrigin, clientIp, fail, ok, readJson } from "@/lib/http";
import { recordIncident } from "@/lib/log";
import { handle } from "@/lib/member/checks";
import { getMember } from "@/lib/member/session";

export const dynamic = "force-dynamic";

/** Payout request: locks the amount from the wallet until an admin pays or rejects it. */
export const POST = handle(async (req: Request) => {
  const bad = badOrigin(req);
  if (bad) return bad;
  const m = await getMember();
  if (!m) return fail("Please log in first.", 401, { code: "signed_out" });
  const body = await readJson<{ amount?: unknown; method?: unknown; address?: unknown; phone?: unknown }>(req);
  try {
    const r = await requestPayout(m.person.id, { amount: body.amount, method: body.method, address: body.address, phone: body.phone }, clientIp(req), await getCashbackConfig());
    return ok(r);
  } catch (err) {
    if (err instanceof PayoutError) return fail(err.message);
    await recordIncident({ source: "cashback", type: "cashback_payout_error", personId: m.person.id, reason: "Payout request failed", error: err });
    return fail("We couldn’t submit your request. Please try again in a moment.", 500);
  }
});
