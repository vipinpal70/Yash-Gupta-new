import "server-only";
import { exec, one } from "../db";
import { tg } from "../telegram";
import type { VipConfig } from "../vip/config";

/*
 * The private Telegram group of the 5X Traders community, from the website side.
 * Every call uses the COMMUNITY bot (community.bot_token), the admin of the group. It runs as its own process
 * and approves the join requests of verified members, so a personal link is useless to anyone else.
 */

/**
 * Creates a personal join-request link for one person ("p<personId>", valid vip.join_link_ttl_minutes)
 * and stores it in vip_bot_sessions. The previous personal link, if any, is revoked.
 */
export async function createPersonalInvite(c: VipConfig, p: { personId: string; telegramId: string }) {
  const ttl = Math.max(5, Math.round(c.vip.linkTtlMinutes || 60));
  const previous = await one<{ channel_invite_link: string | null }>("SELECT channel_invite_link FROM vip_bot_sessions WHERE telegram_id = ?", [p.telegramId]);
  const link = await tg<{ invite_link: string }>(c.bot.token, "createChatInviteLink", {
    chat_id: c.channel.channelId,
    name: `p${p.personId}`.slice(0, 32),
    creates_join_request: true,
    expire_date: Math.floor(Date.now() / 1000) + ttl * 60,
  });
  await exec(
    `INSERT INTO vip_bot_sessions (telegram_id, person_id, channel_invite_link, channel_invite_expires_at)
     VALUES (?, ?, ?, UTC_TIMESTAMP() + INTERVAL ? MINUTE)
     ON DUPLICATE KEY UPDATE person_id = VALUES(person_id), channel_invite_link = VALUES(channel_invite_link),
       channel_invite_expires_at = VALUES(channel_invite_expires_at)`,
    [p.telegramId, p.personId, link.invite_link, ttl],
  );
  if (previous?.channel_invite_link && previous.channel_invite_link !== link.invite_link) {
    // Best effort: keep one live personal link per person.
    await tg(c.bot.token, "revokeChatInviteLink", { chat_id: c.channel.channelId, invite_link: previous.channel_invite_link }).catch(() => {});
  }
  return { url: link.invite_link, ttlMinutes: ttl };
}

/** Sends a message with the community bot (only works for people who started it). */
export function sendCommunityMessage(c: VipConfig, chatId: string, html: string, extra: Record<string, unknown> = {}) {
  return tg<{ message_id: number }>(c.bot.token, "sendMessage", { chat_id: chatId, text: html, parse_mode: "HTML", disable_web_page_preview: true, ...extra });
}
