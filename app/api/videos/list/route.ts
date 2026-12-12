import { fail, ok } from "@/lib/http";
import { getSettings } from "@/lib/settings";
import { redelivery } from "@/lib/videos/config";
import { deliveryBlockReason, memberVideos } from "@/lib/videos/members";
import { currentVideoMember, handle } from "@/lib/videos/route";

export const dynamic = "force-dynamic";

/** The signed-in member's videos with per-video availability. */
export const GET = handle(async () => {
  const cur = await currentVideoMember();
  if (!cur) return fail("Please log in first.", 401, { code: "signed_out" });
  if (!cur.video) return fail("Your account is not eligible.", 403, { code: "not_eligible" });
  const block = deliveryBlockReason(cur.video);
  if (block) return fail(block, 403, { code: cur.video.telegram_id ? "not_eligible" : "no_telegram" });
  const s = await getSettings();
  const r = redelivery(s);
  return ok({
    videos: await memberVideos(cur.video, s),
    allowRedelivery: r.allow,
    cooldownMinutes: r.cooldownMinutes,
    botUsername: (s["telegram.bot_username"] || "").replace(/^@/, ""),
  });
});
