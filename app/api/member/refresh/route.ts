import { scalar } from "@/lib/db";
import { badOrigin, clientIp, fail, ok } from "@/lib/http";
import { handle } from "@/lib/member/checks";
import { refreshAccess } from "@/lib/member/eligibility";
import { productSummary } from "@/lib/member/link";
import { getMember } from "@/lib/member/session";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** "Refresh eligibility": re-checks every connected broker account for every product (max 3 a minute). */
export const POST = handle(async (req: Request) => {
  const bad = badOrigin(req);
  if (bad) return bad;
  const m = await getMember();
  if (!m) return fail("Please log in first.", 401, { code: "signed_out" });
  const recent = await scalar(
    "SELECT COUNT(*) FROM activity_log WHERE person_id = ? AND action = 'member.access_refreshed' AND created_at > UTC_TIMESTAMP() - INTERVAL 1 MINUTE",
    [m.person.id],
  );
  if (recent >= 3) return fail("You just refreshed. Please wait a minute and try again.", 429);
  const r = await refreshAccess(m.person.id, { source: "website", ip: clientIp(req), telegramId: m.person.telegram_id });
  return ok({ products: productSummary(r), checkFailed: r.errors.length > 0 });
});
