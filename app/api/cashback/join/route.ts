import { getCashbackConfig } from "@/lib/cashback/config";
import { joinCashback } from "@/lib/cashback/member";
import { scalar } from "@/lib/db";
import { badOrigin, clientIp, fail, ok, readJson } from "@/lib/http";
import { handle } from "@/lib/member/checks";
import { getMember } from "@/lib/member/session";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Joins cashback with the member's linked Elefin account(s) after they accept the terms. */
export const POST = handle(async (req: Request) => {
  const bad = badOrigin(req);
  if (bad) return bad;
  const m = await getMember();
  if (!m) return fail("Please log in first.", 401, { code: "signed_out" });
  const body = await readJson<{ consent?: boolean; emails?: string[] }>(req);
  if (body.consent !== true) return fail("Please accept the cashback terms to join.");
  const cfg = await getCashbackConfig();
  if (!cfg.enabled) return fail("Cashback isn’t open to new members right now.", 403);
  const recent = await scalar("SELECT COUNT(*) FROM activity_log WHERE person_id = ? AND action IN ('cashback.joined', 'cashback.join_rejected') AND created_at > UTC_TIMESTAMP() - INTERVAL 1 MINUTE", [m.person.id]);
  if (recent >= 5) return fail("Please wait a minute and try again.", 429);

  const emails = Array.isArray(body.emails) ? body.emails.filter((e): e is string => typeof e === "string").map((e) => e.trim().toLowerCase()) : undefined;
  const r = await joinCashback(m.person.id, { ip: clientIp(req), emails });
  if (!r.joined.length) {
    if (r.failed.length) return fail("We couldn’t reach Elefin to check your account. Please try again in a few minutes.", 502, r);
    if (r.notAffiliated.length) return fail("Your Elefin account isn’t under Yash Gupta’s partner link, so it can’t earn cashback.", 409, { ...r, code: "not_affiliated" });
    if (r.taken.length) return fail("This Elefin account is already in cashback under another member. Please contact support.", 409, r);
    return fail("Connect your Elefin account first.", 400, { ...r, code: "no_account" });
  }
  return ok(r);
});
