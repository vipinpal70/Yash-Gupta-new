"use server";

import { requireAdminAction } from "@/lib/auth/admin";
import { configuredSiteOrigin, headersOrigin } from "@/lib/community/origin";
import {
  connectVideoWebhook,
  disconnectVideoWebhook,
} from "@/lib/community/videoWebhook";
import { logAdmin, recordIncident } from "@/lib/log";
import { getSetting, setSettings } from "@/lib/settings";
import { back } from "@/lib/spaceship/actions";
import { getMe } from "@/lib/telegram";

/*
 * Server actions for Spaceship → Settings → Telegram bots: the video delivery bot's webhook and the
 * 5X Traders community bot test. All need telegram.edit and write an activity_log row.
 */

const PATH = "/spaceship/videos/settings"; // video delivery bot (webhook)
const COMMUNITY_PATH = "/spaceship/vip/settings";
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** setWebhook(<site>/api/bot/webhook) with a fresh secret + setMyCommands([videos]) for the video delivery bot. */
export async function connectVideoBotWebhook() {
  const admin = await requireAdminAction("telegram.edit");
  const origin = (await configuredSiteOrigin()) || (await headersOrigin());
  let url: string;
  try {
    url = await connectVideoWebhook(origin, admin.username);
  } catch (e) {
    await recordIncident({
      source: "videos",
      type: "bot_error",
      reason: `Connecting the video bot webhook failed: ${errText(e)}`.slice(
        0,
        255,
      ),
      error: e,
    });
    back(PATH, "err", `Webhook: ${errText(e)}`);
  }
  await logAdmin(
    admin,
    "videos.webhook_connected",
    `Connected the video delivery bot webhook to ${url}`,
    { target: "telegram:webhook" },
  );
  back(PATH, "ok", `Webhook connected to ${url}`);
}

export async function disconnectVideoBotWebhook() {
  const admin = await requireAdminAction("telegram.edit");
  try {
    await disconnectVideoWebhook(admin.username);
  } catch (e) {
    back(PATH, "err", `Webhook: ${errText(e)}`);
  }
  await logAdmin(
    admin,
    "videos.webhook_disconnected",
    "Disconnected the video delivery bot webhook (the bot no longer answers messages)",
    { target: "telegram:webhook" },
  );
  back(
    PATH,
    "ok",
    "Webhook disconnected. The video bot no longer answers messages.",
  );
}

/** getMe with community.bot_token → saves community.bot_username. */
export async function testCommunityBot() {
  const admin = await requireAdminAction("telegram.edit");
  const token = await getSetting("community.bot_token");
  if (!token)
    back(COMMUNITY_PATH, "err", "Save the community bot token first.");
  let username: string;
  try {
    username = (await getMe(token)).username;
  } catch (e) {
    back(COMMUNITY_PATH, "err", `Community bot: ${errText(e)}`);
  }
  if (token === (await getSetting("telegram.bot_token")))
    back(
      COMMUNITY_PATH,
      "err",
      "The community bot must be a different bot from the video delivery bot (same token saved twice).",
    );
  const changed = await setSettings(
    { "community.bot_username": username },
    admin.username,
  );
  if (changed.length)
    await logAdmin(
      admin,
      "settings_saved",
      `Community bot tested: @${username}`,
      { target: "settings", details: { keys: changed } },
    );
  back(COMMUNITY_PATH, "ok", `Community bot connected: @${username}`);
}
