import { getCommunityStatus } from "@/lib/community/status";
import { fail, ok } from "@/lib/http";
import { recordIncident } from "@/lib/log";
import { getMember } from "@/lib/member/session";

export const dynamic = "force-dynamic";

/**
 * GET /api/community/status: the signed-in member's 5X Traders community status.
 * { ok, eligible, reason, discord: { enabled, joined, username, status }, telegram: { enabled, telegramLinked, joined, status }, botUsername }
 */
export async function GET() {
  const member = await getMember();
  if (!member) return fail("Please log in first.", 401);
  try {
    return ok(await getCommunityStatus(member.person));
  } catch (e) {
    await recordIncident({
      source: "vip_bot",
      type: "site_error",
      reason: `Community status failed: ${(e as Error).message}`.slice(0, 255),
      personId: member.person.id,
      error: e,
    });
    return fail(
      "Couldn’t load your community status. Please try again in a moment.",
      500,
    );
  }
}
