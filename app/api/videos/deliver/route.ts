import { badOrigin, clientIp, fail, ok, readJson } from "@/lib/http";
import { logActivity } from "@/lib/log";
import { getSettings } from "@/lib/settings";
import { botStartUrl } from "@/lib/videos/config";
import { DeliveryError, deliverVideos } from "@/lib/videos/delivery";
import { deliveryBlockReason, getMember, memberLabel, memberVideos, setPendingVideos } from "@/lib/videos/members";
import { currentVideoMember, handle } from "@/lib/videos/route";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * Sends videos to the signed-in member's Telegram. body: { videoIds?: number[] } (omit for "Get all").
 * If the bot can't message them yet, the request is saved in product_access.pending_video_ids and the
 * response carries t.me/<bot>?start=video; the bot delivers them when the member presses Start.
 */
export const POST = handle(async (req: Request) => {
  const bad = badOrigin(req);
  if (bad) return bad;
  const cur = await currentVideoMember();
  if (!cur) return fail("Please log in first.", 401, { code: "signed_out" });
  const m = cur.video;
  if (!m) return fail("Your account is not eligible.", 403, { code: "not_eligible" });
  const block = deliveryBlockReason(m);
  if (block) return fail(block, 403);

  const body = await readJson<{ videoIds?: unknown }>(req);
  const videoIds = Array.isArray(body.videoIds) ? body.videoIds.map(Number).filter(Number.isInteger).slice(0, 200) : undefined;
  const s = await getSettings();
  if (!s["telegram.bot_token"]) return fail("Video delivery isn’t set up yet. Please try again later.", 503);
  const ip = clientIp(req);

  await logActivity({
    source: "videos",
    action: "videos.requested",
    actorType: "user",
    actorId: m.telegram_id,
    personId: m.person_id,
    telegramId: m.telegram_id,
    summary: videoIds ? `Requested ${videoIds.length} video(s) on the website` : "Requested all videos on the website",
    details: { videoIds: videoIds ?? "all" },
    ip,
  });

  try {
    const report = await deliverVideos(m, s, { videoIds, channel: "website", actor: { type: "user", id: m.telegram_id }, ip });
    const videos = await memberVideos((await getMember(m.person_id))!, s);
    if (report.sent === 0) return fail("We couldn’t deliver the videos right now. Please try again later or contact support.", 502, { report, videos });
    return ok({ report, videos });
  } catch (e) {
    if (e instanceof DeliveryError && e.code === "need_start") {
      const botUrl = botStartUrl(s);
      if (!botUrl) return fail("The Telegram bot isn’t configured yet. Please contact support.", 503);
      await setPendingVideos(m.person_id, e.pendingIds);
      await logActivity({
        source: "videos",
        action: "videos.delivery_pending",
        actorType: "user",
        actorId: m.telegram_id,
        personId: m.person_id,
        telegramId: m.telegram_id,
        summary: `${memberLabel(m)} hasn’t started the bot; ${e.pendingIds.length} video(s) saved for /start`,
        details: { pending: e.pendingIds },
        ip,
      });
      return fail(e.message, 409, { code: "need_start", botUrl });
    }
    if (e instanceof DeliveryError) return fail(e.message, e.code === "busy" ? 429 : 400);
    throw e;
  }
});
