import { requireAdmin } from "@/lib/auth/admin";
import { fail, ok, readJson } from "@/lib/http";
import { getVipConfig } from "@/lib/vip/config";
import { moderatePerson, VIP_ACTIONS, type ModerationResult, type VipAction } from "@/lib/vip/moderation";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const MAX_PER_REQUEST = 25;

/**
 * POST { action: 'kick' | 'ban' | 'allow', personIds: string[], reason?: string, source?: 'members' | 'cleanup' }
 * Kicks from Inactivity cleanup need vip.cleanup; everything else needs vip.members.
 * The browser sends small chunks so it can show progress; people are handled one at a time
 * with a short pause to stay inside Discord's and Telegram's rate limits.
 */
export async function POST(request: Request) {
  const body = await readJson<{ action?: string; personIds?: unknown; reason?: unknown; source?: string }>(request);
  const action = String(body.action ?? "") as VipAction;
  const source = body.source === "cleanup" ? "cleanup" : "members";
  if (!VIP_ACTIONS.includes(action)) return fail("Unknown action");
  if (source === "cleanup" && action !== "kick") return fail("Inactivity cleanup can only kick");

  const { admin, response } = await requireAdmin(request, source === "cleanup" ? "vip.cleanup" : "vip.members");
  if (!admin) return response;

  const ids = [...new Set(Array.isArray(body.personIds) ? body.personIds.map(String) : [])].filter((id) => /^\d{1,20}$/.test(id));
  if (!ids.length) return fail("No members selected");
  if (ids.length > MAX_PER_REQUEST) return fail(`Send at most ${MAX_PER_REQUEST} people per request`);
  const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 255) : "";

  const config = await getVipConfig();
  const results: ModerationResult[] = [];
  for (const id of ids) {
    try {
      results.push(await moderatePerson(action, id, { admin, reason, source, config }));
    } catch (e) {
      results.push({ personId: id, label: `Person #${id}`, done: [], failed: [{ where: "Spaceship", error: (e as Error).message }], skipped: false });
    }
  }
  return ok({ results });
}
