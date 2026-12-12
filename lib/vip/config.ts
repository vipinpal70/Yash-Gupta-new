import "server-only";
import { flag, getSettings, num, type Settings } from "../settings";

/*
 * 5X Traders community settings (DB product key 'vip') as one typed object, read from the shared `settings` table.
 *   discord.*              Discord server + "Login with Discord" (callback served by the website)
 *   telegram.channel_*     the private Telegram group/channel
 *   community.bot_*        the 5X Traders community bot: admin of the group, approves join requests,
 *                          sends the "removed" notice. NOT telegram.bot_token (that's the video delivery bot).
 *   site.public_url        public address of the website (Discord redirect URI, links in bot messages)
 *   vip.*                  questionnaire and limits
 *   broker.*.enabled       which brokers people can verify with
 */

export type VipConfig = ReturnType<typeof toConfig>;

export const normalizeUrl = (url: string) => String(url ?? "").trim().replace(/\/+$/, "");

function toConfig(s: Settings) {
  return {
    discord: {
      enabled: flag(s["discord.enabled"]),
      botToken: (s["discord.bot_token"] || "").trim(),
      guildId: (s["discord.guild_id"] || "").trim(),
      clientId: (s["discord.client_id"] || "").trim(),
      clientSecret: (s["discord.client_secret"] || "").trim(),
      memberRoleId: (s["discord.member_role_id"] || "").trim(),
      /** Legacy: the old bot server's address. Only used when site.public_url is empty. */
      publicUrl: normalizeUrl(s["discord.public_url"] || ""),
    },
    channel: {
      enabled: flag(s["telegram.channel_enabled"]),
      channelId: (s["telegram.channel_id"] || "").trim(),
    },
    /** The 5X Traders community bot (community.bot_token): everything that talks to the Telegram group. */
    bot: {
      token: (s["community.bot_token"] || "").trim(),
      username: (s["community.bot_username"] || "").replace(/^@/, "").trim(),
    },
    telegram: {
      gatewayToken: s["telegram.gateway_token"] || "",
      /** The video delivery bot, only to warn when both bots use the same token. */
      videoBotToken: (s["telegram.bot_token"] || "").trim(),
    },
    site: {
      publicUrl: normalizeUrl(s["site.public_url"] || ""),
    },
    vip: {
      questionnaire: flag(s["vip.questionnaire_enabled"]),
      linkTtlMinutes: num(s["vip.join_link_ttl_minutes"], 60),
      maxChecksPerHour: num(s["vip.max_checks_per_hour"], 10),
    },
    brokers: {
      elefin: flag(s["broker.elefin.enabled"]),
      xm: flag(s["broker.xm.enabled"]),
    },
  };
}

export async function getVipConfig(): Promise<VipConfig> {
  const all = await getSettings();
  return toConfig(all);
}

/** Path of "Login with Discord" on the website. */
export const DISCORD_CALLBACK_PATH = "/api/community/discord/callback";

/** Configured public website origin: site.public_url, else the legacy discord.public_url. "" when neither is set. */
export const configuredOrigin = (c: VipConfig) => c.site.publicUrl || c.discord.publicUrl;

/** Where Discord sends people back after "Authorize" (served by this website). "" when no public URL is configured. */
export const discordRedirectUri = (c: VipConfig, fallbackOrigin?: string) => {
  const origin = configuredOrigin(c) || normalizeUrl(fallbackOrigin ?? "");
  return origin ? `${origin}${DISCORD_CALLBACK_PATH}` : "";
};

/** Discord is configured well enough for people to join through "Login with Discord". */
export const discordJoinReady = (c: VipConfig) => c.discord.enabled && !!c.discord.botToken && !!c.discord.guildId && !!c.discord.clientSecret;

/** The Telegram group is configured well enough for personal invite links. */
export const channelJoinReady = (c: VipConfig) => c.channel.enabled && !!c.channel.channelId && !!c.bot.token;

/** Places verified people can join right now (for showing/hiding columns and actions). */
export const placesOf = (c: VipConfig) => ({
  discord: c.discord.enabled,
  channel: c.channel.enabled && !!c.channel.channelId,
});
export type Places = ReturnType<typeof placesOf>;
