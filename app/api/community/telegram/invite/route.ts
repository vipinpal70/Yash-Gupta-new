import { communityEligibility } from "@/lib/community/status";
import { createPersonalInvite } from "@/lib/community/telegram";
import { one } from "@/lib/db";
import { badOrigin, clientIp, fail, ok } from "@/lib/http";
import { logActivity, recordIncident } from "@/lib/log";
import { getMember } from "@/lib/member/session";
import { personLabel } from "@/lib/people";
import { channelJoinReady, getVipConfig } from "@/lib/vip/config";

export const dynamic = "force-dynamic";

/**
 * POST /api/community/telegram/invite → { ok, url }
 * A personal join-request link to the private Telegram group, made with the community bot. The member taps it,
 * presses "Request to join", and the community bot approves them because their Telegram is linked and verified.
 */
export async function POST(req: Request) {
  const bad = badOrigin(req);
  if (bad) return bad;
  const member = await getMember();
  if (!member) return fail("Please log in first.", 401);
  const p = member.person;
  const c = await getVipConfig();
  if (!channelJoinReady(c))
    return fail("The Telegram group isn’t open right now.", 409);
  if (!p.telegram_id)
    return fail(
      "Connect your Telegram account first, so the community bot can recognise you.",
      409,
      { code: "telegram_not_linked" },
    );
  const elig = await communityEligibility(p);
  if (!elig.eligible)
    return fail(
      elig.reason ??
        "Your account isn’t eligible for the 5X Traders community yet.",
      403,
    );
  const inGroup = await one<{ status: string }>(
    "SELECT status FROM channel_members WHERE telegram_id = ? AND channel_id = ?",
    [p.telegram_id, c.channel.channelId],
  );
  if (inGroup?.status === "banned")
    return fail(
      "Your access to the Telegram group has been removed. If you think this is a mistake, please contact support.",
      403,
    );

  try {
    const { url, ttlMinutes } = await createPersonalInvite(c, {
      personId: p.id,
      telegramId: p.telegram_id,
    });
    await logActivity({
      source: "vip_bot",
      action: "vip.channel_link_created",
      actorType: "user",
      actorId: p.telegram_id,
      personId: p.id,
      telegramId: p.telegram_id,
      target: `channel:${c.channel.channelId}`,
      summary: `Personal Telegram group link created for ${personLabel(p)} (website, valid ${ttlMinutes} min)`,
      details: { via: "website", ttlMinutes },
      ip: clientIp(req),
    });
    return ok({ url });
  } catch (e) {
    await recordIncident({
      source: "vip_bot",
      type: "channel_unavailable",
      reason: (e as Error).message.slice(0, 255),
      personId: p.id,
      telegramId: p.telegram_id,
      details: { via: "website" },
      error: e,
    });
    return fail(
      "We couldn’t create your invite link right now. Please try again in a few minutes.",
      502,
    );
  }
}
