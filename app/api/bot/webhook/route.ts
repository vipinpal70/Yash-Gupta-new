import { timingSafeEqual } from "node:crypto";
import { after, NextResponse } from "next/server";
import { requestOrigin } from "@/lib/community/origin";
import { handleVideoBotUpdate, type TgUpdate } from "@/lib/community/videoBot";
import { recordIncident } from "@/lib/log";
import { getSettings } from "@/lib/settings";
import { normalizeUrl } from "@/lib/vip/config";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

function secretMatches(expected: string, given: string | null) {
  if (!expected || !given || expected.startsWith("off-")) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * POST /api/bot/webhook: updates for the VIDEO DELIVERY bot (telegram.bot_token), see docs/bot-rewrite/videos.md.
 * Connected from Spaceship → Settings → Telegram bots. Every request must carry telegram.webhook_secret in
 * X-Telegram-Bot-Api-Secret-Token. We answer Telegram straight away (so it doesn't retry) and handle the update after.
 */
export async function POST(req: Request) {
  const s = await getSettings();
  if (!secretMatches(s["telegram.webhook_secret"] ?? "", req.headers.get("x-telegram-bot-api-secret-token"))) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  const update = (await req.json().catch(() => null)) as TgUpdate | null;
  if (update && typeof update.update_id === "number") {
    const origin = normalizeUrl(s["site.public_url"] || "") || requestOrigin(req);
    after(() =>
      handleVideoBotUpdate(update, s, origin).catch((e) =>
        recordIncident({ source: "videos", type: "bot_error", reason: `Webhook update failed: ${(e as Error).message}`.slice(0, 255), details: { update_id: update.update_id } }),
      ),
    );
  }
  return NextResponse.json({ ok: true });
}
